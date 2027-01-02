import { mark } from './grade-fields.mjs'
import { validTerm } from './terms.mjs'
import { digest } from './keys.mjs'
import { factorValue } from './grade-evaluation.mjs'
import { gradeTrend } from './grade-trend.mjs'

export function gradeTerm(label) {
  const text = String(label || '')
    .normalize('NFKC')
    .trim()
  if (validTerm(text)) return text
  const match = text.match(
    /^(20\d\d)\s*[-–—/]\s*20\d\d\s*(?:学年)?[\s-]*(?:第\s*)?([123一二三])\s*(?:学期)?$/,
  )
  if (!match) return ''
  return match[1] + '-' + (Number(match[2]) || ' 一二三'.indexOf(match[2]))
}

const courseName = (row) => row.course.normalize('NFKC').replace(/\s/g, '')
const compatible = (a, b) =>
  (!a.code || !b.code || a.code === b.code) &&
  (!a.section || !b.section || a.section === b.section) &&
  (!a.credits || !b.credits || Number(a.credits) === Number(b.credits)) &&
  ((a.code && a.code === b.code) || courseName(a) === courseName(b))
const sameMark = (a, b) => a === b || (a && b && Number(a) === Number(b))

// A history report can omit points, an ordinary semester table can omit
// coursework, and a student may already have coursework before the final mark.
function combine(before, row) {
  if (!before) return row
  const changed = before.score && row.score && !sameMark(before.score, row.score)
  const next = {
    ...before,
    ...row,
    credits: row.credits || before.credits,
    score: row.score || before.score,
    points: row.points || (!changed && before.points) || '',
  }
  if (changed && !row.final) delete next.final
  if (
    (row.lesson && before.lesson !== row.lesson) ||
    (row.usual && !sameMark(before.usual, row.usual))
  ) {
    delete next.items
    delete next.detailAt
  }
  return next
}
export function bySemester(entries, current) {
  const terms = new Map()
  for (const [course, raw, id, label, credits, points, category, parts = {}] of entries) {
    const score = mark(raw)
    if (!course || (!score && !mark(parts.usual) && !mark(parts.final) && !parts.lesson)) continue
    const term = label ? gradeTerm(label) : current
    if (!validTerm(term)) continue
    if (!terms.has(term)) terms.set(term, new Map())
    const rows = terms.get(term)
    const row = {
      course,
      credits: mark(credits).slice(0, 12),
      points: mark(points).slice(0, 12),
      score,
      ...(category && { category: category.slice(0, 48) }),
      ...parts,
    }
    let key = id || course
    if (rows.has(key) && !compatible(rows.get(key), row))
      key += '@' + (row.section || row.code || rows.size)
    if (!rows.has(key)) {
      const matches = [...rows].filter(
        ([, prior]) =>
          compatible(prior, row) &&
          (row.code || prior.code || row.section || prior.section || !score || !prior.score),
      )
      if (matches.length === 1) key = matches[0][0]
    }
    rows.set(key, combine(rows.get(key), row))
  }
  for (const rows of terms.values()) {
    const names = new Map()
    for (const [id, row] of rows) {
      const name = courseName(row)
      const items = names.get(name) || []
      items.push([id, row])
      names.set(name, items)
    }
    for (const items of names.values()) {
      if (items.length < 2) continue
      for (const [id, row] of items) row.identity = digest(id)
    }
  }
  return terms
}

function mergedRows(incoming, previous, partial) {
  const remaining = new Set(previous)
  const output = incoming.map((row) => {
    const matches = [...remaining].filter((old) => compatible(row, old))
    const prior =
      matches.find((old) => row.identity && row.identity === old.identity) ||
      (matches.length === 1 &&
        incoming.filter((x) => compatible(x, matches[0])).length === 1 &&
        matches[0])
    if (!prior) return row
    remaining.delete(prior)
    return combine(prior, row)
  })
  if (partial) output.push(...remaining)
  return output
}

function identify(rows, term) {
  const occurrences = new Map()
  return rows.map((row) => {
    const name = courseName(row)
    const index = occurrences.get(name) || 0
    occurrences.set(name, index + 1)
    return { ...row, id: digest(JSON.stringify([term, name, row.identity ?? index])) }
  })
}

