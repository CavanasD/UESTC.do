import ICAL from 'ical.js'
import { createHash } from 'node:crypto'
import { EAMS } from './eams.mjs'
import { sites } from './learning/sites.mjs'
export { pageRows } from './learning/records.mjs'
import { stamp, when } from './dates.mjs'
export { schoolFeed } from './notices/catalog.mjs'
export const portals = {
  成电教务: [EAMS, 'eams.uestc.edu.cn', 'idas.uestc.edu.cn'],
  ...sites,
}
export { allowed, college } from './links.mjs'
export { notices, noticeRows, syncFeed } from './notices/feed.mjs'
const hash = (s) => createHash('sha256').update(s).digest('hex')
export function calendar(text, now = Date.now()) {
  const cal = new ICAL.Component(ICAL.parse(text)),
    rows = []
  const start = now - 14 * 86400000,
    stop = now + 370 * 86400000
  for (const comp of cal.getAllSubcomponents('vevent')) {
    if (comp.hasProperty('recurrence-id') || comp.getFirstPropertyValue('status') === 'CANCELLED')
      continue
    const event = new ICAL.Event(comp)
    const iter = event.iterator()
    for (let i = 0; i < 3000 && rows.length < 2000; i++) {
      const occurrence = iter.next()
      if (!occurrence) break
      const details = event.getOccurrenceDetails(occurrence)
      const time = details.startDate
      const ms =
        time.zone.tzid === 'floating'
          ? stamp(time.toString().slice(0, 16))
          : time.toJSDate().getTime()
      if (ms > stop) break
      if (ms < start) continue
      const due = time.isDate ? time.toString().slice(0, 10) : when(ms),
        title = details.item.summary || '未命名课程'
      rows.push({
        key: 'ics:' + hash((event.uid || title) + '|' + due),
        title,
        due,
        kind: /考试|期末|期中/.test(title) ? '考试' : '课程',
        place: details.item.location || '',
      })
    }
  }
  return rows
}
export function gradeChanges(db, rows) {
  const old = db.get('grades')
  const next = { ...old },
    pending = []
  let valid = 0
  for (const [course, score, identity = course] of rows) {
    if (
      !course ||
      !score ||
      course.length > 100 ||
      score.length > 20 ||
      ['-', '未录入', '暂无'].includes(score)
    )
      continue
    valid++
    const k = hash(identity),
      v = hash(identity + '|' + score)
    if (old && old[k] !== v)
      pending.push({
        key: 'grade:' + k + ':' + v,
        title: course + ' · 成绩' + (old[k] ? '有变更' : '已发布'),
        kind: '通知',
        link: portals['成电教务'][0],
      })
    next[k] = v
  }
  if (!valid) throw Error('未识别到课程名称与成绩列')
  const n = db.ingest(pending, '成电教务')
  db.set('grades', next)
  return old ? '发现 ' + n + ' 条成绩变化' : '已建立成绩基线，下次对比时提示变化'
}
