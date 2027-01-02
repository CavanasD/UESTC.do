import { session } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import { SchoolAccess } from './school-access.mjs'
import { hiddenWeChatCode } from './school-status.mjs'

// Use one persistent browser per profile. Keep the partition which previously
// hosted university SSO on each platform. IDAS decides when to reauthenticate.
export class SchoolIdentity extends SchoolAccess {
  constructor(temporary, profile) {
    super()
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
        if (webContentsId !== this.owner?.id) return reply({ cancel: true })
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
  begin(site, win, web) {
    super.begin(site, web, () => {
      win.show()
      win.focus()
      web.focus()
    })
  }
  dispose() {
    super.dispose()
    this.session.webRequest.onBeforeRequest(null)
  }
}
