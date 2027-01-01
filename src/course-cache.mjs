import { date, dow, shift } from './dates.mjs'
import { termOf, estimatedStart, validTerm, validMonday, starts } from './terms.mjs'
import { readTables, semesterStart, applyAcademic } from './eams.mjs'
export function currentTerm(db) {
  const monday = db.get('semester') || semesterStart()
  return db.get('demoTerm') || termOf(monday || date())
}
export function scheduleState(db) {
  const courses = db.get('courseCache', {})
  return {
    courses,
    current: currentTerm(db),
    selected: db.get('viewTerm', ''),
    terms: db.get('availableTerms', []),
    starts: db.get('termStarts', {}),
  }
}
export function firstMonday(db, key) {
  return (
    db.get('termStarts', {})[key] ||
    (key === currentTerm(db) && db.get('semester')) ||
    estimatedStart(key)
  )
}
export function rememberTerms(db, menu) {
  const terms = menu?.keys?.filter(validTerm)
  if (terms?.length) db.set('availableTerms', [...new Set(terms)].sort().reverse())
}
export function cacheClasses(db, key, rows, first, manual = false) {
  if (!validTerm(key) || !validMonday(key, first)) throw Error('请核对学期首周')
  const lessons = rows.filter((r) => r.kind === '课程' && r.due?.length === 16)
  if (!lessons.length) return false
  const cache = db.get('courseCache', {})
  cache[key] = {
    key,
    first,
    estimated: !(
      manual ||
      starts[key] ||
      db.get('termStarts', {})[key] ||
      db.get('semester') === first
    ),
    updated: Date.now(),
    lessons: lessons.map(
      ({ identity, title, course, due, place, ends, week, period, lastPeriod }) => ({
        identity,
        title,
        course,
        due,
        place,
        ends,
        week,
        period,
        lastPeriod,
      }),
    ),
  }
  db.set('courseCache', cache)
  return true
}
export function readClasses(db, key, tables) {
  const first = firstMonday(db, key)
  const rows = readTables(tables, first).rows
  return cacheClasses(db, key, rows, first)
}
export function setFirstMonday(db, key, first) {
  if (!validMonday(key, first)) throw Error('请选择该学期开学周的周一')
  const cache = db.get('courseCache', {})
  const previous = cache[key]
  db.set('termStarts', { ...db.get('termStarts', {}), [key]: first })
  if (previous) {
    const lessons = previous.lessons.map((r) => {
      const day = shift(first, 7 * (r.week - 1) + dow(r.due.slice(0, 10)) - 1)
      return { ...r, due: day + r.due.slice(10), ends: r.ends ? day + r.ends.slice(10) : '' }
    })
    cache[key] = { ...previous, first, estimated: false, lessons }
    db.set('courseCache', cache)
  }
  if (currentTerm(db) === key) db.set('semester', first)
}
export function scheduleClasses(db, key) {
  const entry = db.get('courseCache', {})[key]
  if (!entry || entry.estimated) throw Error('请先确认首周日期')
  const rows = entry.lessons.map((r) => ({
    ...r,
    key: r.identity + '/' + r.due + '/' + r.place,
    kind: '课程',
    courseTerm: key,
    link: 'https://eams.uestc.edu.cn/eams/home.action',
  }))
  return applyAcademic(db, rows)
}

// Only verified timetables block the planner. Viewing a different semester never arms alerts.
export function calendarLessons(db, tasks) {
  const occupied = new Set(
    tasks.filter((t) => t.kind === '课程').map((t) => (t.course || t.title) + '|' + t.due),
  )
  const index = db.get('academicIndex', {})
  const result = []
  for (const entry of Object.values(db.get('courseCache', {}))) {
    if (entry.estimated) continue
    for (const lesson of entry.lessons) {
      const slot = lesson.course + '|' + lesson.due
      if (occupied.has(slot) || index[lesson.identity]) continue
      occupied.add(slot)
      result.push({
        ...lesson,
        id: 'class:' + entry.key + ':' + lesson.identity,
        source: '成电教务',
        kind: '课程',
        state: 'open',
        courseTerm: entry.key,
        created: 0,
        virtual: true,
        notes: '',
        link: '',
        reminders: [],
      })
    }
  }
  return result
}
