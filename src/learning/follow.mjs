// One coordinator for each platform and local profile. Opening a sign-in
// window, opting out, removing a connection or switching profiles aborts IO.
export class Follow {
  constructor(db, site, key, changed, notify) {
    Object.assign(this, { db, site, key, changed, notify })
  }
  info() {
    return this.db.get(this.key, {})
  }
  state() {
    return { ...this.info(), busy: !!this.job }
  }
  connected() {
    const previous = this.info()
    if (!previous.connected || previous.login)
      this.db.set(this.key, { connected: true, enabled: previous.enabled !== false, checked: 0 })
    const key = 'learning:' + this.site
    const old = this.db.get(key, {})
    if (!old.connected || old.appLogin)
      this.db.set(key, { ...old, connected: true, appLogin: false })
  }
  toggle(enabled) {
    const previous = this.info()
    if (!previous.connected) throw Error('请先登录' + this.site)
    this.db.set(this.key, { ...previous, enabled: !!enabled })
    if (!enabled) this.stop()
    else void this.refresh(true)
  }
  stop() {
    this.job?.abort()
    this.job = null
  }
  clear() {
    this.stop()
    this.db.set(this.key, {})
  }
  async refresh(force = false) {
    if (this.job || this.browsing) return
    const info = this.info()
    const since = Date.now() - (info.checked || 0)
    const interval = info.failed ? 10 * 60_000 : 3600_000
    if (!info.connected || (!force && (!info.enabled || info.login))) return
    let lists
    if (!force && since < interval) {
      if (since < 10 * 60_000 || Date.now() - (info.rechecked || 0) < 10 * 60_000) return
      lists = this.nearDeadline?.(info)
      if (!lists?.size) return
    }
    const job = (this.job = new AbortController())
    const active = () => !job.signal.aborted && job === this.job
    const progress = { failed: 0, loaded: 0, login: false }
    this.changed()
    try {
      await this.collect(job.signal, active, progress, lists)
    } catch {
      progress.failed++
    } finally {
      if (active()) {
        this.job = null
        const next = lists
          ? { ...info, login: progress.login, rechecked: Date.now() }
          : { ...info, ...progress, checked: Date.now() }
        this.db.set(this.key, next)
        this.changed()
        if (progress.login && !info.login)
          this.notify?.(this.site + '需要登录', '登录后继续同步作业', {
            kind: 'login',
            site: this.site,
          })
      }
    }
    return progress
  }
}
