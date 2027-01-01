import { BrowserWindow, WebContentsView, ipcMain, session } from 'electron'
import { join } from 'node:path'
import { allowed, portals, pageRows } from './sources.mjs'
const active = new Map()
const partition = (name) => 'persist:campus' + Object.keys(portals).indexOf(name)
// Only visible text on an explicitly requested non-login page. Never read inputs or credentials.
function readPage() {
  if (document.querySelector('input[type=password]')) return { blocks: [], tables: [] }
  const selected = getSelection()?.toString()?.trim()
  const parts = Array.from(
    document.querySelectorAll('tr,li,article,[class*="task"],[class*="work"],[class*="exam"]'),
  )
    .filter((e) => e.getClientRects().length)
    .slice(0, 800)
    .map((e) => e.innerText)
    .filter((s) => s && s.length < 451)
  const blocks = (document.body?.innerText || '').split('\n').filter((s) => s.length < 451)
  return { selected: selected?.slice(0, 1500), blocks: parts.concat(blocks).slice(0, 1200) }
}
export async function clearSite(name) {
  if (!Object.hasOwn(portals, name)) throw Error('来源无效')
  for (const entry of active.values()) if (entry.name === name) entry.win.destroy()
  await session.fromPartition(partition(name)).clearData()
}
export function installPortal(db, changed) {
  ipcMain.handle('portal', async ({ sender }, mode) => {
    const entry = active.get(sender.id)
    if (!entry) throw Error('未知页面')
    const { name, web, win } = entry
    if (mode === 'back') {
      if (web.navigationHistory.canGoBack()) web.navigationHistory.goBack()
      return ''
    }
    if (mode === 'refresh') {
      web.reload()
      return ''
    }
    if (mode === 'close') {
      win.close()
      return ''
    }
    if (name === '成电教务') return '教务已启用自动同步'
    const domains = portals[name].slice(1)
    const frames = web.mainFrame.framesInSubtree.filter(
      (f) => allowed(f.url, domains) && !/\b(login|passport|authserver|sso|idas)\b/i.test(f.url),
    )
    const pages = []
    for (const frame of frames.slice(0, 18)) {
      try {
        pages.push(await frame.executeJavaScript('(' + readPage.toString() + ')()'))
      } catch {}
    }
    if (!pages.length) return '请完成官方登录并进入课程或任务页面'
    const select = pages.find((p) => p.selected)?.selected
    if (select) {
      changed(select, name)
      win.close()
      return ''
    }
    const rows = pageRows(
      pages.flatMap((p) => p.blocks),
      name,
    )
    if (!rows.length) return '未识别到具体日期，请选中通知或课程文字后再次导入'
    const n = db.ingest(rows, name)
    db.set('import:' + name, Date.now())
    changed()
    return n ? '已放入收件箱 ' + n + ' 项，请核对时间' : '这些事项已导入'
  })
}
export function openSite(name) {
  if (name === '成电教务') throw Error('请通过原生窗口打开教务系统')
  if (!Object.hasOwn(portals, name)) throw Error('未知来源')
  const [url, ...domains] = portals[name]
  const win = new BrowserWindow({
    width: 1160,
    height: 820,
    minWidth: 840,
    minHeight: 540,
    title: name,
    webPreferences: { sandbox: true, contextIsolation: true, preload: join(__dirname, 'portal.cjs') },
  })
  const view = new WebContentsView({
    webPreferences: {
      partition: partition(name),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  const web = view.webContents
  web.session.setPermissionRequestHandler((_a, _b, cb) => cb(false))
  web.session.setPermissionCheckHandler(() => false)
  const blockDownload = (event) => event.preventDefault()
  const siteSession = web.session
  siteSession.on('will-download', blockDownload)
  const id = win.webContents.id
  active.set(id, { win, web, name })
  win.on('closed', () => {
    siteSession.off('will-download', blockDownload)
    active.delete(id)
    if (!web.isDestroyed()) web.close()
  })
  win.contentView.addChildView(view)
  const fit = () => {
    const [width, height] = win.getContentSize()
    view.setBounds({ x: 0, y: 74, width, height: height - 74 })
  }
  fit()
  win.on('resize', fit)
  const safe = (href) => allowed(href, domains)
  web.setWindowOpenHandler(({ url }) => {
    if (safe(url)) void web.loadURL(url).catch(() => {})
    return { action: 'deny' }
  })
  for (const event of ['will-navigate', 'will-redirect'])
    web.on(event, (e, href) => {
      if (!safe(href)) e.preventDefault()
    })
  const report = () => {
    if (!win.isDestroyed()) {
      let host = ''
      try {
        const u = new URL(web.getURL())
        host = u.host
      } catch {}
      win.webContents.send('host', host)
    }
  }
  web.on('did-navigate', report)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win
    .loadFile(join(__dirname, 'portal.html'), { query: { name } })
    .then(() => web.loadURL(url))
    .catch(() => {
      if (!win.isDestroyed()) win.webContents.send('host', '连接失败，请刷新或检查网络')
    })
}
