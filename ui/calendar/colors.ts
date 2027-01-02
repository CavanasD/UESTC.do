import { courseNameKey } from '../../src/course-name.mjs'
import type { AppState, Lesson, Task } from '../types'

const hues = ['blue', 'amber', 'aqua', 'lilac', 'green', 'berry', 'cyan', 'iris']
const offset = (name: string) => {
  let seed = 2166136261
  for (const c of name) seed = Math.imul(seed ^ c.codePointAt(0), 16777619)
  return (seed >>> 0) % hues.length
}
export const courseTint = (t: Partial<Task>) =>
  t.tone || hues[offset(courseNameKey(t.course || t.title))]

// Give courses that meet in the same week distinct colours before reusing
// a hue. One allocation per semester keeps paging and zooming consistent.
function tones(lessons: Lesson[]) {
  const weeks = new Map<number, Set<string>>()
  const counts = new Map<string, number>()
  for (const lesson of lessons) {
    const name = courseNameKey(lesson.course || lesson.title)
    if (!name) continue
    counts.set(name, (counts.get(name) || 0) + 1)
    if (!weeks.has(lesson.week)) weeks.set(lesson.week, new Set())
    weeks.get(lesson.week).add(name)
  }
  const assigned = new Map<string, number>()
  const load = hues.map(() => 0)
  const names = [...counts.keys()].sort(
    (a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b, 'zh-CN'),
  )
  for (const name of names) {
    const costs = [...load]
    for (const group of weeks.values()) {
      if (!group.has(name)) continue
      for (const other of group) {
        const i = assigned.get(other)
        if (i != null) costs[i] += 10
      }
    }
    const first = offset(name)
    let best = first
    for (let j = 1; j < hues.length; j++) {
      const i = (first + j) % hues.length
      if (costs[i] < costs[best]) best = i
    }
    assigned.set(name, best)
    load[best]++
  }
  return (lesson: Partial<Task>) => hues[assigned.get(courseNameKey(lesson.course || lesson.title))]
}

// This is the renderer's private IPC snapshot. Never persist presentation
// properties or use them as part of a task's identity.
export function colorCourses(data: AppState) {
  const terms = new Map<string, ReturnType<typeof tones>>()
  for (const [term, table] of Object.entries(data.timetable.courses)) {
    const tone = tones(table.lessons)
    for (const lesson of table.lessons) lesson.tone = tone(lesson)
    terms.set(term, tone)
  }
  for (const t of [...data.lessons, ...data.tasks]) {
    if (t.kind !== '课程') continue
    t.tone = terms.get(t.courseTerm || data.timetable.current)?.(t)
  }
  return data
}
