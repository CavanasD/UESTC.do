import { BrowserWindow } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import { mooc, overview } from './course-sync.mjs'
import { courseCard, courseList } from './links.mjs'
import { inspectionScript } from './inspect.mjs'

const read = (web, code) => web.executeJavaScriptInIsolatedWorld(1001, [{ code }])
const scan = inspectionScript(mooc)

function inspect(page) {
  if (!page) return null
  if (page.login || page.rows.length || page.courses.length) return page
  const text = document.body?.innerText || ''
  if (/(?:请先登录|登录后查看|登录后继续)/.test(text)) return { login: true }
  if (document.querySelector('.eaxmListItem,.u-examListItem,.u-quizHwListItem')) return null
  if (/暂无(?:新版)?(?:考试|作业|测验)|尚未发布(?:考试|作业|测验)/.test(text)) return page
  return null
}
const code = scan + '.then(' + inspect.toString() + ')'

async function stablePage(web, signal, valid, home) {
  let prior = ''
  for (let n = 0; n < 16 && !signal.aborted; n++) {
    await delay(510, undefined, { signal })
    if (!valid(web.getURL())) return { login: true }
    const page = await read(web, code)
    if (page?.login) return page
    if (!page || (home ? !page.courses.length : !page.rows.length && n < 5)) {
      prior = ''
      continue
    }
    const value = JSON.stringify(page)
    if (value === prior && valid(web.getURL())) return page
    prior = value
  }
  return null
}

// Some campus cards have no href. Let the course title request its normal
// learning page, then discard the popup and retain only the canonical list URL.
function openTitle(name) {
  const matches = Array.from(document.querySelectorAll('a.j-course-card-box .title .text')).filter(
    (el) => el.getClientRects().length && el.innerText.trim().replace(/\s+/g, ' ') === name,
  )
  if (matches.length !== 1) return false
  matches[0].click()
  return true
}

async function discover(web, page, valid, signal, onOpen) {
  for (const course of page.courses.slice(0, 50)) {
    if (signal.aborted || !valid(web.getURL())) break
    if (course.list) continue
    const next = Promise.withResolvers()
    onOpen(next.resolve)
    const clicked = await read(
      web,
      '(' + openTitle.toString() + ')(' + JSON.stringify(course.name) + ')',
    )
    if (!clicked) continue
    const list = await Promise.race([next.promise, delay(1400, '', { signal })])
    if (!list) break
    course.list = list
  }
  return page
}

// Each refresh uses only the app's course profile. The overview may open
// course titles, while a list is restricted to its exact course and term.
export async function readCourse(partition, list, signal) {
  const home = list === overview
  const valid = (url) => (home ? url === overview : courseList(mooc, url) === list)
  if (signal.aborted || !list || !valid(list)) return null
  const win = new BrowserWindow({
    show: false,
    width: 1100,
    height: 800,
    webPreferences: {
      partition,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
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
  const stop = AbortSignal.any([signal, AbortSignal.timeout(20000)])
  stop.addEventListener('abort', close, { once: true })
  let redirected = false,
    pending
  const capture = (url) => {
    const target = home && courseCard(url)
    if (!target || !pending) return false
    pending(target)
    pending = null
    return true
  }
  const guard = (event, url) => {
    if (!valid(url)) {
      if (!capture(url)) redirected = true
      event.preventDefault()
    }
  }
  web.setWindowOpenHandler(({ url }) => {
    capture(url)
    return { action: 'deny' }
  })
  web.on('will-navigate', guard)
  web.on('will-redirect', guard)
  try {
    await web.loadURL(list)
    const page = await stablePage(web, stop, valid, home)
    if (redirected) return { login: true }
    if (!home || !page?.courses?.length) return page
    return await discover(web, page, valid, stop, (accept) => {
      pending = accept
    })
  } catch {
    if (redirected) return { login: true }
    return null
  } finally {
    stop.removeEventListener('abort', close)
    profile.off('will-download', deny)
    close()
  }
}
