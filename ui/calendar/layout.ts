import type { AppState, Task } from '../types'
import { atMinutes, endOf, groupBy, isDone, isFixed, isPast, ordered, rank } from '../model'
import { stamp } from '../../src/dates.mjs'

// Timeline geometry depends only on the presence of a second line.
// Index whole days so scrolling keeps a steady thumb and intact day headers.
export const agendaLineHeight = (task: Task) => (task.place ? 64 : 44)
export function agendaLayout(tasks: Task[], start: string) {
  let height = 0
  const days = groupBy(tasks, (t) => t.due.slice(0, 10)).map(([date, rows]) => {
    const top = height
    // Only consecutive cutoffs share a label. Simultaneous appointments
    // still need their own time range and conflict indicator.
    const slots: Task[][] = []
    let content = 0
    for (const task of rows) {
      const slot = slots.at(-1)
      if (task.deadlineOnly && slot?.[0].deadlineOnly && slot[0].due === task.due) slot.push(task)
      else slots.push([task])
      content += agendaLineHeight(task)
    }
    // Two 13px insets and a divider surround the taller of the date and events.
    const size = 27 + Math.max(48, content)
    height += size
    return { date, slots, top, size }
  })
  const pivot = days.find((row) => row.date >= start)
  function indexAt(y: number) {
    let lo = 0,
      hi = days.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (days[mid].top + days[mid].size <= y) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  return { days, height, startAt: pivot?.top ?? height, empty: !pivot, indexAt }
}

// Keep exams and urgent deadlines visible when the month cell overflows.
// The expanded list and the rows within the cell still read chronologically.
export function monthRows(s: AppState, tasks: Task[], lines: number) {
  if (tasks.length <= lines) return tasks
  if (lines <= 1) return []
  const tier = (t: Task) =>
    (isDone(s, t) || isPast(s, t) ? 5 : 0) +
    (t.kind === '考试' ? 0 : t.important || !isFixed(t) ? 1 : t.parentId ? 3 : 2)
  return [...tasks]
    .sort((a, b) => tier(a) - tier(b) || rank(s, a, b))
    .slice(0, lines - 1)
    .sort(ordered)
}

type Interval = {
  task: Task
  start: number
  end: number
}
export type Layout = Interval & {
  stack?: Task[]
  lane: number
  lanes: number
  width: number
  until: number
}
// Deadlines are points, not meetings. Give overlapping markers a single
// button without changing their actual times or the planner's availability.
function stackDeadlines(items: Layout[]) {
  const output: Layout[] = []
  let marker: Layout | undefined
  for (const item of items.sort(
    (a, b) => a.start - b.start || a.task.due.localeCompare(b.task.due),
  )) {
    if (!isFixed(item.task)) {
      if (marker && item.start < marker.until) {
        marker.stack ??= [marker.task]
        marker.stack.push(item.task)
        continue
      }
      marker = item
    }
    output.push(item)
  }
  return output
}
export type DaySlice = { day: string; allDay: Task[]; intervals: Interval[] }

export function focusEvents(s: AppState, byId: Map<string, Task>) {
  if (!s.preferences.focus) return []
  const items: Task[] = []
  for (const [id, plan] of Object.entries(s.plan || {})) {
    const task = byId.get(id)
    if (!task) continue
    for (const b of plan.blocks)
      items.push({
        ...task,
        id: id + '@' + b.start,
        due: b.start,
        ends: b.end,
        examEnd: '',
        state: 'open',
        kind: '日程',
        deadlineOnly: false,
        focusFor: id,
        virtual: true,
      })
  }
  return items
}

// Stable interval partitioning within each overlap cluster. Short cards reserve
// their physical hit target. A card can expand into idle lanes on its right.
export function lanes(items: Layout[]) {
  items.sort((a, b) => a.start - b.start || b.until - a.until || a.task.id.localeCompare(b.task.id))
  let edge = 0
  let group: Layout[][] = []
  function finish() {
    const count = group.length
    for (const lane of group)
      for (const x of lane) {
        x.lanes = count
        for (let i = x.lane + 1; i < count; i++) {
          const other = group[i]
          let lo = 0,
            hi = other.length
          while (lo < hi) {
            const mid = (lo + hi) >> 1
            if (other[mid].until <= x.start) lo = mid + 1
            else hi = mid
          }
          if (lo < other.length && other[lo].start < x.until) break
          x.width++
        }
      }
    group = []
  }
  for (const span of items) {
    if (span.start >= edge) finish()
    const lane = group.findIndex((a) => a.at(-1).until <= span.start)
    span.lane = lane === -1 ? group.length : lane
    if (lane === -1) group.push([span])
    else group[lane].push(span)
    edge = Math.max(edge, span.until)
  }
  finish()
  return items
}
export function slices(days: string[], tasks: Task[]): DaySlice[] {
  const range = days.map((day) => ({
    day,
    zero: stamp(day),
    intervals: [] as Interval[],
    allDay: [] as Task[],
  }))
  const end = range.at(-1).zero + 86400000
  for (const task of tasks) {
    if (!task.due) continue
    if (task.due.length === 10) {
      range.find((d) => d.day === task.due)?.allDay.push(task)
      continue
    }
    const time = stamp(task.due)
    if (!Number.isFinite(time) || time >= end) continue
    const finish = isFixed(task) ? stamp(endOf(task)) : time + 60000
    if (finish <= range[0].zero || !Number.isFinite(finish)) continue
    for (const d of range) {
      const start = Math.max(0, (time - d.zero) / 60000),
        stop = Math.min(1440, (finish - d.zero) / 60000)
      if (start < stop) d.intervals.push({ task, start, end: stop })
    }
  }
  return range
}

export const markerHeight = 24
export function columns(range: DaySlice[], scale: number) {
  const min = (markerHeight * 60) / scale
  return range.map(({ day, allDay, intervals }) => {
    const spans = intervals.map(({ task, start, end }): Layout => {
      const offset = Math.min(start, 1440 - min)
      return {
        task,
        start: offset,
        end,
        until: Math.max(end, offset + min),
        lane: 0,
        width: 1,
        lanes: 1,
      }
    })
    return { day, allDay, spans: lanes(stackDeadlines(spans)) }
  })
}
export const slot = (day: string, m: number) => atMinutes(day, Math.max(0, Math.min(1440, m)))
export function rect(day: string[], x: number, y: number, box: DOMRect, scale: number) {
  const i = Math.max(
    0,
    Math.min(day.length - 1, Math.floor(((x - box.left) / box.width) * day.length)),
  )
  const m = Math.round(((y - box.top) * 4) / scale) * 15
  return { index: i, minute: Math.max(0, Math.min(m, 1425)) }
}
