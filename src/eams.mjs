import { periods, bells, termOf } from './terms.mjs'
export { periods } from './terms.mjs'
import { normalizeExam, examStatus } from './exams.mjs'
import { createHash } from 'node:crypto'
import { parseTime, date, shift, dow, cn, when } from './dates.mjs'
export const EAMS = 'https://eams.uestc.edu.cn/eams'
export const EAMS_LOGIN = EAMS + '/login.action'
// Link published under 教学管理系统 on www.jwc.uestc.edu.cn.
export const SCHOOL_AUTH = 'https://idas.uestc.edu.cn/authserver/login?service=' + EAMS_LOGIN
export function isEamsPage(url) {
  try {
    const p = new URL(url)
    return (
      p.origin === 'https://eams.uestc.edu.cn' &&
      !p.username &&
      !p.password &&
      /^\/eams(?:\/|$)/.test(p.pathname) &&
      !/(?:login|logout|authserver)/i.test(p.pathname)
    )
  } catch {
    return false
  }
}
const field = (headers, values, pattern) =>
  values[headers.findIndex((title) => pattern.test(title))] || ''
const idFor = (...values) =>
  'eams:' + createHash('sha256').update(JSON.stringify(values)).digest('hex')
export function readTables(tables, start = '', selectedExam = '') {
  const items = new Map(),
    grades = [],
    elections = []
  const found = new Set()
  let recognized = false
  for (const rows of tables) {
    const i = rows.findIndex((r) =>
      r.some((c) =>
        /^(?:课程名(?:称)?|考试科目|选课轮次|选课阶段|课程中文名)$/.test(c.replace(/\s/g, '')),
      ),
    )
    if (i < 0) continue
    const headers = rows[i].map((c) => c.replace(/\s/g, ''))
    const isGrade = headers.some((c) =>
      /^(?:总评成绩|最终成绩|成绩|总成绩|百分制成绩|最终|总评)$/.test(c),
    )
    const isExam = headers.some((c) =>
      /^(?:考试日期|考试时间|考试地点|考试安排|考场|考试科目)/.test(c),
    )
    const round = headers.some((c) => /^选课(?:轮次|阶段)$/.test(c))
    const history =
      !round &&
      !isGrade &&
      !isExam &&
      headers.some((c) =>
        /^(?:操作类型|选课状态|选课结果|选退课|操作时间|选课时间|选课类型)$/.test(c),
      )
    if (
      !isGrade &&
      !isExam &&
      !round &&
      !history &&
      !headers.some((c) => /上课时间|^时间$|周次|节次|上课地点|上课安排/.test(c))
    )
      continue
    recognized = true
    found.add(isGrade ? '成绩' : round || history ? '选课' : isExam ? '考试' : '课表')
    const slots = new Map()
    for (const row of rows.slice(i + 1)) {
      if (row.length !== headers.length) continue
      const get = (pattern) => field(headers, row, pattern)
      const course = get(/^(课程名(称)?|考试科目|课程中文名|选课阶段|选课轮次)$/)
      if (!course || course.length > 96 || headers.includes(course)) continue
      const semester =
          get(/^学年学期|开课学期/) || [get(/^学年$/), get(/^学期/)].filter(Boolean).join(' '),
        code = get(/^(课程代码|课程号|课序号|课程序号|教学班号)$/)
      if (history) {
        const kind = get(/^(操作类型|选退课|选课类型|操作内容|操作)$/)
        const outcome = get(/^(操作结果|结果|选课状态|选课结果|状态)$/)
        const at = get(/^(操作时间|选课时间)$/)
        const details = [kind, outcome].filter(Boolean).join(' · ')
        if (details && details.length <= 50)
          elections.push({
            key: idFor('log', semester || start, code, course, details, at),
            course,
            kind: '通知',
            title: course + ' · ' + details,
            notes: [semester, code, at].filter(Boolean).join(' · '),
            link: EAMS,
          })
        continue
      }
      if (isGrade) {
        grades.push([
          course,
          [get(/^(最终|最终成绩)$/), get(/^(总评成绩|总评|成绩|总成绩|百分制成绩)$/)].find(
            (s) => s && !['-', '未录入', '暂无'].includes(s),
          ) || '',
          [semester, code, course].join('/'),
          semester,
          get(/^(?:学分|课程学分)$/),
          get(/^(?:绩点|课程绩点)$/),
          get(/^(?:课程类别|课程类型|课程性质|课程属性|课程标记)$/),
        ])
        continue
      }
      const place = [get(/^(考试校区|校区)$/), get(/^(考试地点|考场|上课地点|地点|教室)(名称)?$/)]
        .filter(Boolean)
        .join(' · ')
      const schedule = [
        get(/^(日期|考试日期|上课日期)$/),
        get(/^(星期|上课星期)$/) && '星期' + get(/^(星期|上课星期)$/).replace(/星期|周/, ''),
        get(/^(节次|上课节次)$/) && '第' + get(/^(节次|上课节次)$/).replace(/[第节]/g, '') + '节',
        get(/^(考试时间|考试安排|上课时间(?:及?地点)?|上课安排|开始时间|选课开始时间|时间)$/),
      ]
        .filter(Boolean)
        .join(' ')
      const seat = get(/^座位号?$/),
        weeks = get(/^周次|上课周次/)
      const notes = [semester, code, weeks, schedule, seat ? '座位 ' + seat : '']
        .filter(Boolean)
        .join(' · ')
      // Week ranges and lesson numbers are not calendar dates.
      const absolute = /(?:20\d\d[年./-])?\d{1,2}[月./-]\d{1,2}(?:日|号|\s(?![单双]?周|节)|$)/.test(
        schedule,
      )
      const due = absolute ? parseTime(schedule).due || '' : ''
      const kind = round ? '选课' : isExam ? '考试' : '课程'
      const examType = isExam
        ? normalizeExam(get(/^(考试类型|考试类别)$/)) || normalizeExam(selectedExam)
        : ''
      const ends = schedule.match(/\d{1,2}[:：]\d\d\s*[-~至—–]\s*([01]?\d|2[0-3])[:：]([0-5]\d)/)
      const endTime = ends ? ends[1].padStart(2, '0') + ':' + ends[2] : ''
      const examEnd =
        isExam && due.length === 16 && endTime > due.slice(11) ? due.slice(0, 11) + endTime : ''
      // Keep the original ID for the default final-exam tab across upgrades.
      const scope = examType && examType !== '期末考试' ? kind + '-' + examType : kind
      const base = idFor(semester || start, code, course, scope)
      const order = slots.get(base) || 0
      slots.set(base, order + 1)
      const add = (title, due, suffix, lesson = {}) => {
        const key = idFor(semester, code, course, scope, schedule, place, weeks, due, suffix, seat)
        items.set(key, {
          key,
          identity: idFor(base, order, suffix),
          kind,
          ...lesson,
          ...(isExam ? { examType, examEnd, examTerm: start, seat } : {}),
          course,
          title,
          place,
          due,
          notes,
          link: EAMS,
        })
      }
      const sessions = !absolute && kind === '课程' ? classesFor(weeks, schedule, start) : []
      if (sessions.length) {
        for (const session of sessions)
          add(course, session.due, 'class-' + session.week, {
            ...session,
            courseTerm: termOf(start),
          })
        continue
      }
      add(
        round ? course + ' · 开放' : isExam ? course + ' · ' + (examType || '考试') : course,
        due,
        'start',
      )
      if (round) {
        const end = get(/^(选课结束时间|结束时间|截止时间)$/)
        if (end) add(course + ' · 截止', parseTime(end).due || '', 'end')
      }
    }
  }
  return {
    recognized,
    modules: [...found],
    rows: [...items.values()].slice(0, 1000),
    grades,
    elections,
  }
}
export function applyElections(db, logs) {
  if (!logs.length) return 0
  if (!db.get('electionsInitialized')) {
    db.transaction(() => {
      for (const item of logs) db.mark(item.key)
      db.set('electionsInitialized', true)
    })
    return 0
  }
  return db.ingest(logs, '成电教务')
}

