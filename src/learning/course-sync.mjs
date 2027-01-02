import { date, shift } from '../dates.mjs'
import { termOf } from '../terms.mjs'
import { courseNameKey } from '../course-name.mjs'
import { courseList } from './links.mjs'
import { Follow } from './follow.mjs'
import { syncLearning } from './sync.mjs'

export const mooc = '中国大学 MOOC'
export const overview = 'https://www.icourse163.org/home.htm#/home/spocCourse'

// Current-term lists only. A SPOC exposes two sibling lists. Prefer that
// school copy over its public mirror, but keep distinct sections separate.
export function courseQueue(tasks, day = date(), courses = []) {
  const term = termOf(day)
  const recent = shift(day, -21)
  const lists = new Map()
  const spoc = new Set()
  const overview = courses
    .filter((c) => c.list && ((!c.closed && (!c.ends || c.ends >= day)) || c.term === term))
    .map((c) => ({ course: c.name, learning: { site: mooc, list: c.list, term } }))
  for (const { learning: info, course } of [...overview, ...tasks]) {
    if (info?.site !== mooc || !info.list) continue
    if (
      info.term !== term &&
      (!info.due || info.due.slice(0, 10) < recent || info.due.slice(0, 10) > day)
    )
      continue
    const href = courseList(mooc, info.list)
    if (!href) continue
    const base = href.split('#')[0]
    const name = courseNameKey(course)
    if (href.includes('#') && name) spoc.add(name)
    if (!lists.has(base)) lists.set(base, { href, name })
  }
  return [...lists.values()]
    .filter(({ href, name }) => href.includes('#') || !spoc.has(name))
    .flatMap(({ href }) =>
      href.includes('#')
        ? ['testlist', 'examlist'].map((tab) => href.split('#')[0] + '#/learn/' + tab)
        : [href],
    )
}

export class CourseSync extends Follow {
  constructor(db, read, changed, notify) {
    super(db, mooc, 'moocFollow', changed, notify)
    this.read = read
  }
  queue(tasks) {
    const courses = Object.values(this.db.get('learning:' + mooc, {}).courses || {})
    return courseQueue(tasks, date(), courses)
  }
  state(tasks) {
    const count = new Set(this.queue(tasks).map((href) => href.split('#')[0])).size
    return { ...super.state(), count }
  }
  async collect(signal, active, progress) {
    const home = await this.read(overview, signal).catch(() => null)
    if (!active()) return
    if (home?.login) {
      progress.login = true
      return
    }
    if (home?.courses?.length)
      await syncLearning(this.db, mooc, { courses: home.courses }, { active, via: 'app' })
    if (!active()) return
    const queue = this.queue(this.db.all())
    if (!queue.length && !home?.courses?.length) progress.failed++
    for (const list of queue) {
      if (!active()) return
      try {
        const page = await this.read(list, signal)
        if (!active()) return
        if (page?.login) {
          progress.login = true
          break
        }
        if (!page || !Array.isArray(page.rows)) throw Error('列表未加载')
        if (page.rows.length)
          await syncLearning(this.db, mooc, { ...page, list }, { active, via: 'app' })
        progress.loaded++
      } catch {
        progress.failed++
        if (!progress.loaded && progress.failed >= 2) break
      }
    }
  }
}
