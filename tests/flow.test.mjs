import test from 'node:test'
import assert from 'node:assert/strict'
import { Store } from '../src/store.mjs'
import { syncLearning, advanceLearning } from '../src/learning/sync.mjs'
import {
  campusCourses,
  campusList,
  campusMooc,
  campusPageURL,
  campusTerm,
} from '../src/learning/campus-links.mjs'
import { reconcileCampus } from '../src/learning/campus-sync.mjs'
import { parseTime, extract, stamp } from '../src/dates.mjs'
import { calendar, notices, pageRows, gradeChanges, college } from '../src/sources.mjs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const now = stamp('2027-01-01T18:00')
test('按发信时间识别中文日期、跨年、改期及不确定的时间', () => {
  assert.equal(extract('本周五晚上十点前提交作业', now).due, '2027-01-01T22:00')
  assert.equal(extract('改到周日晚十点', now).due, '2027-01-03T22:00')
  assert.equal(parseTime('明天中午12:30', now).due, '2027-01-02T12:30')
  assert.equal(parseTime('1月2日', stamp('2026-12-30T13:00')).due, '2027-01-02')
  assert.equal(parseTime('下周三', now).due, '2027-01-06')
  assert.equal(parseTime('周日24:00', now).due, '2027-01-04T00:00')
  assert.equal(extract('实验三报告延期到周日', now).due, '2027-01-03')
  assert.equal(parseTime('明天 9:00-11:00', now).due, '2027-01-02T09:00')
  assert.notEqual(parseTime('1-16周 周三 第一节', now).due, '2027-01-16')
  assert.equal(extract('一起去吃饭吧', now), null)
  assert.equal(parseTime('2月31日 13:00', now).due, undefined)
})
test('待办重启保留、合并更新、取消旧闹钟和完成后停止提醒', () => {
  const dir = mkdtempSync(join(tmpdir(), 'campus-')),
    p = join(dir, 't.db')
  try {
    let db = new Store(p)
    const task = db.save({ title: '报告', due: '2099-01-02T12:00', reminders: [10] })
    db.db.close()
    db = new Store(p)
    assert.equal(db.one(task.id).title, '报告')
    const change = db.save(
      { title: '延期', due: '2099-01-04T12:00' },
      { source: '群通知', inbox: true },
    )
    const updated = db.merge(change.id, task.id, change)
    assert.equal(db.all().length, 1)
    assert.equal(
      db.tick(stamp(task.due), () => true),
      0,
    )
    assert.equal(
      db.tick(stamp(updated.due), () => false),
      1,
    )
    assert.equal(
      db.tick(stamp(updated.due), () => true),
      1,
    )
    assert.equal(
      db.tick(stamp(updated.due), () => true),
      0,
    )
    db.action(task.id, 'later')
    db.action(task.id, 'done')
    assert.deepEqual(db.one(task.id).alarms, [])
    db.db.close()
  } finally {
    rmSync(dir, { force: true, recursive: true })
  }
})
test('公告、成绩、学习平台列表独立去重，首次成绩只建基线', () => {
  const db = new Store()
  const rows = notices(
    '<li><a href="../info/1125/23666.htm" title="选课工作开始通知">选课</a><span>2026-12-22</span></li><a href="https://outside.test/info/1125/123.htm">外部链接不应导入</a>',
    'https://www.jwc.uestc.edu.cn/tzgg/xsswgg.htm',
  )
  assert.equal(rows.length, 1)
  assert.equal(db.ingest(rows, '教务处'), 1)
  assert.equal(db.ingest(rows, '教务处'), 0)
  assert.equal(college('https://uestc.edu.cn.example.org/'), false)
  const tasks = pageRows(
    ['第一次作业 截止时间 2027-01-03 17:00', '已提交作业 2027-02-06 18:00'],
    '学习通',
  )
  assert.equal(tasks.length, 2)
  assert.equal(tasks[1].label, '已提交')
  assert.equal(tasks[0].due, '2027-01-03T17:00')
  gradeChanges(db, [['离散数学', '88']])
  assert.equal(db.all().length, 1)
  gradeChanges(db, [['离散数学', '96']])
  assert.equal(db.all().length, 2)
  assert.equal(JSON.stringify(db.all()).includes('96分'), false)
})
test('周课表支持重复、排除和北京时区', () => {
  const rows = calendar(
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:course-1',
      'DTSTART:20270106T003000Z',
      'RRULE:FREQ=WEEKLY;COUNT=3',
      'EXDATE:20270113T003000Z',
      'SUMMARY:高等数学',
      'LOCATION:A101',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n'),
    now,
  )
  assert.deepEqual(
    rows.map((r) => r.due),
    ['2027-01-06T08:30', '2027-01-20T08:30'],
  )
})

