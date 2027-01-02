import { campusHome, campusMooc } from './campus-links.mjs'
import { campusPages } from './campus-pages.mjs'
import { loginRequired } from './sync.mjs'

export function webKitPages(host, signal) {
  return campusPages(host.identity, signal, {
    load: (url) => host.send('campusLoad', { url }),
    capture: () => host.send('campusPage'),
    next: () => host.send('campusNext'),
    close() {
      if (host.child) void host.send('campusStop').catch(() => {})
    },
  })
}

// AppKit owns the foreground page. The JS side only receives the outcome of
// the school sign-in or a user-requested selection, never its redirect URL.
export class CampusWindow {
  constructor(host, follow, changed) {
    Object.assign(this, { host, follow, changed })
    host.onCampus = (message) => this.receive(message)
  }
  async open(list) {
    const { host, follow } = this
    follow.stop()
    follow.browsing = true
    this.live = true
    const info = follow.info()
    this.initial = !info.connected || !!info.login
    try {
      await host.send('campusOpen', { url: list || campusHome, returnToApp: this.initial && !list })
    } catch (error) {
      this.close()
      throw error
    }
  }
  close() {
    this.follow.browsing = false
    if (this.live && this.host.child) void this.host.send('campusClose').catch(() => {})
    this.live = false
  }
  status(text) {
    if (this.live && this.host.child) void this.host.send('campusStatus', { text }).catch(() => {})
  }
  receive({ event, value }) {
    if (!this.live) return
    const { follow } = this
    switch (event) {
      case 'closed':
      case 'unavailable':
        this.live = event !== 'closed'
        follow.browsing = false
        this.changed()
        return
      case 'selection':
        if (typeof value === 'string' && value.trim())
          this.changed(value.slice(0, 1500), campusMooc)
        return
      case 'authentication':
        follow.browsing = true
        return
      case 'authorized':
      case 'sync': {
        const force = this.initial || event === 'sync'
        this.initial = false
        follow.browsing = false
        follow.connected()
        this.changed()
        this.status('正在同步本学期作业')
        void follow.refresh(force).then((result) => {
          if (result?.login) {
            if (loginRequired(follow.db, campusMooc, 'app')) this.changed()
            this.status('请重新登录')
          } else if (result?.failed) this.status('部分课程未同步')
          else this.status(result ? '已同步 ' + result.loaded + ' 门课' : '已连接')
        })
      }
    }
  }
}
