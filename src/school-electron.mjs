import { BrowserWindow, session } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import { EAMS, SCHOOL_AUTH, isEamsPage } from './eams.mjs'
import { validTerm } from './terms.mjs'
import { queries, scanScript } from './academic.mjs'

const home = EAMS + '/home.action'
const identity = new URL(SCHOOL_AUTH).origin
const campus = new URL(home).origin
export function schoolPage(raw) {
  try {
    const url = new URL(raw)
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      (url.origin === campus || url.origin === identity)
    )
  } catch {
    return false
  }
}
// Only navigation labels are checked on IDAS. No input value or profile data leaves the page.
function pageStatus() {
  if (
    Array.from(document.querySelectorAll('input[type=password]')).some(
      (e) => e.getClientRects().length,
    )
  )
    return 'login'
  if (location.origin === 'https://idas.uestc.edu.cn') {
    const labels = new Set(['数字身份', '账号安全', '认证记录', '偏好设置', '最近访问应用'])
    const seen = new Set()
    for (const item of document.querySelectorAll('a,span,li,h1,h2,h3,h4,p,button,div')) {
      if (item.childElementCount || !item.getClientRects().length) continue
      const label = item.textContent.trim()
      if (labels.has(label)) seen.add(label)
    }
    return seen.has('数字身份') && seen.size >= 3 ? 'dashboard' : 'login'
  }
  return location.origin === 'https://eams.uestc.edu.cn' &&
    document.querySelector('.welcome_bar,a.subMenu[mytitle],a.childMenu[mytitle]')
    ? 'ready'
    : 'unknown'
}
const statusCode = '(' + pageStatus.toString() + ')()'
const scripts = new Map(Object.entries(queries).map(([key, labels]) => [key, scanScript(labels)]))
async function evaluate(view, code) {
  let timeout
  try {
    const web = view.win.webContents
    if (!code || web.isLoadingMainFrame() || view.code !== 200 || !schoolPage(web.getURL()))
      return false
    const seq = view.seq
    const value = await Promise.race([
      web.executeJavaScriptInIsolatedWorld(1001, [{ code }]),
      new Promise((resolve) => {
        timeout = setTimeout(() => resolve(false), 3000)
      }),
    ])
    return !view.win.isDestroyed() && seq === view.seq ? value : false
  } catch {
    return false
  } finally {
    clearTimeout(timeout)
  }
}

