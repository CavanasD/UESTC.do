import { BrowserWindow } from 'electron'
import { setTimeout as wait } from 'node:timers/promises'
import { campusScript } from './campus-reader.mjs'
import { campusAuth, campusCourses, campusHome, campusPageURL } from './campus-links.mjs'

// This action runs only on the hidden enrolled-course or homework list.
// Navigation stays on the same list, including during client-side pagination.
function nextPage(pageOf) {
  if (
    !pageOf(location.href) ||
    !/^\/(?:user\/courses|course\/\d+\/homework)\/?$/.test(location.pathname) ||
    document.querySelector('input[type=password]')
  )
    return false
  const next = Array.from(
    document.querySelectorAll('.list-pager .next-page-button a.pager-button'),
  ).filter(
    (el) =>
      el.getClientRects().length && !el.closest('form,.disabled,[disabled],[aria-disabled="true"]'),
  )
  if (next.length !== 1) return false
  const link = next[0].getAttribute('href')
  if (
    link &&
    !['#', '#/', 'javascript:void(0)', 'javascript:void(0);', 'javascript:;'].includes(link)
  )
    return false
  next[0].click()
  return true
}
const nextCode = '(' + nextPage.toString() + ')(' + campusPageURL.toString() + ')'
const deny = (e) => e.preventDefault()

// A single short-lived view uses the same local partition as the login
// window. Only a normal school redirect can refresh an existing sign-in.
export function openCampusView(partition, signal) {
  const win = new BrowserWindow({
    show: false,
    width: 1180,
    height: 850,
    webPreferences: {
      partition,
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  })
  const web = win.webContents,
    profile = web.session
  profile.setPermissionCheckHandler(() => false)
  profile.setPermissionRequestHandler((_web, _request, reply) => reply(false))
  profile.on('will-download', deny)
  const close = () => {
    signal.removeEventListener('abort', close)
    profile.off('will-download', deny)
    if (!win.isDestroyed()) win.destroy()
  }
  signal.addEventListener('abort', close, { once: true })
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
  const snapshot = async (before, ms) => {
    const end = Date.now() + ms
    let last = '',
      loginSince = 0
    while (!signal.aborted && !blocked && Date.now() < end) {
      await wait(340, undefined, { signal })
      if (web.isLoadingMainFrame() || !status) continue
      const at = web.getURL()
      if (status === 401) return { login: true }
      if (status !== 200) return null
      if (campusAuth(at)) {
        if (new URL(at).hostname === 'idas.uestc.edu.cn') {
          loginSince ||= Date.now()
          if (Date.now() - loginSince > 3600) return { login: true }
        }
        continue
      }
      if (campusPageURL(at) !== expected) return null
      const page = await inspect(campusScript).catch(() => null)
      if (!page || at !== web.getURL()) continue
      if (page.login) return page
      if (!page.ready) continue
      const signature = JSON.stringify(page)
      if (last === signature && before !== signature) return { page, signature }
      last = signature
    }
    return null
  }
  const read = async (url) => {
    if (signal.aborted || !url || campusPageURL(url) !== url) return null
    expected = url
    blocked = false
    status = 0
    // A broker may cancel the initial request in favor of its own redirect.
    void web.loadURL(url).catch((e) => {
      if (expected === url && e.code !== 'ERR_ABORTED') blocked = true
    })
    let value = await snapshot('', 18000)
    if (!value || value.login) return value
    const out = { ...value.page, rows: [...value.page.rows], courses: [...value.page.courses] }
    if (url === campusHome) return out
    const seen = new Set([value.signature])
    while (!signal.aborted && campusPageURL(web.getURL()) === url && (await inspect(nextCode))) {
      if (seen.size >= (url === campusCourses ? 20 : 30)) {
        out.partial = true
        break
      }
      value = await snapshot(value.signature, 6500)
      if (value?.login) return value
      if (!value || seen.has(value.signature) || value.page.term !== out.term) {
        out.partial = true
        break
      }
      seen.add(value.signature)
      out.rows.push(...value.page.rows)
      out.courses.push(...value.page.courses)
    }
    return out
  }
  return { read, close }
}
