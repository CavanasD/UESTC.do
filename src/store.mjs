import { suggestionStamp } from './ai/proposals.mjs'
import { defaultEngine } from './engine.mjs'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { stamp, defaults, when, shift, canSnooze } from './dates.mjs'
import { normalizeExam } from './exams.mjs'
import { expiredMessage } from './message-state.mjs'
import { deadlineAlert, isAssignment, longestWarning, warningMinutes } from './attention.mjs'
const clean = (s, n = 120) => (typeof s === 'string' ? s.trim().slice(0, n) : '')
export function validate(d) {
  const title = clean(d.title)
  if (!title) throw Error('请填写标题')
  const due = clean(d.due, 16)
  if (
    due &&
    (!/^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$/.test(due) ||
      !Number.isFinite(stamp(due)) ||
      !when(stamp(due)).startsWith(due))
  )
    throw Error('请检查日期和时间')
  const kind = Object.hasOwn(defaults, d.kind) ? d.kind : '待办'
  const reminders = [
    ...new Set(
      (Array.isArray(d.reminders) ? d.reminders : defaults[kind]).filter(
        (n) => Number.isInteger(n) && n >= 0 && n <= 43200,
      ),
    ),
  ].slice(0, 10)
  const link = clean(d.link, 2048)
  if (
    link &&
    (!URL.canParse(link) ||
      new URL(link).protocol !== 'https:' ||
      new URL(link).username ||
      new URL(link).password)
  )
    throw Error('请使用 HTTPS 链接')
  const ends = clean(d.ends, 16)
  if (
    ends &&
    (due.length !== 16 ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(ends) ||
      !Number.isFinite(stamp(ends)) ||
      when(stamp(ends)) !== ends ||
      ends <= due)
  )
    throw Error('结束时间需晚于开始时间')
  return {
    title,
    ends,
    assignment: typeof d.assignment === 'boolean' && kind === '待办' ? d.assignment : undefined,
    seat: kind === '考试' ? clean(d.seat, 24) : undefined,
    minutes: Number.isInteger(d.minutes) ? Math.min(480, Math.max(0, d.minutes)) : 0,
    importance: [0, 1, 2].includes(d.importance) ? d.importance : Number(!!d.important),
    important: d.importance == null ? !!d.important : d.importance > 0,
    due,
    kind,
    reminders,
    link,
    place: clean(d.place, 100),
    course: clean(d.course, 80),
    notes: clean(d.notes, 1800),
  }
}
export function alarms(task, now) {
  if (!task.due || task.due.length === 10 || task.state !== 'open') return []
  const end = stamp(task.due)
  if (end < now) return []
  const times = task.reminders.map((minutes) => end - minutes * 60000).sort((a, b) => a - b)
  if (isAssignment(task)) {
    const fixed = warningMinutes(task)
    return times.filter((t) => t > now && t < end && !fixed.includes((end - t) / 60000))
  }
  return [...new Set(times.map((t) => Math.max(t, now)))]
}
export class Store {
  constructor(file = ':memory:', engine = defaultEngine) {
    this.engine = engine
    this.revision = 0
    this.db = new DatabaseSync(file)
    this.db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY,v TEXT);
 CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY,body TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS focus_parent ON tasks(json_extract(body,'$.parentId')) WHERE json_extract(body,'$.parentId') IS NOT NULL;
 CREATE INDEX IF NOT EXISTS pending_alarm ON tasks(json_extract(body,'$.alarms[0]')) WHERE json_extract(body,'$.state')='open';
 CREATE INDEX IF NOT EXISTS assignment_deadline ON tasks(json_extract(body,'$.due'))
   WHERE json_extract(body,'$.state')='open' AND json_extract(body,'$.kind')='待办';
 CREATE INDEX IF NOT EXISTS pending_deadline ON tasks(json_extract(body,'$.state'),json_extract(body,'$.due'))
   WHERE json_extract(body,'$.due')>'' AND (json_type(body,'$.learning') IS NOT NULL OR json_extract(body,'$.state')='inbox');
 CREATE TABLE IF NOT EXISTS seen (k TEXT PRIMARY KEY,created INTEGER NOT NULL);`)
    this.db
      .prepare('DELETE FROM seen WHERE k LIKE ? AND created < ?')
      .run('qq:%', Date.now() - 86400000 * 60)
  }
  get(k, other = null) {
    const r = this.db.prepare('SELECT v FROM kv WHERE k=?').get(k)
    return r ? JSON.parse(r.v) : other
  }
  set(k, v) {
    if (k === 'courseCache' || k.startsWith('learning:')) this.revision++
    this.db.prepare('INSERT OR REPLACE INTO kv VALUES(?,?)').run(k, JSON.stringify(v))
  }
  transaction(fn) {
    if (this.inTransaction) return fn()
    this.db.exec('BEGIN IMMEDIATE')
    this.inTransaction = true
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    } finally {
      this.inTransaction = false
    }
  }
  snapshot(id) {
    return this.db.prepare('SELECT body FROM tasks WHERE id=?').get(id)?.body
  }
  touch(id) {
    if (this.delta && !this.delta.has(id)) this.delta.set(id, this.snapshot(id))
  }
  edit(fn) {
    const delta = (this.delta = new Map())
    try {
      const result = this.transaction(fn)
      if (delta.size) {
        this.undoLog = {
          time: Date.now(),
          items: [...delta].map(([id, before]) => ({ id, before, after: this.snapshot(id) })),
        }
      }
      return result
    } finally {
      this.delta = null
    }
  }
  undo() {
    const entry = this.undoLog
    if (!entry || Date.now() - entry.time > 30000) throw Error('已超过撤销时间')
    this.transaction(() => {
      for (const { id, after } of entry.items)
        if (this.snapshot(id) !== after) throw Error('事项已更新，无法撤销')
      for (const { id, before } of entry.items) {
        if (before == null) this.remove(id)
        else this.put(JSON.parse(before))
      }
    })
    this.undoLog = null
  }
  all() {
    return this.db
      .prepare('SELECT body FROM tasks ORDER BY rowid DESC')
      .all()
      .map((t) => JSON.parse(t.body))
  }
  one(id) {
    const r = this.db.prepare('SELECT body FROM tasks WHERE id=?').get(id)
    if (!r) throw Error('该事项已删除')
    return JSON.parse(r.body)
  }
  before(state, wall) {
    return this.db
      .prepare(
        "SELECT body FROM tasks WHERE json_extract(body,'$.state')=? AND json_extract(body,'$.due')>'' AND (json_type(body,'$.learning') IS NOT NULL OR json_extract(body,'$.state')='inbox') AND json_extract(body,'$.due')<?",
      )
      .all(state, wall)
      .map((row) => JSON.parse(row.body))
      .filter((t) => t.due < wall.slice(0, t.due.length))
  }
  learningReminders() {
    return this.db
      .prepare(
        `SELECT body FROM tasks WHERE json_extract(body,'$.state')='open'
           AND json_extract(body,'$.alarms[0]') IS NOT NULL
           AND json_extract(body,'$.reminders[0]') IS NOT NULL
           AND json_extract(body,'$.learning.site') IS NOT NULL`,
      )
      .all()
      .map((row) => JSON.parse(row.body))
  }
  expireMessages(now) {
    const rows = this.before('inbox', when(now)).filter((t) => expiredMessage(t, now))
    if (rows.length)
      this.transaction(() => {
        for (const t of rows) this.put({ ...t, state: 'expired', alarms: [] })
      })
    return rows.length
  }
  releaseBookings(t) {
    if (t.parentId) return
    const children = this.db
      .prepare("SELECT body FROM tasks WHERE json_extract(body,'$.parentId')=?")
      .all(t.id)
    for (const row of children) {
      const slot = JSON.parse(row.body)
      if (slot.state !== 'open' || !slot.ends || stamp(slot.ends) <= Date.now()) continue
      const terminal = !['open', 'late'].includes(t.state)
      const invalid = t.state !== 'late' && t.due && slot.ends.slice(0, t.due.length) > t.due
      if (terminal || invalid) this.put({ ...slot, state: 'cancelled', alarms: [] })
    }
  }
  put(t) {
    if (t.suggestion && t.suggestion.stamp !== suggestionStamp(t)) delete t.suggestion
    this.touch(t.id)
    this.revision++
    this.db
      .prepare('INSERT INTO tasks VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body')
      .run(t.id, JSON.stringify(t))
    this.releaseBookings(t)
    return t
  }
  remove(id) {
    this.releaseBookings({ id })
    this.touch(id)
    this.revision++
    this.db.prepare('DELETE FROM tasks WHERE id=?').run(id)
  }
  save(d, opts = {}) {
    const old = d.id ? this.one(d.id) : null
    const now = opts.now ?? Date.now()
    const t = {
      id: randomUUID(),
      created: now,
      source: opts.source || '手动添加',
      state: opts.inbox ? 'inbox' : 'open',
      change: !!opts.change,
      ...old,
      ...validate({ ...old, ...d }),
    }
    if (old?.decision?.weekdayConflict && opts.confirmDate) {
      t.decision = {
        ...old.decision,
        weekdayConflict: false,
        alternateDay: undefined,
        reasons: old.decision.reasons.filter((r) => r !== '日期与星期不符'),
      }
    }
    if (opts.accept) {
      if (t.decision?.weekdayConflict) throw Error('请先核对日期')
      if (old?.decision?.action === 'cancel') throw Error('请在收件箱选择要取消的安排')
      if (old && old.state !== 'inbox' && !(old.state === 'archived' && old.source === '成电教务'))
        throw Error('收件箱已更新')
      t.state = 'open'
    }
    if (t.parentId) {
      if (t.kind !== '日程' || !t.ends) throw Error('专注时段需要起止时间')
      if (old.due !== t.due || old.ends !== t.ends) {
        const parent = this.one(t.parentId)
        if (!['open', 'late'].includes(parent.state)) throw Error('关联待办已结束')
        if (
          parent.state !== 'late' &&
          parent.due &&
          t.ends.slice(0, parent.due.length) > parent.due
        )
          throw Error('专注时段超出截止时间')
      }
    }
    if (old && t.source.startsWith('QQ · ') && !opts.analysis) t.reviewed = true
    if (!t.learning && !t.source.startsWith('成电教务')) {
      if (t.kind === '考试') {
        t.deadlineOnly = !t.ends && (d.deadlineOnly ?? old?.deadlineOnly) === true
        t.examType = normalizeExam(t.title) || old?.examType || ''
      } else if (t.kind === '待办' && !t.ends && (d.deadlineOnly ?? old?.deadlineOnly)) {
        t.deadlineOnly = true
      } else delete t.deadlineOnly
    }
    if (t.kind === '考试' && t.ends) t.examEnd = t.ends
    if (old?.kind === '考试' && (old.due !== t.due || old.ends !== t.ends || t.kind !== old.kind)) {
      if (!t.ends || t.kind !== '考试') delete t.examEnd
      if (t.state === 'archived') t.state = 'open'
      if (t.kind !== '考试') {
        delete t.examType
        delete t.examTerm
        delete t.seat
      }
    }
    if (
      !old ||
      old.due !== t.due ||
      isAssignment(old) !== isAssignment(t) ||
      old.state !== t.state ||
      old.reminders.join() !== t.reminders.join()
    )
      t.alarms = alarms(t, now)
    return this.put(t)
  }
  repeat(d, count, every) {
    if (
      d.id ||
      d.kind !== '课程' ||
      d.due?.length !== 16 ||
      !Number.isInteger(count) ||
      count < 2 ||
      count > 26 ||
      ![1, 2].includes(every)
    )
      throw Error('请填写首课时间及 2 至 26 次课')
    return this.transaction(() => {
      const first = validate(d)
      const series = randomUUID()
      for (let i = 0; i < count; i++) {
        const task = this.save({
          ...first,
          ends: first.ends
            ? shift(first.ends.slice(0, 10), 7 * i * every) + first.ends.slice(10)
            : '',
          due: shift(first.due.slice(0, 10), 7 * i * every) + first.due.slice(10),
        })
        this.put({ ...task, series })
      }
    })
  }
  action(id, op) {
    const t = this.one(id)
    if (op === 'delete') return this.remove(id)
    if (op === 'series' && t.series)
      return this.transaction(() => {
        for (const item of this.all())
          if (item.series === t.series && item.state === 'open' && item.due >= t.due)
            this.remove(item.id)
      })
    if (op === 'later' && t.state === 'open') {
      const now = Date.now()
      if (!canSnooze(t, now)) throw Error('剩余时间不足 10 分钟')
      const next = now + 600000
      const remaining = t.alarms.filter((a) => a > now)
      if (!remaining.some((a) => Math.abs(a - next) < 60000)) remaining.push(next)
      t.alarms = remaining.sort((a, b) => a - b)
      return this.put(t)
    }
    if (op === 'accept' && t.state === 'inbox') return this.save(t, { accept: true })
    if (op === 'dismiss' && t.state === 'inbox') {
      t.state = 'dismissed'
      t.alarms = []
      return this.put(t)
    }
    if (op === 'restore' && ['expired', 'dismissed'].includes(t.state) && !t.learning) {
      t.state = 'inbox'
      t.reviewed = true
      t.alarms = []
      return this.put(t)
    }
    if (!['done', 'open'].includes(op)) throw Error('无效操作')
    t.state = op
    if (t.learning) {
      if (['done', 'submitted', 'cancelled'].includes(t.learning.state))
        throw Error('平台已确认状态')
      t.localDone = op === 'done'
      if (op === 'open') t.state = t.learning.state
    }
    if (op === 'done') t.completedAt = Date.now()
    else delete t.completedAt
    t.alarms = alarms(t, Date.now())
    return this.put(t)
  }
  merge(candidate, target, d) {
    return this.transaction(() => {
      const a = this.one(candidate),
        b = this.one(target)
      if (a.state !== 'inbox' || !['open', 'late'].includes(b.state) || b.parentId)
        throw Error('合并对象状态已变化')
      if (a.decision?.weekdayConflict) throw Error('请先核对日期')
      if (a.kind === '考试' && b.kind === '考试' && !!a.deadlineOnly !== !!b.deadlineOnly)
        throw Error('请分别保留开考时间和线上截止时间')
      if (a.decision?.action === 'cancel') {
        this.remove(candidate)
        return this.put({
          ...b,
          state: 'cancelled',
          alarms: [],
          notes: [a.notes, b.notes].filter(Boolean).join('\n\n').slice(0, 1800),
        })
      }
      const delta = d.due && b.due ? stamp(d.due) - stamp(b.due) : 0
      const priorEnd = b.examEnd || b.ends
      const end =
        d.ends ||
        ((d.due || b.due).length === 16 && priorEnd && Number.isFinite(delta)
          ? when(stamp(priorEnd) + delta)
          : '')
      const result = this.save({
        ...b,
        ends: end,
        due: d.due || b.due,
        place: d.place || b.place,
        link: d.link || b.link,
        notes: [d.notes, b.notes].filter(Boolean).join('\n\n'),
      })
      if (b.kind === '考试' && end) result.examEnd = end
      if (!b.source.includes(a.source)) result.source = [b.source, a.source].join(' · ')
      this.remove(candidate)
      return this.put(result)
    })
  }
  seen(k) {
    return !!this.db.prepare('SELECT 1 FROM seen WHERE k=?').get(k)
  }
  mark(k) {
    this.db.prepare('INSERT OR IGNORE INTO seen VALUES(?,?)').run(k, Date.now())
  }
  ingest(rows, source, inbox = true) {
    let n = 0
    this.transaction(() => {
      for (const row of rows) {
        if (!row.key || this.seen(row.key)) continue
        this.save(row, { source, inbox, change: row.change })
        this.mark(row.key)
        n++
      }
    })
    return n
  }
  deadlines(now, channel) {
    const rows = this.db
      .prepare(
        `SELECT body FROM tasks WHERE json_extract(body,'$.state')='open'
       AND json_extract(body,'$.kind')='待办'
       AND (json_extract(body,'$.due')=? OR (json_extract(body,'$.due')>? AND json_extract(body,'$.due')<=?))
       ORDER BY json_extract(body,'$.due')`,
      )
      .all(when(now).slice(0, 10), when(now), when(now + longestWarning * 60000))
    const result = []
    for (const row of rows) {
      const task = JSON.parse(row.body)
      const remaining = stamp(task.due) + (task.due.length === 10 ? 86400000 : 0) - now
      const alert = deadlineAlert(task, remaining)
      if (alert && !this.seen(channel + ':' + alert.key)) result.push({ task, alert })
    }
    return result.sort((a, b) => (a.alert.left || Infinity) - (b.alert.left || Infinity))
  }
  acknowledge(keys) {
    const wanted = new Set(keys)
    this.transaction(() => {
      for (const { alert } of this.deadlines(Date.now(), 'read'))
        if (wanted.has(alert.key)) this.mark('read:' + alert.key)
    })
  }
  tick(now, send) {
    const urgent = this.deadlines(now, 'bell')
    const batch = urgent.map(({ task }) => task)
    const ids = new Set(batch.map((t) => t.id))
    const ready = this.db
      .prepare(
        "SELECT body FROM tasks WHERE json_extract(body,'$.state')='open' AND json_extract(body,'$.alarms[0]')<=?",
      )
      .all(now)
    for (const row of ready) {
      const t = JSON.parse(row.body)
      if (ids.has(t.id)) continue
      if (
        !((t.deadlineOnly || isAssignment(t)) && stamp(t.due) <= now) &&
        !(['日程', '课程', '考试'].includes(t.kind) && stamp(t.due) < now - 600000)
      )
        batch.push(t)
      else {
        t.alarms = []
        this.put(t)
      }
    }
    if (
      batch.length &&
      send(
        batch,
        urgent.map(({ alert }) => alert),
      ) !== false
    ) {
      this.transaction(() => {
        for (const { alert } of urgent) this.mark('bell:' + alert.key)
        for (const t of batch) {
          if (!t.alarms?.some((a) => a <= now)) continue
          t.alarms = t.alarms.filter((a) => a > now)
          this.put(t)
        }
      })
    }
    return batch.length
  }
}