test('单双周课程可单次编辑和批量取消后续', () => {
  const db = new Store()
  db.repeat({ title: '编译原理', kind: '课程', due: '2027-03-08T08:30' }, 4, 2)
  assert.deepEqual(
    db
      .all()
      .map((r) => r.due)
      .reverse(),
    ['2027-03-08T08:30', '2027-03-22T08:30', '2027-04-05T08:30', '2027-04-19T08:30'],
  )
  db.action(db.all()[1].id, 'series')
  assert.equal(db.all().length, 2)
})
import { isEamsPage, readTables } from '../src/eams.mjs'
test('EAMS 教务页限定与考试、周课表、成绩、选课窗口解析', () => {
  assert.ok(isEamsPage('https://eams.uestc.edu.cn/eams'))
  assert.ok(isEamsPage('https://eams.uestc.edu.cn/eams/example.action'))
  for (const url of [
    'https://idas.uestc.edu.cn/authserver/login',
    'https://eams.uestc.edu.cn/fake',
    'https://eams.uestc.edu.cn/eams/login.action',
    'https://eams.uestc.edu.cn.bad.test/eams',
  ])
    assert.equal(isEamsPage(url), false)
  const result = readTables([
    [
      ['课程名称', '考试日期', '考试时间', '考场', '座位号'],
      ['密码学', '2027-01-06', '14:30-16:30', '品学楼 A103', '16'],
    ],
    [
      ['课程名称', '课序号', '上课时间'],
      ['数据结构', '02', '1-16周 周五 第3至4节'],
    ],
    [
      ['课程名称', '学期', '总评成绩'],
      ['离散数学', '2026-1', '96'],
    ],
    [
      ['选课阶段', '开始时间', '截止时间'],
      ['第二轮', '2027-01-01 10:00', '2027-01-02 10:00'],
    ],
  ])
  assert.deepEqual(
    result.rows.map((t) => t.due),
    ['2027-01-06T14:30', '', '2027-01-01T10:00', '2027-01-02T10:00'],
  )
  assert.equal(result.rows[0].place, '品学楼 A103')
  assert.equal(result.grades.length, 1)
  assert.equal(
    result.rows.some((t) => t.notes.includes('96')),
    false,
  )
})

import { applyAcademic, applyElections, classesFor, semesterStart } from '../src/eams.mjs'
test('周次、单双周与节次按成电作息转换，考试改期重排提醒且不会重复添加', () => {
  const start = semesterStart('2027-03-01')
  assert.equal(start, '2027-03-01')
  assert.deepEqual(
    classesFor('1-4双周', '星期1 第5-6节', start).map((x) => x.due),
    ['2027-03-08T14:30', '2027-03-22T14:30'],
  )
  assert.deepEqual(
    classesFor('', '1,3-4周 周日 11节', start).map((x) => x.due),
    ['2027-03-07T21:10', '2027-03-21T21:10', '2027-03-28T21:10'],
  )
  assert.deepEqual(classesFor('1-4', '星期五 第12节', start), [])
  const db = new Store()
  function batch(s) {
    return readTables(
      [
        [
          ['课程名称', '考试日期', '考试时间', '考场'],
          ['线性代数', s, '09:00-11:00', '品学楼 101'],
        ],
      ],
      start,
    ).rows
  }
  const before = batch('2099-06-01')
  assert.equal(applyAcademic(db, before), 1)
  const old = db.all()[0]
  assert.equal(applyAcademic(db, before), 0)
  assert.equal(applyAcademic(db, batch('2099-06-03')), 1)
  assert.equal(db.all().length, 1)
  const next = db.one(old.id)
  assert.equal(next.due, '2099-06-03T09:00')
  assert.notDeepEqual(old.alarms, next.alarms)
  assert.equal(applyAcademic(db, batch('')), 0)
  db.action(next.id, 'delete')
  assert.equal(applyAcademic(db, batch('2099-06-04')), 0)
  assert.equal(db.all().length, 0)
  db.db.close()
})
test('选课日志只推送新记录，不把操作时间当成上课时间', () => {
  const db = new Store()
  const log = (result) =>
    readTables([
      [
        ['课程名称', '操作时间', '操作类型', '操作结果'],
        ['离散数学', '2027-01-01 12:00', result, '成功'],
      ],
    ])
  assert.deepEqual(log('选课').modules, ['选课'])
  assert.equal(log('选课').rows.length, 0)
  assert.equal(applyElections(db, log('选课').elections), 0)
  assert.equal(applyElections(db, log('退课').elections), 1)
  assert.equal(applyElections(db, log('退课').elections), 0)
  assert.equal(db.all()[0].state, 'inbox')
  db.db.close()
})

