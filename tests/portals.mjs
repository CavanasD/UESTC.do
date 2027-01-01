import { _electron } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const data = mkdtempSync(join(tmpdir(), 'uestc-check-'))
const app = await _electron.launch({
  args: ['.'],
  env: { ...process.env, UESTC_TEST_DATA: data },
  timeout: 15000,
})
try {
  const page = await app.firstWindow()
  await page.locator('.brand').waitFor()
  await page.evaluate(() => window.campus.invoke('portal', '成电教务'))
  for (let i = 0; i < 60; i++) {
    const state = await page.evaluate(() => window.campus.invoke('state'))
    if (state.academic.enabled || state.academic.busy) throw Error('登录页被误识别')
    if (state.academic.event === 'authentication') break
    if (i === 59) throw Error('未到达学校认证页')
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  console.log('WebKit 统一身份认证页面已打开，未登录')
  await page.evaluate(() => window.campus.invoke('clear', '成电教务'))
  for (const name of ['学习通', '雨课堂', '中国大学 MOOC']) {
    const opened = app.waitForEvent('window')
    await page.evaluate((name) => window.campus.invoke('portal', name), name)
    const toolbar = await opened
    toolbar.on('pageerror', (e) => console.log(e.message.slice(0, 60)))

    try {
      await toolbar.locator('span').filter({ hasText: /\S/ }).waitFor({ timeout: 12000 })
      const host = await toolbar.locator('span').textContent()
      if (!host.includes('.')) throw Error('页面未加载')
      console.log(name, host)

      await toolbar.getByText('返回待办').click()
    } catch (e) {
      console.log('toolbar', await toolbar.locator('span').textContent())
      throw e
    }
  }
} finally {
  await app.close()
  rmSync(data, { recursive: true, force: true })
}
