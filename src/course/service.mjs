import { Lithium } from '../lithium.mjs'
import { currentTerm } from '../course-cache.mjs'
import { dow } from '../dates.mjs'
import { gradeTerm } from '../grades.mjs'
import { validTerm } from '../terms.mjs'

function busySlots(db, term) {
  const slots = new Map()
  for (const task of db.get('courseCache', {})[term]?.lessons ?? []) {
    if (!task.period || !task.due) continue
    const slot = {
      weekDay: dow(task.due.slice(0, 10)),
      startUnit: task.period,
      endUnit: task.lastPeriod || task.period,
      name: task.course || task.title || '',
    }
    const key = JSON.stringify(slot)
    if (!slots.has(key)) slots.set(key, { ...slot, weeks: [] })
    if (Number.isInteger(task.week) && task.week >= 1 && task.week <= 64)
      slots.get(key).weeks.push(task.week)
  }
  return [...slots.values()]
}

function groupByTerm(data) {
  const catalog = new Map()
  if (data?.status === 'closed') return catalog
  if (data?.status !== 'ok' || !Array.isArray(data.lessons) || !Array.isArray(data.platforms))
    throw Error('暂时无法读取选课平台')
  const byId = new Map()
  for (const platform of data.platforms) {
    const key = gradeTerm(platform.semester)
    if (!key || !Number.isSafeInteger(platform.id) || byId.has(platform.id)) continue
    if (!catalog.has(key)) catalog.set(key, { platforms: [], courses: [] })
    const entry = catalog.get(key)
    entry.platforms.push(platform)
    byId.set(platform.id, entry)
  }
  if (!catalog.size) throw Error('未识别选课学期')
  for (const lesson of data.lessons) byId.get(lesson.profileId)?.courses.push(lesson)
  for (const { courses } of catalog.values())
    if (courses.length > 5000) throw Error('本学期选课数据量过大')
  return catalog
}

// Keep only the wishlist in the database. Catalog rows stay in this profile's
// process and cross IPC on demand, never on the dashboard's periodic refresh.
export class CourseService {
  constructor({ db, academic, notify, changed, file, demo }) {
    Object.assign(this, { db, academic, notify, changed, demo })
    this.worker = new Lithium('course', file)
    this.catalog = new Map()
    this.generation = 0
    this.revision = 0
    this.at = 0
    this.problem = ''
  }
  status() {
    return {
      at: this.at,
      busy: !!this.job,
      revision: this.revision,
      terms: [...this.catalog.keys()],
    }
  }
  list(term) {
    if (!validTerm(term)) throw Error('请先选择学期')
    return this.db
      .get('courseWishlist', [])
      .filter((wish) => (wish.term || currentTerm(this.db)) === term)
  }
  async state(term) {
    const wishlist = this.list(term)
    const { platforms = [], courses = [] } = this.catalog.get(term) ?? {}
    const data = await this.worker.run({
      op: 'evaluate',
      now: Date.now(),
      platforms,
      courses,
      wishlist,
      busy: busySlots(this.db, term),
      query: { sort: 'remaining', text: '', onlyAvailable: false, hideConflict: false },
    })
    return {
      term,
      open: !!platforms.length,
      problem: this.problem,
      courses: data.courses,
      wishlist: data.wishlist,
      stats: data.stats,
    }
  }
  refresh() {
    if (this.job) return this.job
    const version = this.generation
    const job = this.#refresh(version)
      .catch((e) => {
        if (version === this.generation)
          this.problem = this.academic.needsLogin() ? '请重新登录教务' : e.message || '选课刷新失败'
      })
      .finally(() => {
        if (version !== this.generation) return
        this.at = Date.now()
        this.job = null
        this.revision++
        this.changed()
      })
    this.job = job
    this.changed()
    return job
  }
  async #refresh(version) {
    const result = this.demo
      ? this.demo()
      : await this.academic.withSchool((school) => school.send('catalog'))
    if (version !== this.generation) return
    const next = groupByTerm(result)
    const events = []
    for (const [term, { courses }] of next) {
      const previous = this.catalog.get(term)?.courses
      const wishlist = this.list(term)
      if (!previous?.length || !wishlist.length) continue
      const diff = await this.worker.run({
        op: 'diff',
        now: Date.now(),
        previous,
        current: courses,
        wishlist,
      })
      if (version !== this.generation) return
      for (const event of diff.events)
        if (event.kind === 'elected' || (event.kind === 'opened' && event.remaining > 0))
          events.push(event.message)
    }
    this.catalog = next
    this.problem = result.partial ? '部分选课平台未响应' : ''
    if (events.length) this.notify('选课心愿单', events.slice(0, 3).join('；'))
  }
  async wish({ type, term, id, profileId, lessonId }) {
    if (this.editing) throw Error('正在更新心愿单')
    const version = this.generation
    const wishlist = this.list(term)
    let action
    if (type === 'add') {
      const course = this.catalog
        .get(term)
        ?.courses.find((c) => c.id === lessonId && c.profileId === profileId)
      if (!course || wishlist.length >= 500) throw Error('暂时无法加入心愿单')
      const { name, code, campus, teachers } = course
      action = { type, lessonId, profileId, name, code, campus, teachers, now: Date.now() }
    } else if (type === 'remove' && wishlist.some((w) => w.id === id)) {
      action = { type, id }
    } else throw Error('请选择课程')
    this.editing = true
    try {
      const changed = await this.worker.run({ op: 'wish', wishlist, action })
      if (version !== this.generation) return
      const others = this.db
        .get('courseWishlist', [])
        .filter((w) => (w.term || currentTerm(this.db)) !== term)
      this.db.set('courseWishlist', [...others, ...changed.wishlist.map((w) => ({ ...w, term }))])
      this.revision++
      this.changed()
    } finally {
      this.editing = false
    }
  }
  autoRefresh() {
    if (
      this.job ||
      this.academic.needsLogin() ||
      this.academic.signingIn ||
      Date.now() - this.at < (this.problem ? 300000 : 60000)
    )
      return
    const wishes = this.db.get('courseWishlist', [])
    if (
      wishes.some(
        (w) => !this.at || this.catalog.has(w.term || currentTerm(this.db)) || this.problem,
      )
    )
      void this.refresh()
  }
  clear() {
    this.close()
    this.catalog.clear()
    this.job = null
    this.at = 0
    this.problem = ''
    this.revision++
    this.db.set('courseCatalog', null)
    this.db.set('courseWishlist', [])
  }
  close() {
    this.generation++
    this.worker.close()
  }
}
