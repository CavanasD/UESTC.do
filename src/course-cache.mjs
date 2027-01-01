import { date, dow, shift, defaults, when } from './dates.mjs'
import { termOf, estimatedStart, validTerm, validMonday, starts, alertMinutes } from './terms.mjs'
import { readTables, semesterStart, applyAcademic } from './eams.mjs'
export function currentTerm(db) {
  const monday = db.get('semester') || semesterStart()
  return db.get('demoTerm') || termOf(monday || date())
}

function activeTerms(tasks) {
  return new Set(
    tasks
      .filter(
        (t) => t.source === '成电教务' && t.kind === '课程' && t.courseTerm && t.reminders.length,
      )
      .map((t) => t.courseTerm),
  )
}

export function scheduleState(db, tasks = db.all()) {
  const courses = db.get('courseCache', {})
  // Older installs stored individual reminders before semester preferences existed.
  for (const key of activeTerms(tasks)) if (courses[key]) courses[key].lead ??= defaults.课程[0]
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
export function cacheClasses(db, key, rows, first, manual = false, activate = false) {
  if (!validTerm(key) || !validMonday(key, first)) throw Error('请核对学期首周')
  const lessons = rows.filter((r) => r.kind === '课程' && r.due?.length === 16)
  if (!lessons.length) return false
  const cache = db.get('courseCache', {})
  const prior = cache[key]
  const lead =
    prior?.lead ??
    (activate || (prior && activeTerms(db.all()).has(key)) ? defaults.课程[0] : undefined)
  // Changing the first Monday must not create a second identity for the same slot.
  const slot = (t) => [t.course, t.week, dow(t.due.slice(0, 10)), t.period].join('|')
  const previous = new Map((prior?.lessons || []).map((t) => [slot(t), t.identity]))
  cache[key] = {
    key,
    first,
    lead,
    estimated: !(
      manual ||
      starts[key] ||
      db.get('termStarts', {})[key] ||
      db.get('semester') === first
    ),
    updated: Date.now(),
    lessons: lessons.map((t) => {
      const { title, course, due, place, ends, week, period, lastPeriod } = t
      const identity = (period && previous.get(slot(t))) || t.identity
      return { identity, title, course, due, place, ends, week, period, lastPeriod }
    }),
  }
  db.set('courseCache', cache)
  return true
}
export function readClasses(db, key, tables) {
  const first = firstMonday(db, key)
  const rows = readTables(tables, first).rows
  return db.transaction(() => {
    if (!cacheClasses(db, key, rows, first)) return false
    refreshClasses(db, key)
    return true
  })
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
    const lead = previous.lead ?? (activeTerms(db.all()).has(key) ? defaults.课程[0] : undefined)
    cache[key] = { ...previous, first, estimated: false, lessons, lead }
    db.set('courseCache', cache)
  }
  if (currentTerm(db) === key) db.set('semester', first)
  if (previous) refreshClasses(db, key)
}
// A cached semester becomes a source of alerts only after opt-in or the
// first authenticated sync of the current semester. Keep manual overrides
// during refresh; only an explicit change applies a new lead to all classes.
export function classRows(db, key) {
  const entry = db.get('courseCache', {})[key]
  if (!entry || entry.estimated || entry.lead == null) return []
  const index = entry.lead < 0 ? db.get('academicIndex', {}) : null
  return entry.lessons
    .filter((r) => !index || index[r.identity])
    .map((r) => ({
      ...r,
      key: [r.identity, r.due, r.ends, r.place].join('/'),
      kind: '课程',
      courseTerm: key,
      reminders: entry.lead < 0 ? [] : [entry.lead],
      link: 'https://eams.uestc.edu.cn/eams/home.action',
    }))
}
function refreshClasses(db, key) {
  const rows = classRows(db, key)
  return rows.length ? applyAcademic(db, rows) : 0
}
export function scheduleClasses(db, key, lead = defaults.课程[0]) {
  if (!validTerm(key) || !alertMinutes.includes(lead)) throw Error('请核对学期和提醒时间')
  const cache = db.get('courseCache', {})
  const entry = cache[key]
  if (!entry || entry.estimated) throw Error('请先确认首周日期')
  return db.transaction(() => {
    entry.lead = lead
    db.set('courseCache', cache)
    const now = when()
    const reminders = lead < 0 ? [] : [lead]
    let changed = refreshClasses(db, key)
    for (const t of db.all()) {
      if (
        t.kind !== '课程' ||
        t.source !== '成电教务' ||
        t.courseTerm !== key ||
        t.state !== 'open' ||
        t.due <= now ||
        t.reminders.join() === reminders.join()
      )
        continue
      db.save({ ...t, reminders })
      changed++
    }
    return changed
  })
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
