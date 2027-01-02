import { courseNameKey } from '../course-name.mjs'
import { mirrorKey, occurrenceKey } from './records.mjs'

function examIntro(row, existing) {
  const key = (s) => s.normalize('NFKC').replace(/\s/g, '').toLowerCase()
  const title = key(row.title)
  const matches = existing.filter((t) => {
    if ((t.learning.sourceKind || t.kind) !== '考试' || t.learning.term !== row.term) return false
    if (t.learning.identity === row.identity) return true
    if (key(t.title) !== title) return false
    const name = courseNameKey(t.course)
    return (
      name && (name === courseNameKey(row.course) || (name.length >= 3 && title.includes(name)))
    )
  })
  return matches.length === 1 ? matches[0] : undefined
}

function sameTerm(r, t, now) {
  if (t.learning.term === r.term) return true
  // Allow a shifted deadline at a semester boundary, not a yearly repeat.
  if (!t.learning.due || !r.due) return !t.learning.due && now - t.created < 90 * 86400000
  return (
    Math.abs(Date.parse(r.due.slice(0, 10)) - Date.parse(t.learning.due.slice(0, 10))) <
    35 * 86400000
  )
}

export function alignRows(db, site, rows, now) {
  const existing = db.all().filter((t) => t.learning?.site === site)
  const known = Map.groupBy(existing, (t) => t.learning.identity)
  const mirrors = new Map()
  for (const t of existing) {
    const mirror =
      t.learning.mirror ??
      mirrorKey(site, { ...t, kind: t.learning.sourceKind || t.kind, due: t.learning.due })
    if (mirror) mirrors.set(mirror, mirrors.has(mirror) ? null : t)
  }
  const claimed = new Set(),
    pending = []
  // Reserve exact occurrences first. A changed deadline must never take a
  // sibling's completion, custom title, or reminder just because it came first.
  for (const row of rows) {
    if (row.summaryOnly) {
      const t = examIntro(row, existing)
      if (t) pending.push({ r: row, t })
      continue
    }
    const family = (known.get(row.identity) || []).filter((t) => sameTerm(row, t, now))
    const exact = family.filter((t) => t.learning.due === row.due)
    const t = exact.length === 1 ? exact[0] : mirrors.get(row.mirror)
    const multiple = row.key !== row.series || family.length > 1 || db.seen('repeat:' + row.series)
    if (!row.due && multiple) continue
    const r =
      multiple && row.key === row.series ? { ...row, key: occurrenceKey(row.series, row.due) } : row
    if (t) {
      if (claimed.has(t.id)) continue
      claimed.add(t.id)
    }
    pending.push({ r, t, family: !multiple || row.key !== row.series ? family : [] })
  }
  const requests = new Map()
  for (const item of pending) {
    if (item.t) continue
    const choices = item.family.filter((t) => !claimed.has(t.id))
    if (choices.length !== 1) continue
    const [candidate] = choices
    requests.set(candidate, requests.has(candidate) ? null : item)
  }
  for (const [candidate, item] of requests) {
    if (item) item.t = candidate
  }
  return pending
}
