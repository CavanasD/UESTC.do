import { target } from '../tools/targets.mjs'
import { weqFixture, sample } from './weq-fixture.mjs'
import { _electron as electron } from 'playwright-core'
import pkg from '../package.json' with { type: 'json' }
import { mkdirSync, mkdtempSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'
mkdirSync('.private', { recursive: true })
const data = mkdtempSync(join(tmpdir(), 'uestc-ui-'))
const packaged = process.argv.includes('--packaged')
const app = await electron.launch({
  ...(packaged
    ? {
        executablePath: join(
          process.cwd(),
          'release',
          pkg.version,
          target().folder,
          target().executable,
        ),
        args: ['--user-data-dir=' + data],
      }
    : { args: ['.'] }),
  env: { ...process.env, UESTC_TEST_DATA: data },
  timeout: 15000,
})
const errors = []
try {
  app.process().stderr.on('data', (d) => console.log(String(d).slice(0, 500)))
  const page = await app.firstWindow({ timeout: 10000 })
  const actual = await app.evaluate(({ app }) => app.getPath('userData'))
  assert.equal(realpathSync(actual), realpathSync(data))
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (label) => page.getByText(label, { exact: true }).first().click()
  await page.locator('.brand').waitFor()
  await page.getByText('同步教务日程', { exact: true }).click()
  await page.getByText('统一身份认证', { exact: true }).waitFor()
  await page.locator('nav button').first().click()
  const shot = async (key) => {
    await page.screenshot({ scale: 'css', path: '.private/' + key + '.png' })
  }
  await shot('home')
  await click('体验示例')
  await page.locator('.example').waitFor()
  await shot('demo')
  await page.locator('nav button').nth(1).click()
  const summary = page.locator('.final-summary')
  assert.match(await summary.innerText(), /共 3 场\s*待考 2 场 · 已结束 1 场/)
  await summary.click()
  assert.match(await page.locator('.exam-stats [aria-pressed=true]').innerText(), /期末考试/)
  assert.equal(await page.locator('.task').count(), 3)
  assert.equal(await page.locator('.task.ended').count(), 1)
  assert.equal(await page.locator('.task.ended .later').count(), 0)
  assert.match(await page.locator('.task .time').first().innerText(), /14:30–16:30/)
  await shot('exams')
  await click('期中考试')
  assert.equal(await page.locator('.task').count(), 1)
  await click('补缓考')
  await page.locator('.no-exams').waitFor()
  await click('全部考试')
  assert.equal(await page.locator('.task').count(), 4)
  await page.locator('#search').fill('计算机网络')
  assert.equal(await page.locator('.task').count(), 2)
  await page.locator('nav button').nth(2).click()
  await page.getByText('核对', { exact: true }).first().click()
  await page.locator('select').selectOption({ index: 1 })
  await click('确认更新')
  await page.locator('.dialog').waitFor({ state: 'hidden' })
  await click('返回个人空间')
  await page.locator('aside .wide').click()
  await page.getByLabel('标题').fill('集成测试任务')
  await click('保存')
  await page.locator('.task strong').first().waitFor()
  await page.locator('.task .circle').first().click()
  await page.locator('.task.done').waitFor()
  await page.locator('nav button').nth(3).click()
  await shot('calendar')
  await page.locator('nav button').nth(5).click()
  await shot('sources')
  if (process.env.UESTC_SMOKE_OFFLINE === '1') {
    await page.getByLabel('专用只读令牌').waitFor()
    assert.equal(await page.getByText('连接本机 WeQ', { exact: true }).isEnabled(), true)
    assert.equal(
      await page.getByText('选择 nt_msg.db', { exact: true }).count(),
      target().mac ? 1 : 0,
    )
  } else {
    const { state, server } = await weqFixture()
    try {
      await page.getByLabel('本机端口').fill(String(server.address().port))
      await page.getByLabel('专用只读令牌').fill(sample)
      await page.getByText('连接本机 WeQ', { exact: true }).click({ timeout: 30000 })
      await page.getByLabel('课程群 10001').waitFor({ timeout: 10000 })
      assert.ok(!state.calls.some((c) => c.name === 'get_messages'))
      await page.getByLabel('课程群 10001').check()
      await page.getByPlaceholder('关联课程', { exact: true }).fill('计算机网络')
      await page.getByLabel('新选群同步范围').selectOption('7')
      await shot('weq-groups')
      await click('保存 1 个群')
      await page
        .locator('.group-status')
        .getByText(/最近消息/)
        .waitFor()
      await page.locator('nav button').nth(2).click()
      assert.equal(await page.locator('.task').count(), 2)
      await page.locator('nav button').nth(5).click()
      await click('立即检查')
      await page.getByText('新增 0 条候选').waitFor()
      await click('停止并断开')
      await page.getByLabel('专用只读令牌').waitFor()
    } finally {
      server.closeAllConnections()
      server.close()
    }
  }
  await click('教务系统')
  await shot('eams')
  await click('校园公告')
  if (process.env.UESTC_SMOKE_OFFLINE !== '1') {
    await page.getByText('订阅并同步', { exact: true }).first().click()
    await page.getByText('每小时检查', { exact: true }).waitFor({ timeout: 18000 })
  }
  await click('提醒与更新')
  await page.getByText('发送测试通知', { exact: true }).first().waitFor()
  if (target().mac && process.env.UESTC_SMOKE_OFFLINE !== '1') {
    const state = await page.evaluate(() => window.campus.invoke('state'))
    if (state.bridge.ready) await page.getByText('有效', { exact: true }).waitFor()
  }
  await shot('updates')
  assert.deepEqual(errors, [])
  console.log('UI OK')
} catch (error) {
  console.log(error.message)
  throw error
} finally {
  const child = app.process()
  const stop = setTimeout(() => child.kill('SIGTERM'), 3500)
  await app.close().catch(() => {})
  clearTimeout(stop)
  rmSync(data, { recursive: true, force: true, maxRetries: 5 })
}
