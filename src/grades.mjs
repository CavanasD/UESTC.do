import { validTerm } from './terms.mjs'
import { digest } from './keys.mjs'
import { factorValue } from './grade-evaluation.mjs'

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

// EAMS publishes the final result, credits, and grade point as independent
// fields. Preserve nonnumeric grades and leave missing fields blank.
export function bySemester(entries, current) {
  const terms = new Map()
  for (const [course, score, id, label, credits, points, category] of entries) {
    if (!course || !score || score.length > 20 || ['-', '未录入', '暂无'].includes(score)) continue
    const term = label ? gradeTerm(label) : current
    if (!validTerm(term)) continue
    if (!terms.has(term)) terms.set(term, new Map())
    terms.get(term).set(id || course, {
      course,
      credits: (credits || '').slice(0, 12),
      points: (points || '').slice(0, 12),
      score,
      ...(category && { category: category.slice(0, 48) }),
    })
  }
  for (const rows of terms.values()) {
    // Course names alone can collide within a term. Keep the previous
    // preference keys for unique names, and disambiguate by EAMS course ID.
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

const courseName = (row) => row.course.normalize('NFKC').replace(/\s/g, '')

// Read only the semesters requested by the grades view. The evaluation
// preferences have no access to the original score or the change index.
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
  record(entries, current) {
    const writes = []
    for (const [term, rows] of bySemester(entries, current)) {
      const previous = this.current.get(term)
      const json = JSON.stringify([...rows.values()])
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
      const occurrences = new Map()
      for (const row of sheet.rows) {
        const name = courseName(row)
        const index = occurrences.get(name) || 0
        occurrences.set(name, index + 1)
        const id = digest(JSON.stringify([key, name, row.identity ?? index]))
        rows.push({ ...row, term: key, id, choice: choices[id] })
      }
    }
    return rows.length ? { rows, at } : null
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
