import { calendarLessons } from './course-cache.mjs'
import { planFor } from './engine.mjs'
import { stamp } from './dates.mjs'

export const standardRoutine = Object.freeze({
  start: 480,
  end: 1350,
  target: 180,
  session: 75,
  transit: 10,
})
const ranges = {
  start: [300, 1080],
  end: [600, 1440],
  target: [30, 720],
  session: [25, 120],
  transit: [0, 60],
}

export function routineFrom(current, patch = {}) {
  const next = { ...standardRoutine, ...current }
  for (const [k, [min, max]] of Object.entries(ranges)) {
    const value = patch[k]
    if (value === undefined) continue
    if (!Number.isSafeInteger(value) || value < min || value > max || value % 5)
      throw Error('请检查专注时间')
    next[k] = value
  }
  if (next.end - next.start < 60) throw Error('起止时间请至少间隔一小时')
  return next
}

// Never turn renderer-provided times directly into events: bind the choice
// to a fresh plan and make the insertion part of the normal single-step undo.
export async function reserve(db, selection, active = () => true) {
  const revision = db.revision
  const tasks = db.all()
  const plans = await planFor(db, [...tasks, ...calendarLessons(db, tasks)])
  if (!active()) throw Error('用户已切换')
  const { id, start, end } = selection
  const plan = plans[id]
  if (
    revision !== db.revision ||
    !plan?.blocks?.some((b) => b.start === start && b.end === end) ||
    stamp(start) <= Date.now()
  ) {
    throw Error('空档有变化，请重新选择')
  }
  const task = db.one(id)
  return db.edit(() => {
    const t = db.save(
      {
        title: '专注 · ' + task.title,
        kind: '日程',
        course: task.course,
        due: start,
        ends: end,
        reminders: [stamp(start) - Date.now() >= 5 * 60000 ? 5 : 0],
      },
      { source: '专注安排' },
    )
    return db.put({ ...t, parentId: task.id })
  })
}
