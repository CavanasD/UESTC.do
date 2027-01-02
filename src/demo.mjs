import { date, shift, dow } from './dates.mjs'
import { termOf, periods, bells, estimatedStart } from './terms.mjs'

export function demoGrades(db, book) {
  const term = db.get('demoTerm')
  const previous = db.get('availableTerms').find((key) => key < term)
  const year = Number(term.slice(0, 4))
  const first = year - 2 + term.slice(4)
  const second = Number(previous.slice(0, 4)) - 1 + previous.slice(4)
  const third = year - 1 + term.slice(4)
  void book.record(
    [
      [
        '计算机网络',
        '91',
        'a',
        term,
        '3.0',
        '3.9',
        '专业必修',
        {
          code: 'CS301',
          usual: '94',
          final: '89',
          usualWeight: 40,
          finalWeight: 60,
          items: [
            { name: '课堂练习', score: '95', weight: 20 },
            { name: '课程作业', score: '90', weight: 30 },
            { name: '网络实验', score: '96', weight: 50 },
          ],
        },
      ],
      [
        '数据结构与算法',
        '87',
        'b',
        term,
        '4.0',
        '3.6',
        '',
        { usual: '94', final: '84', usualWeight: 30, finalWeight: 70 },
      ],
      ['程序设计实验', '优秀', 'c', term, '1.0', '4.0'],
      [
        '大学英语',
        '85',
        'd',
        term,
        '2.0',
        '3.5',
        '',
        { usual: '88', final: '82', usualWeight: 50, finalWeight: 50 },
      ],
      [
        '算法设计（图灵班）',
        '92',
        'e',
        previous,
        '3.0',
        '4.0',
        '',
        { usual: '95', final: '90', usualWeight: 40, finalWeight: 60 },
      ],
      [
        '程序设计',
        '89',
        'f',
        previous,
        '4.0',
        '3.8',
        '挑战性课程',
        { usual: '93', final: '85', usualWeight: 50, finalWeight: 50 },
      ],
      ['大学物理', '84', 'g', previous, '3.5', '3.4', '', { usual: '84', final: '84' }],
      ['微积分 I', '76', 'h', first, '5', '3.1'],
      ['工程制图', '83', 'i', first, '2', '3.3'],
      ['英语口语', '87', 'j', first, '2', '3.7'],
      ['微积分 II', '86', 'k', second, '5', '3.6'],
      ['线性代数', '92', 'l', second, '3', '4.0'],
      ['大学写作', '75', 'm', second, '2', '3.0'],
      ['数字逻辑', '88', 'n', third, '3', '3.8'],
      ['电路分析', '73', 'o', third, '4', '2.8'],
      ['离散数学', '86', 'p', third, '3', '3.6'],
      ['电路实验', '94', 'q', third, '1', '4.0'],
    ],
    term,
  )
}