// Individual course details and evaluation choices stay within the selected
// range. Other semesters contribute only aggregates to the dashboard.
export class GradeBook {
  constructor(db, storage) {
    this.db = db
    this.storage = storage
    this.current = new Map()
    this.generation = 0
  }
  terms() {
    return [
      ...new Set([...this.current.keys(), ...Object.keys(this.db.get('gradeSheets', {}))]),
    ].filter(validTerm)
  }
  async record(entries, current, { partial = false } = {}) {
    const version = this.generation
    const entriesByTerm = bySemester(entries, current)
    const load = [...entriesByTerm.keys()].filter(
      (term) => !this.current.has(term) && this.db.get('gradeSheets', {})[term],
    )
    for (const term of load) {
      await this.read(term).catch(() => null)
      if (version !== this.generation) return
    }

    const writes = []
    for (const [term, rows] of entriesByTerm) {
      const previous = this.current.get(term)
      const json = JSON.stringify(
        mergedRows([...rows.values()], previous ? JSON.parse(previous.json) : [], partial),
      )
      const snapshot = previous?.json === json ? previous : { json, at: Date.now() }
      this.current.set(term, snapshot)
      // A temporarily locked system store may become available on the next sync.
      if (this.storage && !snapshot.saved) {
        snapshot.pending ??= this.save(term, snapshot).finally(() => {
          delete snapshot.pending
        })
        writes.push(snapshot.pending)
      }
    }
    return Promise.allSettled(writes)
  }
  async available() {
    if (
      !this.storage ||
      ['basic_text', 'unknown'].includes(this.storage.getSelectedStorageBackend?.())
    )
      return false
    return this.storage.isAsyncEncryptionAvailable()
  }
  async save(term, snapshot) {
    if (!(await this.available()) || this.current.get(term) !== snapshot) return
    const bytes = await this.storage.encryptStringAsync(snapshot.json)
    if (this.current.get(term) !== snapshot) return
    const book = this.db.get('gradeSheets', {})
    book[term] = { at: snapshot.at, sealed: bytes.toString('base64') }
    this.db.set('gradeSheets', book)
    snapshot.saved = true
  }
  async read(term) {
    if (!validTerm(term)) throw Error('请选择学期')
    const version = this.generation
    let snapshot = this.current.get(term)
    if (!snapshot) {
      const saved = this.db.get('gradeSheets', {})[term]
      if (!saved) return null
      try {
        if (!(await this.available()) || version !== this.generation) throw Error()
        const { result } = await this.storage.decryptStringAsync(
          Buffer.from(saved.sealed, 'base64'),
        )
        if (version !== this.generation) return null
        snapshot = this.current.get(term) || { at: saved.at, json: result, saved: true }
        this.current.set(term, snapshot)
      } catch {
        throw Error('请解锁系统存储或重新同步成绩')
      }
    }
    return { at: snapshot.at, rows: JSON.parse(snapshot.json) }
  }
  async detail(term, id, load) {
    const generation = this.generation
    const sheet = await this.read(term)
    if (!sheet || generation !== this.generation) return null
    const snapshot = this.current.get(term)
    const index = identify(sheet.rows, term).findIndex((item) => item.id === id)
    const row = sheet.rows[index]
    if (!row?.lesson) return null
    const view = () => ({
      items: row.items || [],
      usualWeight: row.usualWeight,
      finalWeight: row.finalWeight,
    })
    if (row.items?.length && row.detailAt && Date.now() - row.detailAt < 3600000) return view()
    const data = await load(row.lesson)
    if (generation !== this.generation || snapshot !== this.current.get(term)) return null
    if (!Array.isArray(data?.items)) return row.items?.length ? view() : null
    for (const field of ['usualWeight', 'finalWeight']) {
      const n = data[field]
      if (Number.isFinite(n) && n >= 0 && n <= 100) row[field] = n
    }
    if (data.items.length) {
      row.items = data.items.slice(0, 40)
      row.detailAt = Date.now()
    } else if (data.usualWeight == null && data.finalWeight == null) {
      return row.items?.length ? view() : null
    }
    const updated = { at: sheet.at, json: JSON.stringify(sheet.rows) }
    this.current.set(term, updated)
    if (this.storage) await this.save(term, updated).catch(() => {})
    return view()
  }
  async report(term, scope = 'term') {
    if (!validTerm(term) || !['term', 'year', 'all'].includes(scope)) throw Error('请选择学期')
    const generation = this.generation
    const terms =
      scope === 'term'
        ? [term]
        : this.terms()
            .filter((key) => scope === 'all' || key.slice(0, 4) === term.slice(0, 4))
            .sort()
            .reverse()
    const choices = this.db.get('gradeWeights', {})
    const rows = []
    let at = 0
    for (const key of terms) {
      const sheet = await this.read(key)
      if (generation !== this.generation) return null
      if (!sheet) continue
      at = Math.max(at, sheet.at)
      for (const { lesson, detailAt, id, ...row } of identify(sheet.rows, key)) {
        rows.push({ ...row, term: key, id, choice: choices[id], hasDetails: !!lesson })
      }
    }
    return rows.length ? { rows, at } : null
  }
  async dashboard(term, scope, complete) {
    const generation = this.generation
    const report = await this.report(term, scope)
    if (generation !== this.generation) return null
    const rows = report?.rows ?? []
    const sheets = Map.groupBy(rows, (row) => row.term)
    for (const key of this.terms()) {
      if (sheets.has(key)) continue
      // A locked older sheet must not prevent viewing the current semester.
      const sheet = await this.read(key).catch(() => null)
      if (generation !== this.generation) return null
      if (!sheet) {
        // In-memory sheets come first. Stop asking the OS for access after a denial.
        complete = false
        break
      }
      sheets.set(key, sheet.rows)
    }
    if (!sheets.size) return null
    return { rows, at: report?.at ?? 0, overview: gradeTrend(sheets, complete) }
  }
  configure(changes) {
    if (!Array.isArray(changes) || changes.length > 2000) throw Error('请检查评估设置')
    const choices = this.db.get('gradeWeights', {})
    for (const { id, factor, excluded } of changes) {
      const number = factorValue(factor)
      if (!/^[a-f0-9]{64}$/.test(id) || number === null || typeof excluded !== 'boolean')
        throw Error('请输入有效的成绩系数')
      if (number === 1 && !excluded) delete choices[id]
      else choices[id] = { factor: number, excluded }
    }
    this.db.set('gradeWeights', choices)
  }
  close() {
    this.generation++
    this.current.clear()
  }
  clear() {
    this.close()
    this.db.set('gradeSheets', {})
    this.db.set('gradeHistoryAt', 0)
    this.db.set('gradeWeights', {})
  }
}
