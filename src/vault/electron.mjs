import { join } from 'node:path'
import { loginSite } from './sites.mjs'

export function fillPreferences(site) {
  return {
    preload: join(__dirname, 'fill-login.cjs'),
    // The MOOC phone and email forms are separate frames. Only this
    // sandboxed preload runs there. Page scripts have no Node access.
    nodeIntegrationInSubFrames: site === '中国大学 MOOC',
    nodeIntegration: false,
    sandbox: true,
    contextIsolation: true,
  }
}

function permittedFrame(web, frame, site) {
  if (
    !frame ||
    frame.detached ||
    frame !== web.focusedFrame ||
    loginSite(frame.url) !== site ||
    frame.origin !== new URL(frame.url).origin
  )
    return false
  if (site !== '中国大学 MOOC') return frame === web.mainFrame
  if (frame.parent !== web.mainFrame) return false
  const parent = new URL(web.getURL())
  return (
    parent.origin === 'https://www.icourse163.org' &&
    !parent.username &&
    !parent.password &&
    (['/', '/home.htm'].includes(parent.pathname) || parent.pathname.startsWith('/spoc/learn/'))
  )
}

// This handler lives on a single foreground login view. There is no global
// IPC handler for fetching an entry, and the caller cannot specify a site.
export function bindLogin(web, win, site, vault) {
  web.ipc.handle('fill-login', ({ sender, senderFrame }) => {
    try {
      if (
        sender !== web ||
        win.isDestroyed() ||
        !win.isVisible() ||
        !win.isFocused() ||
        !web.isFocused() ||
        !permittedFrame(web, senderFrame, site)
      )
        return null
      return vault.fill(site, (data) => data) || null
    } catch {
      return null
    }
  })
}
