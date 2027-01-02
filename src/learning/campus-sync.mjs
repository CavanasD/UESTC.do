import { campusMooc, campusHome, campusCourses, campusList } from './campus-links.mjs'
import { campusCurrent, campusInput, campusSections } from './campus-data.mjs'
import { Follow } from './follow.mjs'
import { syncLearning } from './sync.mjs'
import { when } from '../dates.mjs'

const key = (s) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '')

// The same activity may appear in "发布", "即将截止" and the homework list.
// Match only within one section. Course receipts and explicit list dates win.
export function reconcileCampus(items, hints) {
  const names = new Map()
  for (const row of items) {
    const title = key(row.title)
    names.set(title, (names.get(title) || 0) + 1)
  }
  const dates = new Map()
  for (const row of hints) {
    const title = key(row.title)
    if (!dates.has(title) || !dates.get(title).due) dates.set(title, row)
  }
  const rows = items.map((row) => {
    const title = key(row.title)
    const hint = dates.get(title)
    if (!hint || names.get(title) !== 1 || row.due) return row
    return { ...row, due: hint.due }
  })
  for (const [title, row] of dates) if (!names.has(title) && !row.inferred) rows.push(row)
  return rows
}

export class CampusSync extends Follow {
  constructor(db, open, changed, notify) {
    super(db, campusMooc, 'campusFollow', changed, notify)
    this.open = open
  }
  refresh(force) {
    if (this.suspended?.()) return Promise.resolve()
    return super.refresh(force)
  }
  state() {
    const term = campusCurrent(this.db)
    const info = super.state()
    const count =
      info.term === term && info.count != null ? info.count : campusSections(this.db, term).length
    return { ...info, term, count }
  }
  // Recheck the personal receipt before the 30 and 5 minute warnings.
  // This never advances the hourly roster refresh or visits other classes.
  nearDeadline({ term, enrolled }) {
    const now = Date.now(),
      lists = new Set()
    if (term !== campusCurrent(this.db, now) || !enrolled?.length) return lists
    const from = when(now),
      until = when(now + 60 * 60_000)
    for (const t of this.db.all()) {
      if (t.learning?.site !== campusMooc || t.learning.term !== term || t.state !== 'open')
        continue
      if (t.due > from && t.due <= until && enrolled.includes(t.learning.list))
        lists.add(t.learning.list)
    }
    return lists
  }
  async collect(signal, active, progress, urgent) {
    const { db } = this
    const now = Date.now(),
      term = campusCurrent(db, now)
    const reader = this.open(signal)
    const read = async (url) => {
      const page = await reader.read(url).catch(() => null)
      if (page?.login) progress.login = true
      else if (!page?.ready || page.partial) progress.failed++
      return page
    }
    const old = new Set(db.all().map((t) => t.id))
    try {
      let lists = urgent,
        courses = [],
        hints = new Map()
      if (!urgent) {
        const catalog = await read(campusCourses)
        if (!active() || progress.login || !catalog?.ready) return
        courses = campusInput(db, { courses: catalog.courses }, now).courses
        lists = new Set(courses.map((c) => campusList(c.list)))
        if (!lists.size && (catalog.courses.length || catalog.term !== term)) {
          progress.mismatch = !!catalog.term && catalog.term !== term
          progress.failed++
          return
        }
        Object.assign(progress, { term, count: lists.size, mismatch: false, enrolled: [...lists] })
        const home = lists.size ? await read(campusHome) : null
        if (!active() || progress.login) return
        hints = Map.groupBy(campusInput(db, { rows: home?.rows }, now, courses).rows, (r) => r.list)
      }
      const rows = []
      for (const list of lists) {
        if (!active()) return
        const page = await read(list)
        if (!active() || progress.login) return
        if (page?.ready) progress.loaded++
        const merged = reconcileCampus(page?.rows || [], hints.get(list) || [])
        rows.push(...merged.map((row) => ({ ...row, list, term })))
        if (!progress.loaded && progress.failed >= 3) break
      }
      if (!active() || (urgent && !rows.length)) return
      await syncLearning(db, campusMooc, { courses, rows }, { active, now })
      if (!active()) return
      const name = 'learning:' + campusMooc
      const state = db.get(name, {})
      db.set(name, { ...state, connected: true, appLogin: false, last: now, via: 'app' })
      const fresh = db
        .all()
        .filter((t) => t.learning?.site === campusMooc && t.state === 'open' && !old.has(t.id))
      if (fresh.length)
        this.notify?.(
          campusMooc + ' · ' + fresh.length + ' 项新作业',
          fresh
            .slice(0, 3)
            .map((t) => t.title)
            .join('、'),
          { kind: 'reminders', ids: fresh.map((t) => t.id) },
        )
    } finally {
      reader.close()
    }
  }
}
