import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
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
export function bindLogin(web, win, site, vault, identity) {
  let offered = false,
    proposal
  web.ipc.handle('fill-login', async ({ sender, senderFrame }, action) => {
    const controller = new AbortController()
    const cancel = () => controller.abort()
    const navigate = (event) => {
      if (event.isMainFrame || event.frame === senderFrame) cancel()
    }
    const focused = () =>
      !controller.signal.aborted &&
      !win.isDestroyed() &&
      !web.isDestroyed() &&
      win.isVisible() &&
      win.isFocused() &&
      web.isFocused() &&
      permittedFrame(web, senderFrame, site)
    try {
      if (sender !== web || !focused()) return null
      const start = senderFrame.url
      const automatic = action === 'automatic'
      if (action === 'offer' || automatic) {
        if (!identity?.owns(web) || !new URL(start).searchParams.has('service')) return null
        if (action === 'offer') {
          if (offered || !vault.canSignIn()) return false
          offered = true
          proposal = senderFrame
          const discard = (event) => {
            if (!event.isMainFrame) return
            web.off('did-start-navigation', discard)
            proposal = null
          }
          web.on('did-start-navigation', discard)
          return true
        }
        if (proposal !== senderFrame) return null
        proposal = null
      } else if (action !== undefined) return null
      web.on('did-start-navigation', navigate)
      web.once('destroyed', cancel)
      web.once('render-process-gone', cancel)
      win.once('hide', cancel)
      win.once('closed', cancel)
      const data = await vault.requestFill(site, {
        owner: win,
        automatic,
        signal: controller.signal,
        // The OS may restore focus a few frames after dismissing its sheet.
        ready: async () => {
          for (let i = 0; i < 12 && !focused(); i++)
            await wait(40, undefined, { signal: controller.signal })
          return focused() && senderFrame.url === start
        },
      })
      return data && focused() && senderFrame.url === start ? data : null
    } catch {
      return null
    } finally {
      web.off('did-start-navigation', navigate)
      web.off('destroyed', cancel)
      web.off('render-process-gone', cancel)
      win.off('hide', cancel)
      win.off('closed', cancel)
    }
  })
}
