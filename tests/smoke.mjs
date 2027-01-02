import { _electron } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { target } from '../tools/targets.mjs'
import pkg from '../package.json' with { type: 'json' }
import { weqFixture, sample } from './weq-fixture.mjs'

const data = mkdtempSync(join(tmpdir(), 'uestc-window-'))
const packaged = process.argv.includes('--packaged')
async function check(demo) {
  const app = await _electron.launch({
    ...(packaged
      ? {
          executablePath: join(
            process.cwd(),
            'release',
            pkg.version,
            target().folder,
            target().executable,
          ),
        }
      : {}),
    args: [packaged ? '--user-data-dir=' + data : '.', ...(demo ? ['--demo'] : [])],
    env: { ...process.env, UESTC_TEST_DATA: data },
    timeout: 20000,
  })
  try {
    assert.equal(
      realpathSync(await app.evaluate(({ app }) => app.getPath('userData'))),
      realpathSync(demo ? data + '-demo' : data),
    )
    const page = await app.firstWindow({ timeout: 12000 })
    page.setDefaultTimeout(7500)
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    const click = (name, root = page) =>
      root.getByRole('button', { name, exact: true }).first().click()
    const nav = (name) => click(name, page.locator('nav'))
    await page.locator('.shell').waitFor()
    if (demo) {
      await nav('课表')
      await click('慕课')
      await page.locator('.mooc-card .mooc-all').first().click()
      await page.locator('.mooc-sheet .mooc-task').first().waitFor()
      await page.keyboard.press('Escape')
      await page.locator('.mooc-sheet').waitFor({ state: 'hidden' })
      await click('考试')
      await page.locator('.line-tabs button').filter({ hasText: '期末考试' }).click()
      assert.equal(await page.locator('.exam-table button').count(), 3)
      assert.equal(await page.locator('.exam-table .past').count(), 1)
      await nav('日历')
      await page.locator('.time-col .block').first().click()
      await page.locator('.event-info').waitFor()
      await page.keyboard.press('Escape')
      await click('月')
      await page.locator('.month-cell.today .pill').first().waitFor()
      await click('时间线')
      await page.locator('.agenda-line').first().waitFor()
    } else {
      await click('同步成电教务')
      await page.getByText('统一身份认证', { exact: true }).waitFor()
      await click('QQ 群聊', page.locator('.setting-nav'))
      await page.getByLabel('专用只读令牌').waitFor()
      if (process.env.UESTC_SMOKE_OFFLINE !== '1') {
        const { state, server } = await weqFixture()
        try {
          await page.getByLabel('本机端口').fill(String(server.address().port))
          await page.getByLabel('专用只读令牌').fill(sample)
          await click('连接本机 WeQ')
          await page.getByLabel('课程群 10001').check({ timeout: 15000 })
          assert.ok(!state.calls.some((c) => c.name === 'get_messages'))
          await page.getByPlaceholder('关联课程', { exact: true }).first().fill('计算机网络')
          await page.getByLabel('新选群同步范围').selectOption('7')
          await click('保存 1 个群')
          await page.locator('.group-status span').first().waitFor()
          await click('断开连接')
          await click('确认断开')
          await page.getByLabel('专用只读令牌').waitFor()
        } finally {
          server.closeAllConnections()
          server.close()
        }
      }
      await page.keyboard.press('Escape')
      await click('新建待办')
      await page.getByLabel('标题', { exact: true }).fill('整理笔记')
      await page.locator('.editor [type=submit]').click()
      await nav('待办')
      await click('完成 整理笔记')
      await click('撤销', page.locator('.toast').filter({ hasText: '已完成' }))
      await page.getByRole('button', { name: '完成 整理笔记' }).waitFor()
    }
    assert.deepEqual(errors, [])
  } finally {
    const stop = setTimeout(() => app.process().kill(), 3500)
    await app.close().catch(() => {})
    clearTimeout(stop)
  }
}
try {
  await check(false)
  await check(true)
  console.log('桌面窗口与独立演示正常')
} finally {
  for (const dir of [data, data + '-demo'])
    rmSync(dir, { recursive: true, force: true, maxRetries: 6 })
}
