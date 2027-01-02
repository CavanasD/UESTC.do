import { BrowserWindow } from 'electron'
import { campusScript, nextCode } from './campus-reader.mjs'
import { campusAuth, campusPageURL } from './campus-links.mjs'
import { campusPages } from './campus-pages.mjs'

// A single short-lived view uses the same local partition as the login
// window. Only a normal school redirect can refresh an existing sign-in.
export function openCampusView(identity, signal) {
  const win = new BrowserWindow({
    show: false,
    width: 1180,
    height: 850,
    webPreferences: {
      session: identity.session,
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  })
  const web = win.webContents
  let expected = '',
    blocked = false,
    status = 0
  const guard = (event, href) => {
    if (event.isMainFrame === false) return
    if (campusPageURL(href) !== expected && !campusAuth(href)) {
      blocked = true
      event.preventDefault()
    }
  }
  web.on('will-navigate', guard)
  web.on('will-redirect', guard)
  web.on('did-navigate', (_e, _url, code) => {
    status = code
  })
  web.setWindowOpenHandler(() => ({ action: 'deny' }))
  const inspect = (code) => web.executeJavaScriptInIsolatedWorld(1001, [{ code }])
  return campusPages(identity, signal, {
    load(url) {
      expected = url
      blocked = false
      status = 0
      // A broker may cancel the initial request in favor of its own redirect.
      void web.loadURL(url).catch((e) => {
        if (expected === url && e.code !== 'ERR_ABORTED') blocked = true
      })
      return true
    },
    async capture() {
      if (blocked || web.isDestroyed()) return null
      if (web.isLoadingMainFrame() || !status) return 'pending'
      const at = web.getURL()
      if (status === 401) return { login: true }
      if (status !== 200) return null
      if (campusAuth(at))
        return new URL(at).hostname === 'idas.uestc.edu.cn' ? 'identity' : 'pending'
      if (campusPageURL(at) !== expected) return null
      const page = await inspect(campusScript).catch(() => null)
      if (!page || web.isDestroyed() || at !== web.getURL()) return 'pending'
      return page
    },
    next: () => campusPageURL(web.getURL()) === expected && inspect(nextCode),
    close() {
      if (!win.isDestroyed()) win.destroy()
    },
  })
}
