import { date, shift } from '../dates.mjs'
import { termOf } from '../terms.mjs'
import { courseNameKey } from '../course-name.mjs'
import { courseList } from './links.mjs'
import { syncLearning } from './sync.mjs'

export const mooc = '中国大学 MOOC'
export const overview = 'https://www.icourse163.org/home.htm#/home/spocCourse'
const key = 'moocFollow'
const hour = 3600000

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

export class CourseSync {
  constructor(db, read, changed) {
    Object.assign(this, { db, read, changed })
  }
  queue(tasks) {
    const courses = Object.values(this.db.get('learning:' + mooc, {}).courses || {})
    return courseQueue(tasks, date(), courses)
  }
  state(tasks) {
    const info = this.db.get(key, {})
    const count = new Set(this.queue(tasks).map((href) => href.split('#')[0])).size
    return { ...info, count, busy: !!this.job }
  }
  connected() {
    const previous = this.db.get(key, {})
    if (!previous.connected || previous.login)
      this.db.set(key, { connected: true, enabled: previous.enabled !== false, checked: 0 })
  }
  toggle(enabled) {
    const previous = this.db.get(key, {})
    if (!previous.connected) throw Error('先登录慕课')
    this.db.set(key, { ...previous, enabled: !!enabled })
    if (!enabled) this.stop()
    else void this.refresh(true)
  }
  stop() {
    this.job?.abort()
    this.job = null
  }
  clear() {
    this.stop()
    this.db.set(key, {})
  }
  async refresh(force = false) {
    if (this.job || this.browsing) return
    const info = this.db.get(key, {})
    const since = Date.now() - (info.checked || 0)
    if (!info.connected || (!force && (!info.enabled || info.login || since < hour))) return
    const job = (this.job = new AbortController())
    const active = () => !job.signal.aborted && job === this.job
    this.changed()
    let failed = 0,
      login = false,
      loaded = 0
    try {
      const home = await this.read(overview, job.signal).catch(() => null)
      if (!active()) return
      if (home?.login) {
        login = true
        return
      }
      if (home?.courses?.length)
        await syncLearning(this.db, mooc, { courses: home.courses }, { active, via: 'app' })
      if (!active()) return
      const queue = this.queue(this.db.all())
      if (!queue.length && !home?.courses?.length) failed++
      for (const list of queue) {
        if (!active()) return
        try {
          const page = await this.read(list, job.signal)
          if (!active()) return
          if (page?.login) {
            login = true
            break
          }
          if (!page || !Array.isArray(page.rows)) throw Error('列表未加载')
          if (page.rows.length) {
            await syncLearning(this.db, mooc, { ...page, list }, { active, via: 'app' })
          }
          loaded++
        } catch {
          failed++
          if (!loaded && failed >= 2) break
        }
      }
    } catch {
      failed++
    } finally {
      if (active()) {
        this.job = null
        this.db.set(key, { ...info, login, failed, loaded, checked: Date.now() })
        this.changed()
      }
    }
  }
}
