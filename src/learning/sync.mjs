import { alarms } from '../store.mjs'
import { defaults, when } from '../dates.mjs'
import { normalizeExam } from '../exams.mjs'
import { courseNameKey } from '../course-name.mjs'
import { learningPage, mirrorKey } from './records.mjs'
import { preferredList } from './links.mjs'
import { learningSites, sites } from './sites.mjs'

// An expired list inside a still-open course shell is not an empty course.
// Only change the status of a channel that has previously synced this site.
export function loginRequired(db, site, via) {
  if (!Object.hasOwn(sites, site)) return false
  const key = 'learning:' + site
  const info = db.get(key, {})
  const browser = via === 'browser'
  const field = browser ? 'browserLogin' : 'appLogin'
  if (info[field] || !(browser ? info.via === 'browser' : info.connected)) return false
  db.set(key, { ...info, [field]: true })
  return true
}

const writes = new WeakMap()
export function syncLearning(db, site, input, options = {}) {
  const work = (writes.get(db) || Promise.resolve()).then(() => apply(db, site, input, options))
  writes.set(
    db,
    work.catch(() => {}),
  )
  return work
}

function matchRow(row, existing, byIdentity, mirrors, now) {
  if (existing.has(row.key)) return existing.get(row.key)
  if (row.summaryOnly) {
    const key = (s) => s.normalize('NFKC').replace(/\s/g, '').toLowerCase()
    const title = key(row.title)
    const matches = [...existing.values()].filter((t) => {
      if (t.kind !== '考试' || t.learning.term !== row.term || key(t.title) !== title) return false
      const name = courseNameKey(t.course)
      return (
        name && (name === courseNameKey(row.course) || (name.length >= 3 && title.includes(name)))
      )
    })
    return matches.length === 1 ? matches[0] : undefined
  }
  if (row.mirror && mirrors.get(row.mirror)) return mirrors.get(row.mirror)
  // A revised January deadline can move to a new term. Never combine yearly repeats.
  const near = (byIdentity.get(row.identity) || []).filter((t) => {
    if (!t.learning.due || !row.due) return !t.learning.due && now - t.created < 90 * 86400000
    return (
      Math.abs(Date.parse(row.due.slice(0, 10)) - Date.parse(t.learning.due.slice(0, 10))) <
      35 * 86400000
    )
  })
  return near.length === 1 ? near[0] : undefined
}
async function apply(db, site, input, { now = Date.now(), active = () => true, via = 'app' }) {
  const { rows, courses } = learningPage(site, input, now)
  const empty = { added: 0, updated: 0, total: 0, courses: 0 }
  if (!active() || (!rows.length && !Object.keys(courses).length)) return empty
  for (let attempt = 0; attempt < 4; attempt++) {
    const rev = db.revision
    const existing = new Map(),
      mirrors = new Map(),
      byIdentity = new Map()
    for (const t of db.all()) {
      if (!t.learning || t.learning.site !== site) continue
      existing.set(t.learning.key, t)
      const mirror = t.learning.mirror ?? mirrorKey(site, { ...t, due: t.learning.due })
      if (mirror) mirrors.set(mirror, mirrors.has(mirror) ? null : t)
      const id = t.learning.identity
      if (!byIdentity.has(id)) byIdentity.set(id, [])
      byIdentity.get(id).push(t)
    }
    const pending = rows.map((r) => ({ r, t: matchRow(r, existing, byIdentity, mirrors, now) }))
    const observations = pending
      .filter(({ r }) => !r.summaryOnly)
      .map(({ r, t }) => ({
        id: r.key,
        label: r.label,
        due: r.due || t?.learning.due || '',
        previous: t?.learning.state || '',
        previousDue: t?.learning.due || '',
      }))
    const progress = new Map()
    if (observations.length) {
      const result = await db.engine.run({ now: Math.floor(now / 1000), observations })
      for (const p of result.progress) progress.set(p.id, p)
    }
    if (!active()) return empty
    if (rev !== db.revision) continue
    return db.transaction(() => {
      let added = 0,
        updated = 0,
        total = 0
      for (const { t, r } of pending) {
        const limitMinutes = r.limitMinutes || t?.learning.limitMinutes
        const singleAttempt = r.singleAttempt || t?.learning.singleAttempt
        const changedLimits =
          !!t &&
          (limitMinutes !== t.learning.limitMinutes || singleAttempt !== t.learning.singleAttempt)
        if (r.summaryOnly) {
          if (!t || t.kind !== '考试') continue
          total++
          if (changedLimits) {
            db.put({ ...t, learning: { ...t.learning, limitMinutes, singleAttempt } })
            updated++
          }
          continue
        }
        const p = progress.get(r.key)
        if (
          !p ||
          p.state === 'unknown' ||
          (!t && (db.seen(r.key) || (r.mirror && db.seen('mirror:' + r.mirror))))
        )
          continue
        total++
        const prior = t?.learning
        const remoteDue = r.due || prior?.due || ''
        const due = t && prior.due === remoteDue ? t.due : remoteDue
        const localDone = !!t?.localDone && !/打回|退回|待修改|重做|重新开放|需要重交/.test(r.label)
        const state =
          localDone && !['done', 'submitted', 'cancelled'].includes(p.state) ? 'done' : p.state
        const source = prior?.list || sites[site][0]
        const list = r.link === sites[site][0] ? source : preferredList(site, source, r.link)
        const link = t && t.link !== source ? t.link : list
        const channel = r.link === list ? via : prior?.via || via
        if (
          t &&
          t.state === state &&
          t.due === due &&
          prior.due === remoteDue &&
          prior.state === p.state
        ) {
          if (
            changedLimits ||
            list !== source ||
            (prior.via !== channel && list !== sites[site][0])
          ) {
            db.put({
              ...t,
              link,
              learning: { ...prior, list, via: channel, limitMinutes, singleAttempt },
            })
            if (changedLimits) updated++
          }
          continue
        }
        const task = t || db.save({ ...r, reminders: defaults[r.kind] }, { source: site, now })
        task.link = link
        task.state = state
        task.due = due
        task.deadlineOnly = true
        task.localDone = localDone && state === 'done' && p.state !== 'done'
        task.learning = {
          site,
          list,
          limitMinutes,
          singleAttempt,
          via: channel,
          key: prior?.key || r.key,
          identity: prior?.identity || r.identity,
          mirror: r.mirror || prior?.mirror || '',
          term: r.term,
          state: p.state,
          reason: p.reason,
          due: remoteDue,
          changed: now,
        }
        if (r.kind === '考试') task.examType = normalizeExam(r.title)
        task.alarms = alarms(task, now)
        if (!t && task.alarms.some((a) => a > now)) task.alarms = task.alarms.filter((a) => a > now)
        db.mark(r.key)
        if (r.mirror) db.mark('mirror:' + r.mirror)
        db.put(task)
        if (t) updated++
        else added++
      }
      if (total || Object.keys(courses).length) {
        const info = db.get('learning:' + site, {})
        for (const [key, course] of Object.entries(courses)) {
          const prior = info.courses?.[key]
          if (!prior) continue
          if (!course.list && prior.list) course.list = prior.list
          if (course.total == null) {
            course.done = prior.done
            course.total = prior.total
          }
          if (!course.ends) {
            course.ends = prior.ends
            course.closed ||= prior.closed
          }
        }
        db.set('learning:' + site, {
          last: now,
          via,
          connected: via === 'app' || !!info.connected,
          [via === 'app' ? 'appLogin' : 'browserLogin']: false,
          courses: { ...info.courses, ...courses },
        })
        db.set('import:' + site, now)
      }
      return { added, updated, total, courses: Object.keys(courses).length }
    })
  }
  throw Error('日程正在更新，请重试')
}
export function learningState(db) {
  return Object.fromEntries(
    learningSites.map((site) => {
      const info = db.get('learning:' + site, {})
      return [
        site,
        {
          last: info.last,
          via: info.via,
          connected: !!info.connected,
          appLogin: !!info.appLogin,
          browserLogin: !!info.browserLogin && info.via === 'browser',
          courses: Object.values(info.courses || {}).sort((a, b) => b.term.localeCompare(a.term)),
        },
      ]
    }),
  )
}

// Expiry is clock-driven. An absent row has no bearing on completion.
export async function advanceLearning(db, now = Date.now(), active = () => true) {
  const wall = when(now)
  const tasks = db.before('open', wall).filter((t) => t.learning)
  if (!tasks.length) return 0
  const rev = db.revision
  const { progress } = await db.engine.run({
    now: Math.floor(now / 1000),
    observations: tasks.map((t) => ({ id: t.id, previous: t.state, due: t.due })),
  })
  if (!active() || db.revision !== rev) return 0
  return db.transaction(() => {
    let n = 0
    for (const p of progress) {
      if (p.state !== 'expired') continue
      const t = db.one(p.id)
      db.put({
        ...t,
        state: p.state,
        alarms: [],
        learning: { ...t.learning, state: p.state, reason: p.reason, changed: now },
      })
      n++
    }
    return n
  })
}
