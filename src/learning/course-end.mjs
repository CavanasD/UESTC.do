import { courseKey } from './records.mjs'
import { courseList } from './links.mjs'
import { shift, when } from '../dates.mjs'

// Match an enrolled section exactly. The looser name matching used for
// public course mirrors could otherwise import another section's end date.
export function courseEndDates(db, tasks) {
  const sites = new Map()
  const ends = new Map()
  for (const t of tasks) {
    const info = t.learning
    if (!info?.due || !t.due || !t.course || !t.deadlineOnly || t.state !== 'open') continue
    const { site, term } = info
    if (!sites.has(site)) sites.set(site, db.get('learning:' + site, {}).courses || {})
    const course = sites.get(site)[courseKey(site, t.course, term, info.list)]
    if (!course?.ends || course.ends >= info.due.slice(0, 10) || course.ends >= t.due.slice(0, 10))
      continue
    const list = courseList(site, info.list)
    if (course.list && list && course.list.split('#')[0] !== list.split('#')[0]) continue
    ends.set(t.id, course.ends)
  }
  return ends
}

export class CourseEndAlerts {
  constructor(db, notify) {
    this.db = db
    this.notify = notify
  }
  check(now, { notifications, routine }) {
    if (!notifications) return
    const time = when(now)
    const minute = Number(time.slice(11, 13)) * 60 + Number(time.slice(14))
    if (minute < routine.start || minute >= routine.end) return
    const today = time.slice(0, 10)
    const { db } = this
    const key = today + '/' + db.revision
    if (this.checked === key || now < this.retryAfter) return
    const tasks = db.learningReminders()
    const ends = courseEndDates(db, tasks)
    for (const day of [today, shift(today, 1)]) {
      const mark = (id) => 'course-end:' + id + ':' + day
      const ids = tasks
        .filter((t) => ends.get(t.id) === day && !db.seen(mark(t.id)))
        .map((t) => t.id)
      if (!ids.length) continue
      const title = day === today ? '课程今天结束' : '课程明天结束'
      const body = ids.length + ' 项任务在结课后截止，请确认提交时间。'
      if (!this.notify(title, body, { kind: 'reminders', ids })) {
        this.retryAfter = now + 5 * 60000
        return
      }
      db.transaction(() => ids.forEach((id) => db.mark(mark(id))))
    }
    this.checked = key
  }
}