// 电子科技大学教务处作息时间与公开校历。超出已核实学期时以用户设置为准。
export function semesterStart(today = date()) {
  if (today >= '2026-08-31' && today <= '2027-01-17') return '2026-08-31'
  if (today >= '2027-01-18' && today <= '2027-07-18') return '2027-03-01'
  return ''
}
function parseWeeks(weeks, schedule) {
  const s = (weeks || schedule).replaceAll('，', ',').replaceAll('、', ',').replace(/\s+/g, '')
  const m = s.match(/(\d{1,2}(?:[-~至—]\d{1,2})?(?:,\d{1,2}(?:[-~至—]\d{1,2})?)*)[单双]?周/)
  const list = m?.[1] || (/^[\d,~至—-]+$/.test(s) ? s : '')
  const nums = new Set()
  for (const part of list.split(',')) {
    const [from, to = from] = part.split(/[-~至—]/).map(Number)
    if (!from || to > 26 || to < from) continue
    for (let i = from; i <= to; i++)
      if (!(/单/.test(s) && i % 2 === 0) && !(/双/.test(s) && i % 2 === 1)) nums.add(i)
  }
  return [...nums]
}
export function classesFor(weeks, schedule, start) {
  if (!start || dow(start) !== 1) return []
  const day = schedule.match(/(?:星期|周)\s*([一二三四五六日天1-7])(?!\d)/)
  const unit = schedule.match(
    /(?:第|\[|(?<![\d-]))\s*(\d{1,2})(?:\s*[-~至—,，]\s*(\d{1,2}))?\s*(?:节|\])/,
  )
  if (!day || !unit || !periods[Number(unit[1]) - 1]) return []
  const offset = Number(day[1]) ? Number(day[1]) - 1 : cn.indexOf(day[1].replace('天', '日'))
  const period = Number(unit[1])
  const lastPeriod = bells[Number(unit[2]) - 1] ? Math.max(Number(unit[2]), period) : period
  return parseWeeks(weeks, schedule).map((n) => ({
    period,
    lastPeriod,
    ends: shift(start, (n - 1) * 7 + offset) + 'T' + bells[lastPeriod - 1],
    week: n,
    due: shift(start, (n - 1) * 7 + offset) + 'T' + periods[Number(unit[1]) - 1],
  }))
}
export function applyAcademic(db, rows) {
  const current = when(),
    today = current.slice(0, 10)
  let changed = 0
  db.transaction(() => {
    const index = db.get('academicIndex', {})
    const tasks = new Map(db.all().map((t) => [t.id, t]))
    for (const r of rows) {
      const id = r.identity || r.key,
        prev = index[id]
      if (!id) continue
      const old = prev && tasks.get(prev.id)
      if (prev && !old) continue
      const exam = r.kind === '考试'
      const meta = exam
        ? {
            examType: r.examType || old?.examType || '',
            examTerm: r.examTerm || old?.examTerm || '',
            examEnd: r.examEnd || '',
            seat: r.seat || '',
          }
        : {}
      const title = old && (!exam || old.title !== old.course + ' · 考试') ? old.title : r.title
      if (prev?.key === r.key) {
        if (exam && old?.kind === '考试' && r.examType && !old.examType) {
          if (old.due !== r.due) meta.examEnd = ''
          db.put({ ...old, ...meta, title })
        }
        continue
      }
      const exact = r.due?.length === 16
      const historical = exact && examStatus(r, current) === '已结束'
      if (!old && r.due && r.due.slice(0, 10) < today && !historical) continue
      // Never remove an existing time because a partial page omitted it.
      if (old?.due?.length === 16 && !exact) continue
      const draft = old
        ? {
            ...old,
            title,
            due: r.due,
            ends: r.ends || '',
            place: r.place || old.place,
            notes: old.notes === prev.notes ? r.notes : old.notes,
          }
        : r
      const task = db.save(draft, {
        source: '成电教务',
        inbox: !exact,
        accept: (old?.state === 'inbox' || old?.state === 'archived') && exact,
      })
      if (r.kind === '课程') {
        db.put(
          Object.assign(task, {
            courseTerm: r.courseTerm,
            ends: r.ends,
            week: r.week,
            period: r.period,
            lastPeriod: r.lastPeriod,
          }),
        )
      }
      if (exam) {
        Object.assign(task, meta)
        if (historical && task.state === 'open') {
          task.state = 'archived'
          task.alarms = []
        }
        // A newly discovered exam may already be inside the seven-day lead time.
        // Keep the remaining scheduled alerts without replaying missed ones.
        if (!old && task.alarms.some((a) => a > task.created))
          task.alarms = task.alarms.filter((a) => a > task.created)
        db.put(task)
      }
      tasks.set(task.id, task)
      index[id] = { id: task.id, key: r.key, notes: r.notes }
      if (!historical) changed++
    }
    db.set('academicIndex', index)
  })
  return changed
}
