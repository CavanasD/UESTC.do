import { bindLogin, fillPreferences } from './vault/electron.mjs'
import { BrowserWindow, WebContentsView, session } from 'electron'
import { join } from 'node:path'
import { allowed, portals } from './sources.mjs'
import { digest } from './keys.mjs'
import { CourseSync, mooc, overview } from './learning/course-sync.mjs'
import { readCourse } from './learning/course-view.mjs'
import { courseCard, courseList } from './learning/links.mjs'
import { syncLearning, loginRequired } from './learning/sync.mjs'
import { visibleLearning } from './learning/reader.mjs'
import { inspectionScript } from './learning/inspect.mjs'

const script = (name) =>
  '(' +
  visibleLearning.toString() +
  ')(document,' +
  JSON.stringify(name) +
  ',' +
  courseCard.toString() +
  ')'
const signIn = /\b(login|passport\d*|authserver|sso|idas|signin)\b/i
const blocked = (href) => signIn.test(href) || /answering|takeexam/i.test(href)
const active = new Map()
export async function portalCommand({ sender, senderFrame }, mode) {
  const entry = active.get(sender.id)
  if (!entry || senderFrame !== sender.mainFrame) throw Error('窗口已关闭')
  const { web, win } = entry
  if (mode === 'back' && web.navigationHistory.canGoBack()) web.navigationHistory.goBack()
  if (mode === 'refresh') web.reload()
  if (mode === 'close') win.close()
  if (mode === 'sync') return entry.scan(true)
  if (mode === 'selection') return entry.selection()
  return ''
}

