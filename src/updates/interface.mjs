import { readFileSync } from 'node:fs'
import { unpackUI } from './desktop.mjs'

const origin = 'uestc://desktop/'
const mime = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript',
  css: 'text/css',
  svg: 'image/svg+xml',
}

// Only the main window uses this protocol. No request path is ever mapped to a disk path.
export class Interface {
  constructor(updates, window, index, protocol) {
    Object.assign(this, { updates, window, index })
    if (!updates.enabled) return
    protocol.handle('uestc', (request) => this.respond(request))
    window.webContents.on('render-process-gone', () => {
      if (updates.screen) void this.fallback(updates.screen)
    })
  }
  respond({ url, method }) {
    const screen = this.updates.screen
    if (!screen || method !== 'GET' || !url.startsWith(screen.prefix))
      return new Response(null, { status: 404 })
    const name = url.slice(screen.prefix.length)
    const body = screen.files.get(name)
    if (!body) return new Response(null, { status: 404 })
    return new Response(body, {
      headers: {
        'Content-Type': mime[name.split('.').at(-1)],
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  }
  async load() {
    const { updates, window, index } = this
    if (updates.closed || window.isDestroyed()) return
    let version
    try {
      version = updates.enabled && updates.ui.trial()
      if (version) {
        const { packed, bundle } = updates.ui.read(version)
        const files = unpackUI(bundle, packed)
        files.set('index.html', readFileSync(index))
        const prefix = origin + version + '/'
        const screen = { version, files, prefix }
        updates.screen = screen
        screen.timer = setTimeout(() => void this.fallback(screen), 22000)
        try {
          await window.loadURL(prefix + 'index.html')
        } catch {
          await this.fallback(screen)
        }
        return
      }
    } catch {
      if (version) {
        this.reject(version)
        if (updates.enabled && updates.ui.state.good) return this.load()
      }
    }
    updates.screen = null
    await window.loadFile(index)
  }
  ready(url, version) {
    const { screen, ui } = this.updates
    if (
      !screen ||
      version !== screen.version ||
      url !== screen.prefix + 'index.html' ||
      ui.state.trying !== version
    )
      return
    clearTimeout(screen.timer)
    try {
      ui.accept(version)
    } catch {
      void this.fallback(screen)
    }
  }
  reject(version) {
    const { updates } = this
    try {
      updates.ui.reject(version)
    } catch {
      updates.enabled = false
    }
    updates.problem = '界面更新已回退'
  }
  async fallback(screen) {
    const { updates, window } = this
    if (updates.closed || screen !== updates.screen || window.isDestroyed()) return
    clearTimeout(screen.timer)
    updates.screen = null
    this.reject(screen.version)
    await this.load()
  }
}
