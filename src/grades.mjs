import { validTerm } from './terms.mjs'

export function gradeTerm(label) {
  const text = String(label || '').trim()
  if (validTerm(text)) return text
  const match = text.match(
    /^(20\d\d)\s*[-–—/]\s*20\d\d(?:学年)?[\s-]*(?:第)?([123一二三])(?:学期)?$/,
  )
  if (!match) return ''
  return match[1] + '-' + (Number(match[2]) || ' 一二三'.indexOf(match[2]))
}

// EAMS publishes the final result, credits, and grade point as independent
// fields. Preserve nonnumeric grades and leave missing fields blank.
export function bySemester(entries, current) {
  const terms = new Map()
  for (const [course, score, id, label, credits, points] of entries) {
    if (!course || !score || score.length > 20 || ['-', '未录入', '暂无'].includes(score)) continue
    const term = label ? gradeTerm(label) : current
    if (!validTerm(term)) continue
    if (!terms.has(term)) terms.set(term, new Map())
    terms.get(term).set(id || course, {
      course,
      credits: (credits || '').slice(0, 12),
      points: (points || '').slice(0, 12),
      score,
    })
  }
  return terms
}

// A profile keeps its own book. Only the selected semester is sent to the
// grades view. Reminders use the separate change index, never the score.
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
  close() {
    this.generation++
    this.current.clear()
  }
  clear() {
    this.close()
    this.db.set('gradeSheets', {})
  }
}