import { examStatus } from '../src/exams.mjs'
test('期中与期末分别去重，升级保留提醒和自定义标题，已结束的考试不补发提醒', () => {
  const db = new Store()
  const head = ['课程序号', '课程名称', '考试日期', '考试安排', '考试类型', '座位号']
  const row = (day, type) => ['101', '数据结构', day, '9:30-11:30', type, '15']
  const legacy = readTables([[head, row('2099-06-01', '')]], '2099-03-02').rows[0]
  const current = readTables(
    [
      [
        head,
        row('2099-06-01', '期末考试'),
        row('2099-05-01', '期中考试'),
        row('2020-03-02', '期末考试'),
      ],
    ],
    '2099-03-02',
  ).rows
  assert.equal(current[0].identity, legacy.identity)
  assert.equal(current[0].key, legacy.key)
  assert.equal(new Set(current.map((r) => r.identity)).size, 3)
  assert.equal(applyAcademic(db, [legacy]), 1)
  const old = db.save({ ...db.all()[0], reminders: [30] })
  assert.equal(applyAcademic(db, current), 1)
  const updated = db.one(old.id)
  assert.deepEqual(updated.alarms, old.alarms)
  assert.equal(updated.title, '数据结构 · 期末考试')
  assert.equal(updated.seat, '15')
  assert.equal(updated.examEnd, '2099-06-01T11:30')
  assert.equal(examStatus(updated, '2099-06-01T09:29'), '待考')
  assert.equal(examStatus(updated, '2099-06-01T09:30'), '考试中')
  assert.equal(examStatus(updated, '2099-06-01T11:30'), '已结束')
  const archived = db.all().find((t) => t.state === 'archived')
  assert.deepEqual(archived.alarms, [])
  assert.equal(applyAcademic(db, current), 0)
  assert.equal(db.all().length, 3)
  db.put({ ...updated, title: '自己命名', examType: undefined })
  applyAcademic(db, current)
  assert.equal(db.one(old.id).title, '自己命名')
  const moved = db.save({ ...archived, due: '2099-05-12T10:00' })
  assert.equal(moved.state, 'open')
  assert.ok(!moved.examEnd)
  assert.ok(moved.alarms.length)
  db.db.close()
})

test('成电慕课按开课学期与教学班同步，跨年截止与重复通知不改归属', async (t) => {
  const db = new Store()
  t.after(() => db.db.close())
  db.set('viewTerm', '2025-2')
  const term = campusTerm('2026-2027第1学期')
  const courses = [1, 2, 3].map((id) => ({
    name: '课程甲',
    list: campusList('https://mooc2.uestc.edu.cn/course/' + id + '/content#/', true),
    term: id === 3 ? '2025-2' : term,
  }))
  assert.equal(campusPageURL(campusCourses + '?pageIndex=2'), campusCourses)
  assert.equal(campusPageURL(campusCourses.replace('#/', '#?pageIndex=2')), campusCourses)
  assert.equal(campusList(courses[0].list + '?pageIndex=1'), courses[0].list)
  assert.equal(campusList(courses[0].list + 'detail/7?pageIndex=1'), '')
  assert.equal(campusList(campusCourses), '')
  const task = { title: '实验报告', due: '2027.02.05 15:00' }
  const rows = courses.flatMap(({ list }) =>
    reconcileCampus([{ list, title: task.title, label: '未提交' }], [task, task]),
  )
  const result = await syncLearning(db, campusMooc, { courses, rows }, { now })
  assert.equal(result.courses, 2)
  assert.equal(result.total, 2)
  assert.ok(db.all().every((x) => x.learning.term === '2026-1' && x.due === '2027-02-05T15:00'))
  await syncLearning(db, campusMooc, { rows: [{ ...rows[0], label: '已结束 已提交' }] }, { now })
  const first = db.all().find((x) => x.learning.list === courses[0].list)
  assert.equal(first.state, 'submitted')
  assert.deepEqual(first.alarms, [])
  assert.equal(db.all().filter((x) => x.state === 'open').length, 1)
})

