import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { Academic } from '../src/academic.mjs'
import { Store } from '../src/store.mjs'
function fixture(rev) {
  const table = (...rows) =>
    '<table>' +
    rows.map((row) => '<tr>' + row.map((s) => '<td>' + s + '</td>').join('') + '</tr>').join('') +
    '</table>'
  const head = [
    '课程序号',
    '课程名称',
    '考试日期',
    '考试安排',
    '考试地点',
    '座位号',
    '考试情况',
    '考试类型',
    '其它说明',
  ]
  const otherExams = [
    '',
    table(
      head,
      ['1', '计算机网络', '2099-05-01', '09:00-11:00', '立人楼 101', '12', '', '期中考试', ''],
      ['2', '大学物理', '2020-05-02', '13:00-15:00', '品学楼 101', '10', '', '期中考试', ''],
    ),
    table(head),
  ]
  const pages = [
    [
      '我的课表',
      'courseTableForStd',
      table(
        ['节次/周次', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'],
        ['第一节', '', '', '数据结构<br>1-4单周<br>品学楼', '', '', '', ''],
      ) +
        '<script type="text/plain">activity = new TaskActivity("","","","数据结构(A101)","","品学楼","010100000000000000");\nindex =2*unitCount+0;\nindex =2*unitCount+1;</script>',
    ],
    [
      '选课',
      'stdElectCourse',
      rev
        ? '未到选课时间'
        : table(
            ['选课阶段', '开始时间', '截止时间'],
            ['第一轮', '2099-02-10 09:00', '2099-02-13 18:00'],
          ),
    ],
    [
      '我的考试',
      'stdExamTable',
      '<select name="examType.id" onchange="changeExam(this.selectedIndex)"><option>期末考试</option><option>期中考试</option><option>补缓考</option></select><div id="examTableFrame">' +
        table(head, [
          '1',
          '计算机网络',
          rev ? '2099-06-05' : '2099-06-04',
          '第14周 (2099-06-04) 14:30-16:30',
          '立人楼 203',
          '23',
          '',
          '期末',
          '',
        ]) +
        '</div>',
    ],
    [
      '我的成绩',
      'teach/grade/course/person',
      '<div id="allSemesterScoreForm"><button onclick="historyGrades()"><span>所有学期成绩</span></button><div id="semesterGrade">' +
        table(
          ['学年学期', '课程名称', '课程代码', '总评成绩', '最终', '绩点'],
          ['2098-2', '高数', '7', '87', rev ? '96' : '87', ''],
        ) +
        '</div></div>',
    ],
  ]
  return (
    '<!DOCTYPE html><meta charset="utf-8"><div class="welcome_bar">学生</div><a class="subMenu" mytitle="课程管理" href="/eams/home!childmenus.action" onclick="document.querySelector(\'section\').hidden=false;this.remove();return false">课程管理</a><section hidden>' +
    pages
      .map(
        ([name, path], i) =>
          '<a class="childMenu" mytitle="' +
          name +
          '" href="/eams/' +
          path +
          '.action" onclick="show(' +
          i +
          ');return false">点击进入</a>',
      )
      .join('') +
    '</section><main></main><script>const pages=' +
    JSON.stringify(pages.map((r) => r[2])).replaceAll('</', '<\\/') +
    ';const exams=' +
    JSON.stringify(otherExams).replaceAll('</', '<\\/') +
    ';function changeExam(i){setTimeout(()=>document.querySelector("#examTableFrame").innerHTML=exams[i],700)}' +
    ';function historyGrades(){const old=document.querySelector("#semesterGrade");old.hidden=true;setTimeout(()=>old.insertAdjacentHTML("afterend",' +
    JSON.stringify(
      table(
        ['学年学期', '课程名称', '学分', '最终', '绩点'],
        ['2098-1', '测试课程', '2', '81', '3.0'],
        ['综合实验', '1', '优秀', ''],
        ['2098-2', '高数', '4', rev ? '96' : '87', ''],
      ).replace('<td>2098-1', '<td rowspan="2">2098-1'),
    ) +
    '),900)}' +
    '; function show(i){document.querySelector("main").innerHTML=pages[i];document.querySelector("section").remove()}</script>'
  )
}

export async function runAcademicCase(school, setPage) {
  const db = new Store()
  const messages = []
  const ac = new Academic(
    db,
    () => {},
    (...args) => messages.push(args),
    school,
  )
  db.set('semester', '2099-03-02')
  try {
    const events = []
    school.onEvent = (e) => events.push(e)
    const identity =
      '<meta charset="utf-8"><main>登录中</main><script>setTimeout(()=>document.querySelector("main").innerHTML="<a>数字身份</a><span>账号安全</span><span>认证记录</span><span>偏好设置</span>",400)</script>'
    await setPage({ html: fixture(false), identity })
    await school.send('login')
    for (let i = 0; i < 120 && !ac.status().enabled; i++) await delay(100)
    assert.ok(ac.status().enabled, '登录后应自动开始首次同步')
    assert.deepEqual(events.slice(0, 3), ['authentication', 'returning', 'authorized'])
    await school.send('close')
    await ac.running
    console.log(ac.status())
    assert.equal(ac.status().problem, '')
    assert.equal((await ac.grades.report('2098-1')).rows[1].credits, '1')
    assert.equal(db.all().length, 7)
    assert.deepEqual(
      db
        .all()
        .filter((t) => t.kind === '课程')
        .map((t) => t.due)
        .sort(),
      ['2099-03-04T08:30', '2099-03-18T08:30'],
    )
    const exam = db.all().find((t) => t.examType === '期末考试')
    assert.equal(exam.examEnd, '2099-06-04T16:30')
    assert.equal(exam.seat, '23')
    const mid = db.all().find((t) => t.examType === '期中考试' && t.state === 'open')
    assert.equal(mid.due, '2099-05-01T09:00')
    assert.ok(mid.alarms.length)
    assert.deepEqual(db.all().find((t) => t.state === 'archived').alarms, [])
    assert.equal(exam.due, '2099-06-04T14:30')
    await setPage({ html: fixture(true) })
    await ac.sync(true)
    assert.equal(db.all().length, 8)
    assert.deepEqual(db.one(mid.id), mid)
    assert.equal(db.one(exam.id).due, '2099-06-05T14:30')
    assert.equal(db.all().filter((t) => t.title.includes('成绩有变更')).length, 1)
    await Promise.all([ac.loadHistory(true), ac.loadHistory(true)])
    assert.equal((await ac.grades.report('2098-1')).rows[0].course, '测试课程')
    assert.equal((await ac.grades.report('2098-2', 'year')).rows.length, 3)
    assert.equal(db.all().length, 8)
    assert.ok(ac.status().selectionClosed)
    const before = db.all()
    await setPage({ html: '' })
    await ac.sync(true)
    assert.ok(ac.status().expired)
    assert.deepEqual(db.all(), before)
    ac.reset()
    await school.send('clear')
    assert.equal(ac.status().enabled, undefined)
  } finally {
    school.close()
    db.db.close()
  }
}
