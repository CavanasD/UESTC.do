import { createServer } from 'node:http'
import { randomBytes, randomInt } from 'node:crypto'
import { digest } from '../engine.mjs'
import { syncLearning, loginRequired } from './sync.mjs'
import { sites, syncOrigin } from './sites.mjs'

const { host, hostname, port } = new URL(syncOrigin)
const extension = /^chrome-extension:\/\/[a-p]{32}$/

// Local, write-only delivery. One pairing per workspace, revocable independently.
export class BrowserBridge {
  constructor(db, changed) {
    this.db = db
    this.changed = changed
    this.error = ''
    this.version = 0
    this.binding = db.get('companion')
  }
  state() {
    return { paired: !!this.binding, last: this.binding?.last, error: this.error }
  }
  async start() {
    if (this.ready) return this.ready
    const server = (this.server = createServer(
      { maxHeaderSize: 4096, requestTimeout: 5000, headersTimeout: 5000, keepAliveTimeout: 1000 },
      (req, res) => {
        const done = (status, data = {}) => {
          res.writeHead(status, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            Connection: 'close',
          })
          res.end(JSON.stringify(data))
        }
        void this.route(req, done).catch(() => done(400))
      },
    ))
    server.maxConnections = 8
    server.on('clientError', (_e, socket) => socket.destroy())
    this.ready = new Promise((resolve, reject) => {
      server.once('error', () => {
        this.ready = null
        this.error = '本机同步端口不可用'
        reject(Error(this.error))
      })
      server.listen({ host: hostname, port: Number(port), exclusive: true }, () => {
        this.error = ''
        resolve()
      })
    })
    return this.ready
  }
  async pair() {
    await this.start()
    const code = String(randomInt(10000000, 100000000))
    const until = Date.now() + 120000
    this.challenge = { code, until, remaining: 5 }
    clearTimeout(this.timeout)
    this.timeout = setTimeout(() => this.cancel(), 120000)
    return { code, until }
  }
  cancel() {
    this.challenge = null
    clearTimeout(this.timeout)
    if (!this.binding) this.close()
  }
  clear() {
    this.close()
    this.db.set('companion', null)
    this.binding = null
    this.error = ''
  }
  close() {
    this.version++
    this.challenge = null
    clearTimeout(this.timeout)
    this.server?.close()
    this.server?.closeAllConnections()
    this.server = null
    this.ready = null
  }
  async route(req, send) {
    const v = this.version,
      origin = req.headers.origin || ''
    if (
      req.headers.host !== host ||
      req.method !== 'POST' ||
      !extension.test(origin) ||
      !/^application\/json(?:;|$)/.test(req.headers['content-type'] || '')
    )
      return send(403)
    const pairing = req.url === '/pair'
    const binding = this.binding
    if (
      !pairing &&
      (!binding ||
        !['/learning', '/notices', '/unpair'].includes(req.url) ||
        origin !== binding.origin ||
        digest(req.headers.authorization || '') !== binding.grant)
    )
      return send(403)
    let size = 0
    const parts = []
    for await (const part of req) {
      size += part.length
      if (size > 384000) return send(413)
      parts.push(part)
    }
    if (v !== this.version) return send(403)
    const input = JSON.parse(Buffer.concat(parts).toString('utf8'))
    if (pairing) {
      const test = this.challenge
      if (!test || test.until < Date.now() || test.remaining-- <= 0 || input.code !== test.code)
        return send(403)
      const grant = randomBytes(32).toString('base64url')
      this.version++
      this.binding = { origin, grant: digest('Bearer ' + grant), last: 0 }
      this.db.set('companion', this.binding)
      this.cancel()
      this.changed()
      return send(200, { grant })
    }
    if (req.url === '/unpair') {
      if (binding !== this.binding) return send(403)
      send(200, { ok: true })
      this.binding = null
      this.db.set('companion', null)
      if (!this.challenge) {
        this.version++
        this.server?.close()
        this.server = this.ready = null
      }
      this.changed()
      return
    }
    const active = () => v === this.version && this.binding === binding
    if (req.url === '/notices') {
      const count = await this.onNotices?.(input.list, input.links, active)
      if (!active() || count == null) return send(403)
      binding.last = Date.now()
      this.db.set('companion', binding)
      this.changed()
      return send(200, { count })
    }
    if (input?.login === true && Object.hasOwn(sites, input.site)) {
      if (loginRequired(this.db, input.site, 'browser')) this.changed()
      return send(200, { login: true })
    }
    if (
      !Object.hasOwn(sites, input.site) ||
      !Array.isArray(input.rows) ||
      !Array.isArray(input.courses)
    )
      return send(422)
    const report = await syncLearning(this.db, input.site, input, { active, via: 'browser' })
    if (!active()) return send(403)
    binding.last = Date.now()
    this.db.set('companion', binding)
    this.changed()
    send(200, { count: report.total + report.courses })
  }
}
