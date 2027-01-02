import { session } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import { hiddenWeChatCode } from './school-status.mjs'

// Use one persistent browser per profile. Keep the partition which previously
// hosted university SSO on each platform. IDAS decides when to reauthenticate.
export class SchoolIdentity {
  #tail = Promise.resolve()
  #login

  constructor(temporary, profile) {
    const suffix = profile === 'local' ? '' : '-' + profile
    const existing = process.platform === 'darwin' ? 'persist:campus4' : 'persist:uestc-eams'
    this.name = (temporary ? 'school-test' : existing) + suffix
    if (!temporary && process.platform !== 'darwin') this.previous = 'persist:campus4' + suffix
    this.session = session.fromPartition(this.name)
    this.session.setPermissionCheckHandler(() => false)
    this.session.setPermissionRequestHandler((_web, _permission, reply) => reply(false))
    if (!this.session.listenerCount('will-download'))
      this.session.on('will-download', (e) => e.preventDefault())

    // IDAS renders a second WeChat control in a hidden mobile/desktop layout.
    // Electron keeps just one request handler per session, shared by both sites.
    this.session.webRequest.onBeforeRequest(
      { urls: ['https://idas.uestc.edu.cn/authserver/combinedLogin.do*'] },
      ({ frame, resourceType, webContentsId }, reply) => {
        if (resourceType !== 'subFrame') return reply({})
        if (webContentsId !== this.#login?.web.id) return reply({ cancel: true })
        if (!frame || frame.detached) return reply({})
        void Promise.race([frame.executeJavaScript(hiddenWeChatCode), delay(600, false)]).then(
          (hidden) => reply({ cancel: hidden === true }),
          () => reply({}),
        )
      },
    )
  }

  async clear() {
    await Promise.all([
      this.session.clearData(),
      this.previous && session.fromPartition(this.previous).clearData(),
    ])
  }
  dispose() {
    this.interrupt = this.resume = null
    this.session.webRequest.onBeforeRequest(null)
    this.#login = null
  }
  owns(web) {
    return web === this.#login?.web
  }
  get busy() {
    return !!this.#login
  }
  focus() {
    if (!this.#login) return false
    const { win, web } = this.#login
    win.show()
    win.focus()
    web.focus()
    return true
  }
  begin(site, win, web) {
    if (this.#login) return
    this.#login = { site, win, web }
    this.interrupt?.()
  }
  finish(web, authorized = false) {
    if (web !== this.#login?.web) return
    const { site } = this.#login
    this.#login = null
    this.resume?.(site, authorized)
  }
  // Serialize just the navigations that may redirect to IDAS. Portal parsing
  // can continue independently once its own service has answered.
  navigate(work) {
    const job = this.#tail.then(() => (this.busy ? null : work()))
    this.#tail = job.catch(() => {})
    return job
  }
}