export function seedDemo(db) {
  const day = date(),
    monday = shift(day, 1 - dow(day))
  const term = termOf(day)
  const at = (offset, time) => shift(day, offset) + (time ? 'T' + time : '')
  const sources = ['成电教务', '学习通', '中国大学 MOOC', 'QQ · 班级通知', '学院', '成电慕课']
  const item = (title, kind, n, start, end, place, course, source, props = {}) => {
    const t = db.save(
      {
        title,
        kind,
        due: n == null ? '' : at(n, start),
        ends: end ? at(n, end) : '',
        place,
        course,
      },
      { source: sources[source] || '手动添加', inbox: props.state === 'inbox' },
    )
    return db.put({ ...t, ...props, alarms: [] })
  }
  const layout = [
    [1, 1, 2, '计算机网络', '品学楼 A208'],
    [1, 5, 6, '离散数学', '立人楼 B203'],
    [2, 3, 4, '数据结构与算法', '品学楼 C105'],
    [2, 7, 8, '程序设计实验', '创新中心 312'],
    [3, 1, 2, '大学英语', '立人楼 A105'],
    [3, 5, 6, '计算机网络', '品学楼 A208'],
    [4, 3, 4, '离散数学', '立人楼 B203'],
    [4, 7, 8, '羽毛球', '综合体育馆'],
    [5, 1, 2, '数据结构与算法', '品学楼 C105'],
    [5, 5, 6, '大学物理', '品学楼 B101'],
  ]
  const cache = {}
  const year = Number(term.slice(0, 4))
  const other = term.endsWith('1') ? year - 1 + '-2' : year + '-1'
  for (const key of [term, other]) {
    const first = key === term ? shift(monday, -7 * 8) : estimatedStart(key)
    const lessons = []
    for (let week = 1; week <= 16; week++) {
      for (const [d, p, last, c, place] of layout) {
        if (key === other && d === 3) continue
        const course = key === other && c === '计算机网络' ? '操作系统' : c
        const on = shift(first, (week - 1) * 7 + d - 1)
        lessons.push({
          identity: key + '-' + on + '-' + p,
          course,
          title: course,
          kind: '课程',
          place,
          due: on + 'T' + periods[p - 1],
          ends: on + 'T' + bells[last - 1],
          week,
          period: p,
          lastPeriod: last,
        })
        if (key === term && week >= 8 && week <= 10) {
          const t = db.save(lessons.at(-1), { source: sources[0] })
          db.put({ ...t, courseTerm: key, week, period: p, alarms: [] })
        }
      }
    }
    cache[key] = { key, lessons, first, updated: Date.now(), estimated: false }
  }
  db.set('semester', cache[term].first)
  db.set('courseCache', cache)
  db.set('availableTerms', [other, term])
  db.set('demoTerm', term)
  if (dow(day) > 5) item('机器学习读书会', '日程', 0, '09:30', '11:00', '图书馆 B204', '', -1)
  item('课程设计讨论', '日程', 0, '13:30', '14:30', '图书馆 A305', '计算机网络', -1)
  item('和助教确认实验环境', '待办', 0, '16:00', '', '', '计算机网络', -1, { minutes: 15 })
  const report = item('提交链表实验报告', '待办', 0, '22:00', '', '', '数据结构与算法', 1, {
    important: true,
    minutes: 75,
    notes: '附上实验截图与复杂度分析。',
  })
  const study = (source, course, title, n, state = 'open', time = '20:00') =>
    item(title, '待办', n, time, '', '', course, source, {
      minutes: 45,
      state,
      deadlineOnly: true,
      learning: { site: sources[source], term, due: at(n, time), state, changed: Date.now() },
    })
  study(2, '离散数学', '第四章单元测验', 1)
  study(2, '离散数学', '图论习题', 3)
  study(2, '离散数学', '关系与函数', -3, 'submitted')
  study(2, '离散数学', '命题逻辑', -7, 'done')
  study(2, '离散数学', '集合运算', -12, 'expired')
  study(5, '计算机网络', '抓包实验与分析', 2)
  study(5, '计算机网络', '网络层随堂测验', -3, 'done')
  study(5, '计算机网络', '链路层协议', -10, 'done')
  study(2, '大学物理', '光学单元测验', -4, 'submitted')
  study(2, '大学物理', '相对论练习', -12, 'done')
  study(5, '大学英语', '小组演讲互评', -3, 'done')
  db.set('learning:' + sources[2], {
    courses: {
      math: { name: '离散数学', term, done: 18, total: 28, ends: at(8) },
      physics: { name: '大学物理', term, done: 24, total: 24, ends: at(10) },
      last: { name: '操作系统', term: other, done: 28, total: 30, closed: true },
    },
  })
  db.set('learning:' + sources[5], {
    courses: {
      lab: { name: '程序设计实验', term },
      badminton: { name: '羽毛球', term },
    },
  })
  item('核对下学期选课清单', '选课', 1, '09:00', '', '', '', 0)
  item('图书馆归还《编码》', '待办', 2, '18:00', '', '', '', -1)
  item('社团例会', '日程', -1, '19:00', '20:30', '活动中心 208', '', -1)
  item('英语小组展示', '日程', 2, '10:00', '11:00', '立人楼 A305', '大学英语', -1)
  item('整理期末复习提纲', '待办', 3, '21:00', '', '', '计算机网络', -1, { minutes: 90 })
  item('补交实验预习报告', '待办', -1, '23:00', '', '', '大学物理', 1, { state: 'late' })
  item('组队登记', '待办', 0, '10:30', '', '', '程序设计实验', 3, {
    state: 'done',
    completedAt: Date.now(),
  })
  item('第六章课后习题', '待办', -2, '23:00', '', '', '大学物理', 1, { state: 'submitted' })
  item('校内竞赛报名', '待办', -3, '18:00', '', '', '', 4, { state: 'expired' })
  item('提交实验室开放日回执', '待办', 1, '16:00', '', '', '', 3, {
    state: 'inbox',
    notes: '请大家明天下午四点前完成实验室开放日回执。',
    decision: { action: 'add', score: 92, reasons: ['明确截止时间', '全体通知'] },
  })
  item('链表实验报告延期', '待办', 2, '22:00', '', '', '数据结构与算法', 3, {
    state: 'inbox',
    change: true,
    notes: '原定今日的链表实验报告顺延两天，晚十点截止。',
    decision: {
      action: 'reschedule',
      related: report.id,
      score: 96,
      reasons: ['调整截止时间', '同一课程'],
    },
  })
  item('关于下学期教材征订的通知', '通知', null, '', '', '', '', 4, { state: 'inbox' })
  for (const [course, n, place, type] of [
    ['计算机网络', 2, '品学楼 A208', '期末考试'],
    ['离散数学', 5, '立人楼 B101', '期末考试'],
    ['计算机网络', -21, '品学楼 A203', '期中考试'],
    ['大学物理', -4, '品学楼 A106', '期末考试'],
  ])
    item(course + ' · ' + type, '考试', n, '14:30', '16:30', place, course, 0, {
      state: n < 0 ? 'archived' : 'open',
      examType: type,
      examEnd: at(n, '16:30'),
      examTerm: term,
      seat: '16',
    })
}

export function demoCatalog(semester) {
  const title = '通识选修'
  return {
    status: 'ok',
    platforms: [{ id: 1, title, semester }],
    lessons: [
      ['工业设计导论', '何老师', 3, 2, 38, '品学楼 A203'],
      ['摄影与视觉表达', '李老师', 1, 1, 26, '立人楼 B106'],
      ['现代音乐赏析', '陈老师', 4, 5, 40, '品学楼 C403'],
    ].map(([name, teachers, weekDay, startUnit, sc, rooms], i) => ({
      id: i + 1,
      name,
      teachers,
      campus: '清水河',
      code: 'GE20' + i,
      profileId: 1,
      profileName: title,
      credits: 2,
      seats: { sc, lc: 40 },
      arrange: [{ weekDay, startUnit, endUnit: startUnit + 1, weekStateText: '1–16 周', rooms }],
    })),
  }
}
