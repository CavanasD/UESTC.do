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
  const slots = Array.isArray(selection) ? selection : [selection]
  if (!slots.length || slots.length > 512) throw Error('请选择专注时段')
  const keys = new Set()
  const reviews = new Set()
  const now = Date.now()
  for (const { id, start, end } of slots) {
    const key = JSON.stringify([id, start, end])
    const same = (b) => b.start === start && b.end === end
    const review = plans[id]?.review?.some(same)
    if (review) reviews.add(id)
    if (
      revision !== db.revision ||
      keys.has(key) ||
      (!review && !plans[id]?.blocks?.some(same)) ||
      stamp(start) <= now
    )
      throw Error('空档有变化，请重新选择')
    keys.add(key)
  }
  return db.edit(() => {
    const entries = slots.map(({ id, start, end }) => {
      const task = db.one(id)
      const t = db.save(
        {
          title: reviews.has(id) ? '复习 · ' + (task.course || task.title) : '专注 · ' + task.title,
          kind: '日程',
          course: task.course,
          due: start,
          ends: end,
          reminders: [stamp(start) - now >= 5 * 60000 ? 5 : 0],
        },
        { source: '专注安排', now },
      )
      return db.put({ ...t, parentId: task.id })
    })
    return Array.isArray(selection) ? entries.length : entries[0]
  })
}
