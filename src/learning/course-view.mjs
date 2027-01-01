import { BrowserWindow } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import { mooc } from './course-sync.mjs'
import { courseList } from './links.mjs'
import { visibleLearning } from './reader.mjs'

function inspect(read, site) {
  const shown = (el) => el.getClientRects().length > 0
  if (Array.from(document.querySelectorAll('input[type=password]')).some(shown))
    return { login: true }
  const page = read(document, site)
  if (page.rows.length) return page
  const text = document.body?.innerText || ''
  if (/(?:请先登录|登录后查看|登录后继续)/.test(text)) return { login: true }
  if (/暂无(?:新版)?(?:考试|作业|测验)|尚未发布(?:考试|作业|测验)/.test(text)) return page
  return null
}
const code =
  '(' + inspect.toString() + ')(' + visibleLearning.toString() + ',' + JSON.stringify(mooc) + ')'

// Only refresh a previously identified list in the app's own course profile.
// A redirect, login prompt or timeout ends the read. There are no form actions.
export async function readCourse(partition, list, signal) {
  if (signal.aborted || !list || courseList(mooc, list) !== list) return null
  const win = new BrowserWindow({
    show: false,
    width: 1100,
    height: 800,
    webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  const web = win.webContents
  const profile = web.session
  const deny = (event) => event.preventDefault()
  profile.on('will-download', deny)
  profile.setPermissionRequestHandler((_w, _p, reply) => reply(false))
  profile.setPermissionCheckHandler(() => false)
  const close = () => {
    if (!win.isDestroyed()) win.destroy()
  }
  const stop = AbortSignal.any([signal, AbortSignal.timeout(15000)])
  stop.addEventListener('abort', close, { once: true })
  let redirected = false
  const guard = (event, url) => {
    if (courseList(mooc, url) !== list) {
      redirected = true
      event.preventDefault()
    }
  }
  web.setWindowOpenHandler(() => ({ action: 'deny' }))
  web.on('will-navigate', guard)
  web.on('will-redirect', guard)
  try {
    await web.loadURL(list)
    let prior = ''
    for (let n = 0; n < 16 && !stop.aborted; n++) {
      await delay(510, undefined, { signal: stop })
      if (redirected || courseList(mooc, web.getURL()) !== list) return { login: true }
      const page = await web.executeJavaScriptInIsolatedWorld(1001, [{ code }])
      if (!page) continue
      if (page.login) return page
      const value = JSON.stringify(page)
      if (value === prior && courseList(mooc, web.getURL()) === list) return page
      prior = value
    }
  } catch {
    if (redirected) return { login: true }
  } finally {
    stop.removeEventListener('abort', close)
    profile.off('will-download', deny)
    close()
  }
  return null
}
