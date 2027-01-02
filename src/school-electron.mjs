import { bindLogin, fillPreferences } from './vault/electron.mjs'
import { BrowserWindow, dialog } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import { EAMS, SCHOOL_AUTH, isEamsPage } from './eams.mjs'
import { validTerm } from './terms.mjs'
import { SchoolIdentity } from './school-identity.mjs'
import { identityCode, statusCode } from './school-status.mjs'
import { queries, scanScript } from './academic.mjs'
import { transcriptCode, semesterGradesCode, gradeDetailCode } from './transcript.mjs'
import { catalogCode } from './course/scripts.mjs'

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
const scripts = new Map(Object.entries(queries).map(([key, labels]) => [key, scanScript(labels)]))
async function evaluate(view, code, timeoutMs = 3000) {
  let timeout
  try {
    const web = view.win.webContents
    if (!code || web.isLoadingMainFrame() || view.code !== 200 || !schoolPage(web.getURL()))
      return false
    const seq = view.seq
    const value = await Promise.race([
      // Only the catalog reader needs the lesson table published by EAMS in its page world.
      code === catalogCode
        ? web.executeJavaScript(catalogCode)
        : web.executeJavaScriptInIsolatedWorld(1001, [{ code }]),
      new Promise((resolve) => {
        timeout = setTimeout(() => resolve(false), timeoutMs)
      }),
    ])
    return !view.win.isDestroyed() && seq === view.seq ? value : false
  } catch {
    return false
  } finally {
    clearTimeout(timeout)
  }
}

