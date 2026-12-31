import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { stamp, defaults, when, extract, shift } from './dates.mjs'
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
  if (link && (!URL.canParse(link) || new URL(link).protocol !== 'https:'))
    throw Error('请使用 HTTPS 链接')
  return {
    title,
    due,
    kind,
    reminders,
    link,
    place: clean(d.place, 100),
    course: clean(d.course, 80),
    notes: clean(d.notes, 1800),
  }
}
function alarms(task, now) {
  if (!task.due || task.due.length === 10 || task.state !== 'open') return []
  const end = stamp(task.due)
  if (end < now) return []
  const times = task.reminders.map((minutes) => end - minutes * 60000).sort((a, b) => a - b)
  return [...new Set(times.map((t) => Math.max(t, now)))]
}
export class Store {
  constructor(file = ':memory:') {
    this.db = new DatabaseSync(file)
    this.db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY,v TEXT);
 CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY,body TEXT NOT NULL);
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
    this.db.prepare('INSERT OR REPLACE INTO kv VALUES(?,?)').run(k, JSON.stringify(v))
  }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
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
  put(t) {
    this.db
      .prepare('INSERT INTO tasks VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body')
      .run(t.id, JSON.stringify(t))
    return t
  }
  remove(id) {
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
      ...validate(d),
    }
    if (opts.accept) t.state = 'open'
    if (old?.kind === '考试' && (old.due !== t.due || t.kind !== old.kind)) {
      delete t.examEnd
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
      t.alarms = [Date.now() + 600000, ...t.alarms.filter((a) => a > Date.now() + 660000)]
      return this.put(t)
    }
    if (!['done', 'open'].includes(op)) throw Error('无效操作')
    t.state = op
    t.alarms = alarms(t, Date.now())
    return this.put(t)
  }
  merge(candidate, target, d) {
    return this.transaction(() => {
      const a = this.one(candidate),
        b = this.one(target)
      if (a.state !== 'inbox' || b.state !== 'open') throw Error('合并对象状态已变化')
      const result = this.save({
        ...b,
        due: d.due || b.due,
        place: d.place || b.place,
        link: d.link || b.link,
        notes: [d.notes, b.notes].filter(Boolean).join('\n\n'),
      })
      result.source = [...new Set([...b.source.split(' · '), a.source])].join(' · ')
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
  messages(result, account, groups) {
    let n = 0
    const missing = new Set(result.gaps || [])
    this.transaction(() => {
      for (const e of result.events.sort((a, b) => a.sendTime - b.sendTime)) {
        const group = groups.find((g) => g.id === e.convId)
        if (!group) continue
        if (e.type === 'mass') {
          missing.add(e.convId)
          continue
        }
        if (e.sendTime < group.since) continue
        const k = 'qq:' + account + ':' + group.id + ':' + e.msgId
        if (this.seen(k)) continue
        const d = extract(e.text, e.sendTime * 1000)
        if (d) {
          if (d.link && !URL.canParse(d.link)) d.link = ''
          this.save(
            { ...d, course: group.course },
            { source: 'QQ · ' + group.name, inbox: true, change: d.change },
          )
          n++
        }
        this.mark(k)
      }
      if (missing.size) this.set('missing', [...new Set([...this.get('missing', []), ...missing])])
    })
    return n
  }
  tick(now, send) {
    const batch = []
    for (const t of this.all()) {
      if (t.state !== 'open' || !t.alarms.some((n) => n <= now)) continue
      if (!(['课程', '考试'].includes(t.kind) && stamp(t.due) < now - 600000)) batch.push(t)
      else {
        t.alarms = []
        this.put(t)
      }
    }
    if (batch.length && send(batch) !== false) {
      this.transaction(() => {
        for (const t of batch) {
          t.alarms = t.alarms.filter((a) => a > now)
          this.put(t)
        }
      })
    }
    return batch.length
  }
}
