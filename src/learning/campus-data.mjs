import { campusList, campusMooc } from './campus-links.mjs'
import { termOf, validTerm } from '../terms.mjs'
import { date, shift } from '../dates.mjs'
import { semesterStart } from '../eams.mjs'

// Browsing last year's timetable does not change which classes send reminders.
export function campusCurrent(db, now = Date.now()) {
  const today = date(now)
  const calendar = semesterStart(today)
  const first = db.get('semester')
  if (first && first <= today && shift(first, 7 * 20) > today) return termOf(first)
  return termOf(calendar || today)
}

const key = (value) =>
  typeof value === 'string' ? value.normalize('NFKC').replace(/\s+/g, '').toLowerCase() : ''
const items = (value) => (Array.isArray(value) ? value.slice(0, 600) : [])

export function campusSections(db, term) {
  return Object.values(db.get('learning:' + campusMooc, {}).courses || {}).filter(
    (c) => c.term === term && campusList(c.list),
  )
}

// A dashboard title alone is ambiguous across sections. Keep an assignment
// only when it belongs to one of this term's enrolled course lists.
export function campusInput(db, input, now, roster) {
  const term = campusCurrent(db, now)
  const courses = items(input?.courses).filter(
    (c) => validTerm(c?.term) && c.term === term && key(c.name) && campusList(c.list),
  )
  const sections = new Map(
    (roster ?? [...campusSections(db, term), ...courses]).map((c) => [campusList(c.list), c]),
  )
  const rows = []
  for (const row of items(input?.rows)) {
    if (!row || (row.term && row.term !== term)) continue
    const raw = row.list || input.list
    const link = campusList(raw)
    if (raw && !link) continue
    if (input.list && link !== campusList(input.list)) continue
    // Unlinked notices may only enrich a matching assignment in a fresh
    // roster. An old visit to a namesake course is not enrolment.
    if (!link && !roster) continue
    const name = key(row.course || input.course)
    const matches = link
      ? [sections.get(link)]
      : [...sections.values()].filter((c) => key(c.name) === name)
    if (matches.length !== 1 || !matches[0]) continue
    const section = matches[0]
    rows.push({
      ...row,
      course: section.name,
      list: campusList(section.list),
      term,
      kind: '待办',
      inferred: !link,
    })
  }
  return { courses, rows }
}