test('学习进度以任务为单位更新，退回、延期、截止和重复读取保留个人编辑', async () => {
  const db = new Store()
  const now = Date.parse('2027-01-04T12:00:00+08:00')
  const read = (label, due = '2027/01/05 18:00') =>
    syncLearning(
      db,
      '学习通',
      { course: '课程甲', rows: [{ title: '实验三', label, due }] },
      { now },
    )
  await read('未提交')
  const task = db.all()[0]
  assert.ok(task.alarms.length)
  db.save({ ...task, notes: '自定义备注', title: '实验个人版' })
  await read('已提交')
  assert.equal(db.one(task.id).state, 'submitted')
  assert.deepEqual(db.one(task.id).alarms, [])
  await read('已结束')
  assert.equal(db.one(task.id).state, 'submitted')
  await read('退回待修改', '2027/01/06 17:00')
  assert.ok(db.one(task.id).alarms.length)
  assert.equal(await advanceLearning(db, now + 3 * 86400000), 1)
  assert.equal(db.one(task.id).state, 'expired')
  await read('已完成')
  assert.equal(db.one(task.id).state, 'done')
  assert.equal(db.one(task.id).notes, '自定义备注')
  assert.equal(db.one(task.id).title, '实验个人版')
  assert.equal((await read('已完成')).updated, 0)
  assert.equal(db.all().length, 1)
  db.db.close()
})

import { GradeBook } from '../src/grades.mjs'
import { weightedAverage } from '../src/grade-evaluation.mjs'
test('历年表、学期表与平时分按课程合并，未出总评的课不计均分', async () => {
  const db = new Store()
  const book = new GradeBook(db)
  const headers = ['学年学期', '课程代码', '课程名称', '学分']
  const a = ['2026-2027 1', 'A', '实验', '2']
  const b = ['2026-2027 1', 'B', '实验', '1']
  const { grades } = readTables([
    [
      [...headers, '最终', '期末成绩（60%）', '绩点'],
      [...a, '88', '90', '3.8'],
    ],
    [
      [...headers, '平时成绩', '比例'],
      [...b, '0', ''],
      [...a, '85', ''],
    ],
  ])
  await book.record(grades, '2026-1')
  await book.record([['实验', '88', 'a', '2026-1', '2', '—', '', { code: 'A' }]], '2026-1', {
    partial: true,
  })
  const { rows } = await book.report('2026-1')
  assert.deepEqual(
    rows.map((r) => [r.score, r.usual, r.final, r.points]),
    [
      ['88', '85', '90', '3.8'],
      ['', '0', undefined, ''],
    ],
  )
  assert.equal(rows[0].finalWeight, 60)
  assert.equal(rows[0].usualWeight, undefined)
  assert.equal(weightedAverage(rows).mean, 88)
  db.db.close()
})

test('成绩趋势按学分累计，分离评估设置和短学期，历史不足时暂停预测', async () => {
  const db = new Store()
  const book = new GradeBook(db)
  await book.record(
    [
      ['甲', '70', 'a', '2025-1', '1', '2'],
      ['乙', '80', 'b', '2025-2', '3', '3'],
      ['丙', '优秀', 'c', '2025-2', '2', '4'],
      ['丁', '0', 'd', '2025-3', '1', '0'],
      ['戊', '90', 'e', '2026-1', '5', '4'],
      ['己', '', 'f', '2026-1', '6', '', '', { usual: '100' }],
    ],
    '2026-1',
  )
  const { rows, overview } = await book.dashboard('2026-1', 'term', true)
  assert.equal(rows.length, 2)
  assert.equal(overview.mean, 76)
  assert.equal(overview.terms.at(-1).cumulativePoints, 39 / 12)
  assert.deepEqual(overview.bands, [1, 0, 1, 1, 1])
  assert.equal(overview.forecast.term, '2026-2')
  assert.equal(Math.round(overview.forecast.mean), 100)
  book.configure([{ id: rows[0].id, factor: 1.1, excluded: true }])
  const forYear = await book.dashboard('2025-2', 'year', false)
  assert.equal(forYear.overview.mean, overview.mean)
  assert.equal(forYear.overview.forecast, null)
  await book.record([['庚', '优秀', 'h', '2026-2', '1', '4']], '2026-2')
  assert.equal((await book.dashboard('2026-1', 'term', true)).overview.forecast.term, '2027-1')
  await book.record([['辛', '99', 'i', '2026-3', '2', '4']], '2026-3')
  assert.equal((await book.dashboard('2026-3', 'all', true)).overview.forecast.term, '2027-1')
  const second = new Store()
  const limited = new GradeBook(second)
  await limited.record([['样例', '95', 'g', '2026-1', '3', '4']], '2026-1')
  assert.equal((await limited.dashboard('2026-1', 'all', true)).overview.forecast, null)
  second.db.close()
  db.db.close()
})