export class Portals {
  constructor(db, changed, profile = 'local') {
    this.db = db
    this.changed = changed
    this.profile = profile
    this.courses = new CourseSync(
      db,
      (url, signal) => readCourse(this.partition(mooc), url, signal),
      changed,
    )
  }
  partition(name) {
    if (!Object.hasOwn(portals, name)) throw Error('来源无效')
    return (
      'persist:campus' +
      Object.keys(portals).indexOf(name) +
      (this.profile === 'local' ? '' : '-' + this.profile)
    )
  }
  close(name) {
    if (!name) this.closing = true
    if (name === mooc) this.courses.clear()
    else if (!name) this.courses.stop()
    for (const entry of active.values())
      if (entry.owner === this && (!name || entry.name === name)) entry.win.destroy()
  }
  async clear(name) {
    this.close(name)
    await session.fromPartition(this.partition(name)).clearData()
    if (this.closing) return
    const info = this.db.get('learning:' + name, {})
    this.db.set('learning:' + name, { ...info, connected: false, appLogin: false })
    this.db.set('import:' + name, null)
  }
  open(name, href) {
    if (name === '成电教务' || !Object.hasOwn(portals, name)) throw Error('未知学习平台')
    const list = courseList(name, href)
    if (name === mooc) {
      this.courses.stop()
      this.courses.browsing = true
    }
    const found = Array.from(active.values()).find((a) => a.name === name && a.owner === this)
    if (found) {
      if (list && found.web.getURL() !== list && courseList(name, found.web.getURL()))
        void found.web.loadURL(list).catch(() => {})
      found.win.show()
      found.win.focus()
      return
    }
    const [url, ...domains] = portals[name]
    const win = new BrowserWindow({
      width: 1120,
      height: 800,
      minWidth: 760,
      minHeight: 520,
      title: name,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        preload: join(__dirname, 'portal.cjs'),
      },
    })
    const partition = this.partition(name)
    const view = new WebContentsView({
      webPreferences: {
        partition,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        ...(this.vault && fillPreferences(name)),
      },
    })
    const web = view.webContents
    if (this.vault) bindLogin(web, win, name, this.vault)
    const siteSession = web.session
    siteSession.setPermissionRequestHandler((_a, _b, cb) => cb(false))
    siteSession.setPermissionCheckHandler(() => false)
    const blockDownload = (event) => event.preventDefault()
    siteSession.on('will-download', blockDownload)
    const id = win.webContents.id
    const live = () => active.has(id) && !win.isDestroyed() && !web.isDestroyed()
    const safe = (href) => allowed(href, domains)
    const frames = () =>
      web.mainFrame.framesInSubtree.filter((f) => safe(f.url) && !blocked(f.url)).slice(0, 16)
    const selection = async () => {
      for (const frame of frames()) {
        try {
          const selected = await frame.executeJavaScript(
            "document.querySelector('input[type=password]') ? '' : getSelection()?.toString().trim().slice(0,1500)",
          )
          if (selected && live()) {
            this.changed(selected, name)
            win.close()
            return ''
          }
        } catch {}
      }
      return '请先选中通知文字'
    }
    let fingerprint = '',
      running = false
    const scan = async (forced = false) => {
      if (!live() || running) return ''
      running = true
      try {
        const pages = []
        const shell = web.mainFrame
        const start = web.getURL()
        const login = shell.framesInSubtree.some(
          (f) =>
            (f === shell || (name === '学习通' && f.name?.startsWith('frame_content-'))) &&
            safe(f.url) &&
            signIn.test(new URL(f.url).hostname + new URL(f.url).pathname),
        )
        for (const frame of frames()) {
          try {
            const value =
              name === mooc && frame === shell
                ? await web.executeJavaScriptInIsolatedWorld(1001, [
                    { code: inspectionScript(name) },
                  ])
                : await frame.executeJavaScript(script(name))
            if (value) pages.push(value)
          } catch {}
        }
        if (!live() || web.getURL() !== start) return ''
        if (login || pages.some((p) => p.login)) {
          fingerprint = ''
          const status = this.db.get('learning:' + name)?.connected ? '请重新登录' : '等待登录'
          if (loginRequired(this.db, name, 'app')) this.changed()
          win.webContents.send('status', status)
          return status
        }
        const course = pages[0]?.course || ''
        const input = {
          course,
          list: courseList(name, web.getURL()),
          courses: pages.flatMap((p) => p.courses),
          rows: pages.flatMap((p) => p.rows.map((r) => ({ ...r, course: course || p.course }))),
        }
        const hash = digest(JSON.stringify(input))
        if (!forced && fingerprint === hash) return ''
        if (!input.rows.length && !input.courses.length) {
          fingerprint = ''
          return forced ? '进入作业、考试或课程列表后自动同步' : ''
        }
        const result = await syncLearning(this.db, name, input, { active: live })
        if (!live()) return ''
        fingerprint = hash
        if (name === mooc && (result.total || result.courses)) this.courses.connected()
        this.changed()
        const message =
          '已同步 · ' +
          [result.total && result.total + ' 项任务', result.courses && result.courses + ' 门课程']
            .filter(Boolean)
            .join(' · ')
        win.webContents.send('status', message)
        return message
      } finally {
        running = false
      }
    }
    active.set(id, { owner: this, win, web, name, selection, scan })
    const scanPage = () => {
      if (live() && win.isVisible())
        void scan().catch(() => {
          if (live()) win.webContents.send('status', '同步失败，点击重试')
        })
    }
    const timer = setInterval(scanPage, 7000)
    let schedule
    const later = () => {
      clearTimeout(schedule)
      schedule = setTimeout(scanPage, 960)
    }
    web.on('did-finish-load', later)
    web.on('did-frame-finish-load', later)
    web.on('did-navigate-in-page', later)
    win.on('focus', later)
    win.on('closed', () => {
      clearInterval(timer)
      clearTimeout(schedule)
      siteSession.off('will-download', blockDownload)
      active.delete(id)
      if (!web.isDestroyed()) web.close()
      if (name === mooc && !this.closing) {
        this.courses.browsing = false
        void this.courses.refresh()
      }
    })
    win.contentView.addChildView(view)
    const fit = () => {
      const [width, height] = win.getContentSize()
      view.setBounds({ x: 0, y: 52, width, height: height - 52 })
    }
    fit()
    win.on('resize', fit)
    web.setWindowOpenHandler(({ url }) => {
      if (safe(url)) void web.loadURL(url).catch(() => {})
      return { action: 'deny' }
    })
    for (const event of ['will-navigate', 'will-redirect'])
      web.on(event, (e, href) => {
        if (!safe(href)) e.preventDefault()
      })
    web.on('did-navigate', () => {
      if (!live()) return
      const url = web.getURL()
      win.webContents.send('host', safe(url) ? new URL(url).host : '')
      win.webContents.send('status', signIn.test(url) ? '等待登录' : '')
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win
      .loadFile(join(__dirname, 'portal.html'), { query: { name } })
      .then(() => web.loadURL(list || (name === mooc ? overview : url)))
      .catch(() => {
        if (!win.isDestroyed()) win.webContents.send('status', '连接失败，请刷新')
      })
  }
}
