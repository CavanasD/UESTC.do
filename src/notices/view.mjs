import { BrowserWindow } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import { computingLists } from './catalog.mjs'
import { listScript } from './reader.mjs'

export async function readCollege(list, signal) {
  if (!computingLists.includes(list) || signal?.aborted) return []
  const view = new BrowserWindow({
    show: false,
    width: 1180,
    height: 790,
    webPreferences: {
      partition: 'campus-public-notices',
      backgroundThrottling: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  const web = view.webContents
  const profile = web.session
  const deny = (event) => event.preventDefault()
  profile.on('will-download', deny)
  profile.setPermissionRequestHandler((_, __, reply) => reply(false))
  profile.setPermissionCheckHandler(() => false)
  const close = () => {
    if (!view.isDestroyed()) view.destroy()
  }
  const stop = AbortSignal.any([AbortSignal.timeout(14000), ...(signal ? [signal] : [])])
  stop.addEventListener('abort', close, { once: true })
  web.setWindowOpenHandler(() => ({ action: 'deny' }))
  const guard = (event, url) => {
    if (url !== list) event.preventDefault()
  }
  web.on('will-navigate', guard)
  web.on('will-redirect', guard)
  try {
    await web.loadURL(list)
    for (let i = 0; i < 15 && !stop.aborted; ++i) {
      await delay(380, undefined, { signal: stop })
      if (web.getURL() !== list) return []
      const rows = await web.executeJavaScriptInIsolatedWorld(1002, [{ code: listScript }])
      if (rows.length && web.getURL() === list) return rows
    }
  } catch {
    return []
  } finally {
    stop.removeEventListener('abort', close)
    profile.off('will-download', deny)
    close()
  }
  return []
}
