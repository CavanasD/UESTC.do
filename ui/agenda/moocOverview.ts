import { campusMooc } from '../../src/learning/campus-links.mjs'
import { courseList } from '../../src/learning/links.mjs'
import { validTerm } from '../../src/terms.mjs'
import { isActive, isDone, ordered, stateOf } from '../model'
import type { AppState, Task } from '../types'

export const moocSites = ['中国大学 MOOC', campusMooc]

export type MoocCourse = {
  id: string
  site: string
  name: string
  list: string
  ends: string
  closed: boolean
  missed: boolean
  learned?: { done: number; total: number }
  tasks: Task[]
  pending: Task[]
  submitted: number
  completed: number
  expired: number
}

export function moocTerms(s: AppState) {
  return [
    ...moocSites.flatMap((site) => s.learning[site]?.courses.map((c) => c.term) || []),
    ...s.tasks.filter((t) => moocSites.includes(t.learning?.site)).map((t) => t.learning.term),
  ].filter(validTerm)
}

const titleKey = (name: string) => (name || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase()
const section = (list: string) => list.split('#')[0].replace('/?', '?')

// Keep the school's section id and the MOOC term id. A SPOC's examlist and
// testlist belong on one card. An older overview may have only the exact title.
export function moocCourses(s: AppState, term: string, today: string) {
  const cards: MoocCourse[] = []
  for (const site of moocSites) {
    const info = s.learning[site]
    const groups = new Map<string, MoocCourse>()
    const byName = new Map<string, string | null>()
    const missed = new Set(info?.follow?.missed?.map(section))
    // Resolve list identities before grouping. A title-only task must not be
    // assigned to whichever of two identically named sections arrived first.
    const index = (name: string, href?: string) => {
      const list = courseList(site, href)
      const title = titleKey(name)
      if (list && title) {
        const previous = byName.get(title)
        if (previous === undefined) byName.set(title, list)
        else if (previous && section(previous) !== section(list)) byName.set(title, null)
      }
      return list
    }
    const courses = (info?.courses || [])
      .filter((c) => c.term === term)
      .map((c) => ({ c, link: index(c.name, c.list) }))
    const tasks = s.tasks
      .filter(
        (t) =>
          t.learning?.site === site &&
          t.learning.term === term &&
          (isActive(s, t) ||
            isDone(s, t) ||
            ['expired', 'ended', 'archived'].includes(stateOf(s, t))),
      )
      .map((t) => ({ t, link: index(t.course, t.learning.list || t.link) }))
    const groupFor = (name: string, link: string) => {
      const title = titleKey(name)
      const list = link || byName.get(title) || ''
      const key = section(list) || 'title:' + title
      const existing = groups.get(key)
      if (existing) return existing
      const course: MoocCourse = {
        id: [term, site, key].join('|'),
        site,
        name: name || '未标注课程',
        list,
        ends: '',
        closed: false,
        missed: !!list && missed.has(key),
        tasks: [],
        pending: [],
        submitted: 0,
        completed: 0,
        expired: 0,
      }
      cards.push(course)
      groups.set(key, course)
      return course
    }
    for (const { c, link } of courses) {
      const card = groupFor(c.name, link)
      card.ends = c.ends
      card.closed = c.closed || !!(c.ends && c.ends < today)
      if (c.total > 0 && c.done != null && c.done >= 0 && c.done <= c.total)
        card.learned = { done: c.done, total: c.total }
    }
    for (const { t, link } of tasks) {
      const status = stateOf(s, t)
      const card = groupFor(t.course, link)
      card.tasks.push(t)
      if (isActive(s, t)) card.pending.push(t)
      else if (status === 'submitted') card.submitted++
      else if (status === 'done') card.completed++
      else card.expired++
    }
  }
  for (const c of cards) {
    c.pending.sort(ordered)
    c.tasks.sort((a, b) => {
      const pending = Number(isActive(s, b)) - Number(isActive(s, a))
      return pending || (isActive(s, a) ? ordered(a, b) : ordered(b, a))
    })
  }
  const group = (c: MoocCourse) =>
    c.pending.length
      ? 0
      : c.missed
        ? 1
        : c.learned && c.learned.done < c.learned.total && !c.closed
          ? 2
          : c.tasks.length || c.learned
            ? 3
            : 4
  return cards.sort(
    (a, b) =>
      group(a) - group(b) ||
      (a.pending.length && b.pending.length ? ordered(a.pending[0], b.pending[0]) : 0) ||
      Number(a.closed) - Number(b.closed) ||
      (a.ends || 'z').localeCompare(b.ends || 'z') ||
      a.name.localeCompare(b.name, 'zh-CN', { numeric: true }),
  )
}
