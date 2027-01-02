import { app } from 'electron'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { ElectronSchool, schoolPage } from '../src/school-electron.mjs'
import { SCHOOL_AUTH, EAMS } from '../src/eams.mjs'
import { runAcademicCase } from './academic-case.mjs'
import { readSemesterGrades } from '../src/grade-query.mjs'

const dir = mkdtempSync(join(tmpdir(), 'campus-portable-'))
app.setPath('userData', dir)
app.on('window-all-closed', () => {})
app.on('quit', () => {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  } catch {
    /* Chromium may still hold its temporary files on Windows. */
  }
})
const timeout = setTimeout(() => {
  console.error('教务窗口超时')
  app.exit(1)
}, 90000)
timeout.unref()
async function duplicateLogin(school) {
  const home = EAMS + '/home.action'
  let visits = 0,
    persistent = false
  school.partition.protocol.handle('https', (request) => {
    assert.equal(request.url, home)
    const notice = ++visits === 1 || persistent
    return new Response(notice ? '<h1>请勿重复登录</h1>' : '<div class="welcome_bar">教务</div>', {
      headers: { 'Content-Type': 'text/html;charset=utf-8' },
    })
  })
  assert.equal(await school.send('home'), 'ready')
  assert.equal(visits, 2)
  persistent = true
  assert.equal(await school.send('home'), 'unavailable')
  assert.equal(visits, 4)
  await school.send('stop')
  school.partition.protocol.unhandle('https')
}
async function coursework(school) {
  let switched = false,
    rendered = false
  const root = EAMS + '/teach/grade/usual/usual-grade-std'
  const form = (id) => `<form id="semesterForm"><input id="semesterBar10Semester"></form>
    <form id="usualIndexForm"><input name="semester.id" value="${id}"></form>`
  const column = (...cells) =>
    '<table>' + cells.map((cell) => '<tr><td>' + cell + '</td></tr>').join('') + '</table>'
  const shell = `<div class="welcome_bar">教务</div>
    <a mytitle="课程管理" onclick="entry.hidden=false">课程管理</a>
    <a hidden id="entry" class="childMenu" href="${root}.action"
       onclick="grades.hidden=false;return false">平时成绩查询</a>
    <section id="grades" hidden>
      <form id="semesterForm" method="post" action="${root}.action">
        <select name="semester.id">
          <option value="82">2098-2099 2</option><option value="81">2098-2099 1</option>
        </select>
        <input type="submit" value="切换学期">
      </form>
      <form id="usualIndexForm" action="${root}!search.action">
        <input name="semester.id" value="82">
      </form>
      <div id="contentDiv"><table>
        <tr><th>学年学期</th><th>课程名称</th><th>平时成绩</th></tr>
        <tr><td>2098-2</td><td>实验</td><td>90</td></tr>
      </table></div>
    </section>
    <script>
      semesterForm.onsubmit = () => {
        const id = semesterForm.querySelector('select').value
        usualIndexForm.querySelector('input').value = id
        if (id === '81') setTimeout(() => {
          contentDiv.innerHTML = contentDiv.innerHTML.replace('2098-2','2098-1').replace('90','72')
        }, 380)
        return false
      }
    </script>`
  school.partition.protocol.handle('https', async (request) => {
    const page = (html) =>
      new Response(html, { headers: { 'Content-Type': 'text/html;charset=utf-8' } })
    const body = new URLSearchParams(await request.text())
    if (request.url === EAMS + '/home.action')
      return page(rendered ? shell : '<div class="welcome_bar">教务</div>')
    if (request.url === EAMS + '/dataQuery.action')
      return page(
        body.get('dataType') === 'projectId' ? '3' : '{id:81,schoolYear:"2098-2099",name:"1"}',
      )
    if (request.url === root + '.action') {
      switched = body.get('semester.id') === '81' && body.get('project.id') === '3'
      return page(form(switched ? 81 : 82))
    }
    if (request.url === root + '!search.action' && switched && body.get('semester.id') === '81')
      return page(`<table><tr><th>学年学期</th><th>课程名称</th><th>平时成绩</th><th>操作</th></tr>
        <tr><td>2098-2</td><td>其他学期</td><td>90</td><td></td></tr>
        <tr><td>2098-1</td><td>实验</td><td>83</td>
        <td><a href="/eams/teach/grade/usual/usual-grade-std!usualInfo.action?lessonId=7">详情</a></td></tr></table>`)
    if (request.url === root + '!usualInfo.action?lessonId=7')
      return page(`<table><tr><th>次数</th><th>成绩类型</th><th>成绩</th></tr>
        <tr><td>1</td><td>${column('课堂练习', '报告', '测验', '展示', '实验')}</td>
        <td>${column('0', '', '76', 'B+', '优秀')}</td></tr></table>`)
    return new Response(null, { status: 404 })
  })
  assert.equal(await school.send('home'), 'ready')
  const rows = await readSemesterGrades(school, '2098-1')
  assert.equal(rows.length, 1)
  assert.equal(rows[0][7].usual, '83')
  const detail = await school.send('gradeDetail', { key: rows[0][7].lesson })
  assert.deepEqual(detail.items, [
    { name: '课堂练习', score: '0' },
    { name: '测验', score: '76' },
    { name: '展示', score: 'B+' },
    { name: '实验', score: '优秀' },
  ])
  await school.send('stop')
  rendered = true
  assert.equal(await school.send('home'), 'ready')
  const changed = await readSemesterGrades(school, '2098-1')
  assert.deepEqual(
    changed.map((row) => row[7].usual),
    ['72'],
  )
  assert.deepEqual(await readSemesterGrades(school, '2097-1'), [])
  await school.send('stop')
  school.partition.protocol.unhandle('https')
}
async function testPortable() {
  assert.ok(schoolPage(EAMS))
  assert.ok(schoolPage(SCHOOL_AUTH))
  for (const url of [
    'file:///eams',
    'http://eams.uestc.edu.cn',
    'https://idas.uestc.edu.cn:8080',
    'https://user@eams.uestc.edu.cn',
    'https://eams.uestc.edu.cn.example.org/',
    'blob:https://idas.uestc.edu.cn/test',
  ])
    assert.ok(!schoolPage(url))
  const school = new ElectronSchool(true)
  await duplicateLogin(school)
  await coursework(school)
  let current, first
  school.partition.protocol.handle('https', (request) => {
    const page = (html) =>
      new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
    if (request.url === SCHOOL_AUTH) return page(current.identity || '<input type="password">')
    if (request.url !== EAMS + '/home.action') return new Response(null, { status: 404 })
    if (!current.html || first) {
      first = false
      return page('<script>location.replace(' + JSON.stringify(SCHOOL_AUTH) + ')</script>')
    }
    return page(current.html)
  })
  await runAcademicCase(school, (data) => {
    current = data
    first = !!data.identity
  })
  assert.equal(school.child, false)
  assert.equal(await school.send('scan', { view: 'tables' }), false)
  console.log('Electron EAMS fixture OK')
}
app
  .whenReady()
  .then(testPortable)
  .then(() => app.exit(0))
  .catch((e) => {
    console.error(e)
    app.exit(1)
  })