// Login and background sync share exactly one school partition, independent of all other sources.
export class ElectronSchool {
  constructor(temporary = false, profile = 'local') {
    const suffix = profile === 'local' ? '' : '-' + profile
    this.partition = session.fromPartition(
      (temporary ? 'school-test' : 'persist:uestc-eams') + suffix,
    )
    this.partition.setPermissionCheckHandler(() => false)
    this.partition.setPermissionRequestHandler((_web, _permission, reply) => reply(false))
    if (!this.partition.listenerCount('will-download'))
      this.partition.on('will-download', (e) => e.preventDefault())
  }
  get child() {
    return !!(this.browser || this.worker)
  }
  makeView(visible) {
    const win = new BrowserWindow({
      title: '成电教务 · 正在加载学校页面',
      show: visible,
      autoHideMenuBar: true,
      width: 1160,
      height: 820,
      minWidth: 790,
      minHeight: 520,
      webPreferences: {
        session: this.partition,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: visible,
        webSecurity: true,
      },
    })
    const view = { win, code: 0, seq: 0, returns: 0, announced: false }
    const web = win.webContents
    win.on('page-title-updated', (e) => e.preventDefault())
    win.on('closed', () => {
      view.seq++
      if (this.browser === view) this.browser = null
      if (this.worker === view) this.worker = null
    })
    const guard = (e) => {
      if (!schoolPage(e.url)) e.preventDefault()
    }
    web.on('will-navigate', guard)
    web.on('will-redirect', (e) => {
      if (e.isMainFrame) guard(e)
    })
    web.setWindowOpenHandler(({ url }) => {
      if (schoolPage(url)) this.load(view, url)
      return { action: 'deny' }
    })
    web.on('did-start-navigation', (e) => {
      if (!e.isMainFrame || e.isSameDocument) return
      view.seq++
      view.code = 0
      if (visible) win.setTitle('成电教务 · 正在加载学校页面')
    })
    web.on('did-navigate', (_event, _url, code) => {
      view.code = code
    })
    if (visible)
      web.on('did-finish-load', () => {
        void this.observe(view)
      })
    return view
  }
  load(view, url) {
    if (!schoolPage(url) || view.win.isDestroyed()) return
    void view.win.loadURL(url).catch((error) => {
      if (error.code === 'ERR_ABORTED' || view.win.isDestroyed()) return
      view.code = -1
      if (this.browser === view) this.signal('unavailable', '连接失败，请检查网络后重试')
    })
  }
  signal(event, title) {
    this.browser?.win.setTitle('成电教务 · ' + title)
    this.onEvent?.(event)
  }
  returnHome(view) {
    if (view.returns >= 2) return false
    this.load(view, view.returns++ === 0 ? home : SCHOOL_AUTH)
    return true
  }
  async observe(view) {
    const seq = view.seq
    const current = () => this.browser === view && seq === view.seq
    if (!current()) return
    const url = view.win.webContents.getURL()
    if (!schoolPage(url)) return
    const site = new URL(url)
    view.win.setTitle('成电教务 · ' + site.hostname)
    if (view.code !== 200) {
      if (view.code === 202) await delay(4000)
      if (!current()) return
      if (!view.fallback && site.origin === campus) {
        view.fallback = true
        this.load(view, SCHOOL_AUTH)
      } else this.signal('unavailable', '页面未打开，请稍后再试')
      return
    }
    const idas = site.origin === identity
    if (idas) {
      view.announced = false
      this.onEvent?.('authentication')
    }
    for (let count = 0; current() && count < (idas ? 600 : 12); count++) {
      const state = await evaluate(view, statusCode)
      if (!current()) return
      if (idas && state === 'dashboard') {
        if (this.returnHome(view)) this.signal('returning', '已认证，正在进入本科教务系统')
        else this.signal('dashboard', '请从最近访问应用进入本科教务系统')
        return
      }
      if (isEamsPage(url) && state === 'ready') {
        if (!view.announced) {
          view.announced = true
          this.signal('authorized', '登录成功，正在同步，可关闭窗口')
          void this.onAuthorized?.()
        }
        return
      }
      await delay(500)
    }
    if (current() && !idas && !view.fallback && !view.announced) {
      view.fallback = true
      this.load(view, SCHOOL_AUTH)
    }
  }
  async home() {
    this.worker?.win.destroy()
    const view = (this.worker = this.makeView(false))
    this.load(view, home)
    const deadline = Date.now() + 18000
    let loginSince = 0
    while (view === this.worker && Date.now() < deadline) {
      await delay(200)
      if (view !== this.worker || view.code < 0 || view.code >= 400) break
      const web = view.win.webContents
      if (web.isLoadingMainFrame() || view.code !== 200) continue
      const url = web.getURL()
      if (!schoolPage(url)) break
      const state = await evaluate(view, statusCode)
      if (view !== this.worker) break
      if (isEamsPage(url) && state === 'ready') return 'ready'
      if (state === 'dashboard') {
        if (!this.returnHome(view)) return 'unavailable'
        loginSince = 0
      } else if (state === 'login') {
        loginSince ||= Date.now()
        if (Date.now() - loginSince >= 4500) return 'expired'
      }
    }
    return 'unavailable'
  }
  async send(op, params = {}) {
    switch (op) {
      case 'login':
        if (this.browser) {
          this.browser.win.show()
          this.browser.win.focus()
          if (this.browser.code !== 200) this.load(this.browser, home)
        } else {
          this.browser = this.makeView(true)
          this.load(this.browser, home)
        }
        break
      case 'home':
        return this.home()
      case 'scan':
        if (!this.worker || !isEamsPage(this.worker.win.webContents.getURL())) return false
        if (params.view === 'selectTerm') {
          if (!validTerm(params.term)) return false
          return evaluate(
            this.worker,
            scripts.get('selectTerm').replace('__UESTC_TERM__', params.term),
          )
        }
        return evaluate(this.worker, scripts.get(params.view))
      case 'finished':
        if (this.browser?.announced)
          this.browser.win.setTitle(
            '成电教务 · ' + (params.ok ? '同步完成' : '请在待办中查看同步结果'),
          )
        break
      case 'stop':
        this.worker?.win.destroy()
        break
      case 'close':
        this.browser?.win.destroy()
        break
      case 'clear':
        this.close()
        await this.partition.clearData()
        break
      default:
        return false
    }
    return true
  }
  close() {
    this.worker?.win.destroy()
    this.browser?.win.destroy()
  }
}