export class ElectronSchool {
  constructor(temporary = false, profile = 'local') {
    this.identity = new SchoolIdentity(temporary, profile)
    this.partition = this.identity.session
    this.generation = 0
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
        ...(visible && this.vault && fillPreferences('成电教务')),
      },
    })
    const view = { win, code: 0, seq: 0, returns: 0, announced: false }
    const web = win.webContents
    if (visible && this.vault) bindLogin(web, win, '成电教务', this.vault, this.identity)
    win.on('page-title-updated', (e) => e.preventDefault())
    win.on('closed', () => {
      view.seq++
      if (visible) this.identity.finish(web)
      if (this.browser === view) {
        this.browser = null
        if (!view.announced) this.onEvent?.('closed')
      }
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
    web.on('did-navigate', (_event, url, code) => {
      view.code = code
      if (code === 202 && new URL(url).origin === campus) view.verifying = true
    })
    if (visible)
      web.on('did-finish-load', () => {
        void this.observe(view)
      })
    return view
  }
  load(view, url) {
    if (!schoolPage(url) || view.win.isDestroyed()) return
    const fresh = this.browser === view && (url === home || url === SCHOOL_AUTH)
    const options = fresh ? { extraHeaders: 'Cache-Control: no-cache\n' } : {}
    void view.win.loadURL(url, options).catch((error) => {
      if (error.code === 'ERR_ABORTED' || view.win.isDestroyed()) return
      view.code = -1
      if (this.browser === view) this.signal('unavailable', '连接失败，请检查网络后重试')
    })
  }
  signal(event, title) {
    if (event === 'unavailable' && this.browser) this.identity.finish(this.browser.win.webContents)
    this.browser?.win.setTitle('成电教务 · ' + title)
    this.onEvent?.(event)
  }
  async verificationFailed(view, current) {
    this.signal('verification', '浏览器验证未完成')
    const { response } = await dialog.showMessageBox(view.win, {
      type: 'warning',
      message: '教务浏览器验证未完成',
      buttons: ['重新打开教务', '返回待办'],
      cancelId: 1,
    })
    if (!current()) return
    if (response === 1) return view.win.close()
    view.verifying = false
    view.fallback = false
    this.load(view, home)
  }
  returnHome(view) {
    if (view.returns >= 2) return false
    this.load(view, view.returns++ === 0 ? home : SCHOOL_AUTH)
    return true
  }
  resumeHome(view) {
    if (view.resumed) return false
    view.resumed = true
    this.load(view, home)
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
      if (view.code === 202 && site.origin === campus) {
        view.verifying = true
        this.signal('verifying', '学校正在验证浏览器')
        return
      }
      if (view.verifying && site.origin === campus) return this.verificationFailed(view, current)
      if (!view.fallback && !view.resumed && site.origin === campus) {
        view.fallback = true
        this.load(view, SCHOOL_AUTH)
      } else this.signal('unavailable', '页面未打开，请稍后再试')
      return
    }
    const idas = site.origin === identity
    if (idas) {
      this.identity.begin('成电教务', view.win, view.win.webContents)
      view.announced = false
      this.onEvent?.('authentication')
    }
    for (let count = 0; current() && (idas || count < 12); count++) {
      const state = idas
        ? await evaluate(view, identityCode, 35000)
        : await evaluate(view, statusCode)
      if (!current()) return
      if (!idas && state === 'verification') {
        view.verifying = true
        this.signal('verifying', '学校正在验证浏览器')
        return
      }
      if (state === 'duplicate') {
        if (this.resumeHome(view)) this.signal('returning', '正在返回教务首页')
        else {
          view.failedLogin = true
          this.signal('unavailable', '教务仍提示重复登录，请稍后重试')
        }
        return
      }
      if (idas && state === 'retryLogin') {
        if (view.retried) {
          view.failedLogin = true
          this.signal('loginFailed', '微信授权失败，请返回认证登录页重试')
          return
        }
        view.retried = true
        view.returns = 0
        this.signal('retrying', '正在重新打开统一认证')
        this.load(view, SCHOOL_AUTH)
        return
      }
      if (idas && state === 'dashboard') {
        if (this.returnHome(view)) this.signal('returning', '已认证，正在进入本科教务系统')
        else this.signal('dashboard', '请从最近访问应用进入本科教务系统')
        return
      }
      if (isEamsPage(url) && state === 'ready') {
        if (!view.announced) {
          view.announced = true
          view.verifying = false
          this.identity.finish(view.win.webContents, true)
          this.signal('authorized', '正在同步')
          void this.onAuthorized?.()
          if (view.returnToApp && current()) view.win.destroy()
        }
        return
      }
      await delay(500)
    }
    if (current() && !idas && !view.announced && view.resumed) {
      this.signal('unavailable', '暂时无法打开教务首页')
    } else if (current() && !idas && !view.fallback && !view.announced) {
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
      if (state === 'verification') return 'verification'
      if (state === 'duplicate') {
        if (!this.resumeHome(view)) return 'unavailable'
        loginSince = 0
        continue
      }
      if (isEamsPage(url) && state === 'ready') return 'ready'
      if (state === 'dashboard') {
        if (!this.returnHome(view)) return 'unavailable'
        loginSince = 0
      } else if (
        new URL(url).origin === campus &&
        (state === 'login' || /\/login(?:\.|$)/.test(new URL(url).pathname)) &&
        !view.fallback
      ) {
        view.fallback = true
        this.load(view, SCHOOL_AUTH)
        loginSince = 0
      } else if (state === 'login') {
        loginSince ||= Date.now()
        if (Date.now() - loginSince >= 4500) return 'expired'
      }
    }
    return view === this.worker && view.verifying ? 'verification' : 'unavailable'
  }
  async send(op, params = {}) {
    switch (op) {
      case 'login': {
        const view = (this.browser ??= this.makeView(true))
        if (!view.announced || params.returnToApp)
          this.identity.begin('成电教务', view.win, view.win.webContents)
        view.returnToApp ||= params.returnToApp === true
        view.win.show()
        view.win.focus()
        if (view.win.webContents.isLoadingMainFrame() && view.seq) break
        if (view.code !== 200 || view.failedLogin || (view.announced && view.returnToApp)) {
          view.announced = false
          view.returns = 0
          view.resumed = false
          view.fallback = false
          view.retried = false
          view.failedLogin = false
          this.load(view, params.authenticate ? SCHOOL_AUTH : home)
        } else if (view.announced) this.onEvent?.('viewing')
        break
      }
      case 'home': {
        const generation = this.generation
        return this.identity.navigate(() => generation === this.generation && this.home())
      }
      case 'semesterGrades':
      case 'gradeDetail': {
        if (!this.worker || !isEamsPage(this.worker.win.webContents.getURL())) return null
        const detail = op === 'gradeDetail'
        const { key } = params
        if (detail ? !/^\d{1,15}$/.test(key) : !validTerm(key)) return null
        return evaluate(
          this.worker,
          (detail ? gradeDetailCode : semesterGradesCode).replace('__GRADE_KEY__', key),
          16000,
        )
      }
      case 'transcript':
        if (!this.worker || !isEamsPage(this.worker.win.webContents.getURL())) return null
        return evaluate(this.worker, transcriptCode, 16000)
      case 'catalog':
        if (!this.worker || !isEamsPage(this.worker.win.webContents.getURL())) return null
        return evaluate(this.worker, catalogCode, 19000)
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
        this.generation++
        this.worker?.win.destroy()
        break
      case 'close':
        this.browser?.win.destroy()
        break
      case 'clear':
        this.close()
        await this.identity.clear()
        break
      default:
        return false
    }
    return true
  }
  close() {
    this.generation++
    this.worker?.win.destroy()
    this.browser?.win.destroy()
  }
}
