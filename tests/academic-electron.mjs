import { app } from 'electron'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { ElectronSchool, schoolPage } from '../src/school-electron.mjs'
import { SCHOOL_AUTH, EAMS } from '../src/eams.mjs'
import { runAcademicCase } from './academic-case.mjs'

const dir = mkdtempSync(join(tmpdir(), 'campus-portable-'))
app.setPath('userData', dir)
app.on('window-all-closed', () => {})
app.on('quit', () => {
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) } catch { /* Chromium may still hold its temporary files on Windows. */ }
})
const timeout = setTimeout(() => { console.error('教务窗口超时'); app.exit(1) }, 90000)
timeout.unref()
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
