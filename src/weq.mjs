import { ingestMessages, forgetContext } from './messages.mjs'
import { createHash } from 'node:crypto'
import { statSync, watch } from 'node:fs'
import { basename, dirname } from 'node:path'
import { localWeQ } from './weq-local.mjs'
const hash = (s) => createHash('sha256').update(s).digest('hex')
function identity(file) {
  const st = statSync(file, { bigint: true })
  return hash([file, st.dev, st.ino].join('/'))
}
export class WeQ {
  constructor(db, bridge, changed, incoming = () => {}, vault) {
    Object.assign(this, { db, bridge, changed, incoming, vault })
    this.revision = 0
    // Legacy integrations never silently grant the new component access.
    if (db.get('weq')?.token) this.disconnect()
  }
  available(mode = this.db.get('weq', {}).mode) {
    return mode === 'desktop' || this.bridge.status().ready
  }
  async checkVault(rev) {
    if (
      ['basic_text', 'unknown'].includes(this.vault?.getSelectedStorageBackend?.()) ||
      !(await this.vault?.isAsyncEncryptionAvailable())
    )
      throw Error('系统密钥存储不可用，请启用并解锁系统密钥存储后重试')
    if (rev !== this.revision) throw Error('连接已取消')
  }
  state() {
    const { mode } = this.db.get('weq', {})
    return {
      mode,
      connected: !!mode,
      unlocking: !!this.unlocking,
      groups: this.db.get('selected', []),
      missing: this.db.get('missing', []),
      last: this.db.get('lastQQ'),
      progress:
        mode === 'desktop'
          ? Object.fromEntries(
              Object.entries(this.db.get('weqProgress', {})).map(
                ([id, { latest, before, checked, failed, skipped }]) => [
                  id,
                  { latest, checked, failed, skipped, backfilling: !!before },
                ],
              ),
            )
          : undefined,
      error: this.error || this.reviewProblem,
    }
  }
  stop() {
    this.revision++
    this.unlocking = false
    this.needsReview = false
    this.reviewAfter = 0
    this.reviewProblem = ''
    this.reviewedGroups = new Map()
    forgetContext(this.db)
    clearTimeout(this.timer)
    this.timer = null
    clearInterval(this.interval)
    this.watcher?.close()
  }
  start() {
    this.stop()
    const { mode, file } = this.db.get('weq', {})
    if (!mode || !this.state().groups.length) return
    const run = () => {
      if (this.available(mode)) this.poll().catch(() => {})
    }
    if (mode === 'file') {
      try {
        this.watcher = watch(dirname(file), { persistent: false }, (_kind, name) => {
          if (!name || !['nt_msg.db', 'nt_msg.db-wal'].includes(name) || this.timer) return
          this.timer = setTimeout(() => {
            this.timer = null
            run()
          }, 600)
        })
        this.watcher.on('error', () => this.watcher?.close())
      } catch {}
    }
    this.interval = setInterval(run, mode === 'notices' ? 3500 : 45000)
    // Migrate old candidates after the first successful incremental read,
    // even if WeQ or the system vault was unavailable at startup.
    this.needsReview =
      mode === 'desktop' &&
      !this.db.get('qqReviewV1') &&
      this.db
        .all()
        .some(
          (t) =>
            ['inbox', 'expired'].includes(t.state) &&
            !t.sent &&
            !t.reviewed &&
            !t.organized &&
            t.source.startsWith('QQ · '),
        )
    run()
  }
  disconnect() {
    this.stop()
    this.error = ''
    this.allowed = null
    this.db.transaction(() => {
      this.db.set('weq', {})
      this.db.set('banners', [])
      this.db.set('selected', [])
      this.db.set('missing', [])
      this.db.set('lastQQ', null)
      this.db.set('weqProgress', {})
    })
  }
  async connect(file) {
    if (basename(file) !== 'nt_msg.db') throw Error('请选择 nt_msg.db 文件')
    const account = identity(file)
    const { groups } = await this.bridge.run({ op: 'groups', file })
    if (account !== identity(file)) throw Error('数据文件已更换')
    if (!groups?.length) throw Error('未发现有聊天记录的群')
    this.disconnect()
    this.db.set('weq', { mode: 'file', file, account })
    this.allowed = new Map(groups.map((g) => [g.id, g.name]))
    return groups
  }
  async pair(port, credential) {
    const rev = this.revision
    await this.checkVault(rev)
    const secret = credential.trim()
    const { account, groups, identity } = await localWeQ(
      port,
      secret,
      null,
      async (client, account) => ({
        account,
        groups: await client.groups(),
        identity: client.identity,
      }),
    )
    if (rev !== this.revision) throw Error('连接已取消')
    if (!groups.length) throw Error('WeQ 未返回群列表，请核对账号')
    const sealed = (await this.vault.encryptStringAsync(secret)).toString('base64')
    if (rev !== this.revision) throw Error('连接已取消')
    this.onIdentity?.(account, identity)
    this.disconnect()
    this.db.set('weq', { mode: 'desktop', port, account, sealed })
    this.allowed = new Map(groups.map((g) => [g.id, g.name]))
    return groups
  }
  async desktop(read, announce = true) {
    const rev = this.revision
    const { port, account, sealed } = this.db.get('weq', {})
    const pending = setTimeout(() => {
      if (rev !== this.revision) return
      this.unlocking = true
      this.changed()
    }, 1800)
    let secret
    try {
      await this.checkVault(rev)
      const decrypted = await this.vault
        .decryptStringAsync(Buffer.from(sealed, 'base64'))
        .catch(() => {
          throw Error('无法打开已保存的 WeQ 授权，请解锁系统密钥存储或重新连接')
        })
      secret = decrypted.result
    } finally {
      clearTimeout(pending)
      if (rev === this.revision && this.unlocking) {
        this.unlocking = false
        this.changed()
      }
    }
    if (rev !== this.revision) throw Error('连接已取消')
    return localWeQ(port, secret, account, (client, id) => {
      if (rev !== this.revision) throw Error('连接已取消')
      if (announce) this.onIdentity?.(id, client.identity)
      return read(client, id)
    })
  }
  async portrait(appData) {
    const revision = this.revision
    const identity = await this.desktop((client) => client.portrait(appData), false)
    return revision === this.revision ? identity : null
  }
  async directory() {
    const { mode, file, account } = this.db.get('weq', {})
    if (mode === 'desktop') {
      const rev = this.revision
      const groups = await this.desktop((client) => client.groups())
      if (rev !== this.revision) throw Error('连接已更改')
      this.allowed = new Map(groups.map((g) => [g.id, g.name]))
      return groups
    }
    if (!file || account !== identity(file)) throw Error('数据文件已更换，请重新选择')
    const { groups } = await this.bridge.run({ op: 'groups', file })
    this.allowed = new Map(groups.map((g) => [g.id, g.name]))
    return groups
  }
  select(rows, days = 0) {
    const mode = this.state().mode
    if (!['file', 'desktop'].includes(mode) || !this.allowed) throw Error('请先读取群列表')
    if (
      ![0, 7, 30].includes(days) ||
      rows.length > 100 ||
      new Set(rows.map((g) => g.id)).size !== rows.length
    )
      throw Error('请核对群和同步范围')
    if (!rows.every((r) => this.allowed.has(r.id))) throw Error('请重新选择群')
    const prev = this.state().groups
    const groups = rows.map(({ id, course }) => ({
      id,
      name: this.allowed.get(id).slice(0, 100),
      course: (course || '').slice(0, 80),
      since:
        prev.find((g) => g.id === id)?.since ||
        Math.ceil(Date.now() / 1000) - (mode === 'desktop' ? days * 86400 : 0),
    }))
    this.db.set('selected', groups)
    if (mode === 'desktop') {
      const progress = this.db.get('weqProgress', {})
      this.db.set(
        'weqProgress',
        Object.fromEntries(groups.filter((g) => progress[g.id]).map((g) => [g.id, progress[g.id]])),
      )
      this.db.set('lastQQ', null)
    }
    this.db.set(
      'missing',
      this.state().missing.filter((id) => groups.some((g) => g.id === id)),
    )
    this.start()
  }
  async notices(rows) {
    const names = new Set(),
      time = Math.floor(Date.now() / 1000)
    if (!rows.length || rows.length > 100) throw Error('请填写 1 至 100 个群名')
    const groups = rows.map((r) => {
      const name = String(r.name || '')
        .trim()
        .slice(0, 100)
      if (!name || names.has(name)) throw Error('群名不能为空或重复')
      names.add(name)
      return {
        id: hash(name).slice(0, 20),
        name,
        course: String(r.course || '')
          .trim()
          .slice(0, 80),
        since: time,
      }
    })
    const snapshot = await this.bridge.run({ op: 'notices', names: [...names] })
    this.disconnect()
    this.db.set('weq', { mode: 'notices', account: 'qq-mac' })
    this.db.set('selected', groups)
    this.db.set(
      'banners',
      this.match(snapshot.notices, groups).map((e) => e.msgId),
    )
    this.start()
  }
  match(notices, groups) {
    return notices.flatMap(({ name, text }) => {
      const group = groups.find((g) => g.name === name)
      if (!group || !text) return []
      return [
        {
          type: 'message',
          convId: group.id,
          text,
          sendTime: Math.floor(Date.now() / 1000),
          msgId: hash(name + '\n' + text),
        },
      ]
    })
  }
  async recheck(resume = false) {
    const rev = this.revision
    if (this.review && this.reviewRev === rev) return this.review
    const { mode, groups } = this.state()
    if (mode !== 'desktop' || !groups.length) throw Error('请先选择 WeQ 课程群')
    const active = () => rev === this.revision
    const requireCurrent = () => {
      if (!active()) throw Error('连接已取消')
    }
    // Only auto-retries reuse successful groups from this connection. Manual
    // refreshes and changes to the account or group selection start afresh.
    if (!resume) this.reviewedGroups = new Map()
    const completed = this.reviewedGroups
    this.reviewRev = rev
    this.review = (async () => {
      if (this.pollingRev === rev && this.polling) await this.polling
      requireCurrent()
      const since = Math.floor(Date.now() / 1000) - 30 * 86400
      let failed
      await this.desktop(async (client, account) => {
        for (const g of groups) {
          requireCurrent()
          if (completed.has(g.id)) continue
          const report = { checked: 0, added: 0, updated: 0 }
          const group = { ...g, since: Math.max(g.since, since) }
          const events = []
          const visited = new Set()
          let before = '',
            size = 0
          try {
            do {
              requireCurrent()
              if (visited.has(before) || visited.size >= 300)
                throw Error('群记录分页过多，请稍后重试')
              visited.add(before)
              const page = await client.messages(group, before)
              requireCurrent()
              for (const event of page.events) {
                size += event.text.length
                if (size > 12_000_000) throw Error('群记录过多，请缩短同步范围')
                events.push(event)
              }
              before = page.next
            } while (before)
            report.added += await ingestMessages(
              this.db,
              { events },
              account,
              [group],
              active,
              report,
            )
            requireCurrent()
            completed.set(g.id, report)
          } catch (e) {
            requireCurrent()
            failed = e
          }
        }
      })
      requireCurrent()
      if (failed) throw failed
      const report = { checked: 0, added: 0, updated: 0 }
      for (const stats of completed.values())
        for (const key of Object.keys(report)) report[key] += stats[key]
      this.db.set('qqReviewV1', { ...report, at: Date.now() })
      completed.clear()
      this.needsReview = false
      this.reviewProblem = ''
      this.error = ''
      return report
    })()
      .catch((e) => {
        if (active() && this.needsReview) {
          this.reviewAfter = Date.now() + 5 * 60_000
          this.reviewProblem = e.message
        } else if (active()) this.error = e.message
        throw e
      })
      .finally(() => {
        if (active()) {
          this.review = null
          this.changed()
        }
      })
    return this.review
  }
  async poll() {
    if (this.review && this.reviewRev === this.revision) {
      await this.review
      return 0
    }
    if (this.polling && this.pollingRev === this.revision) return this.polling
    const rev = this.revision
    this.pollingRev = rev
    this.polling = this.sync(rev)
      .catch((e) => {
        if (rev === this.revision) {
          this.error = e.message
          this.changed()
        }
        throw e
      })
      .finally(() => {
        if (this.pollingRev === rev) this.polling = null
      })
    return this.polling
  }
  async sync(rev) {
    const { mode, file, account } = this.db.get('weq', {}),
      { groups, last } = this.state()
    if (!mode || !groups.length) return 0
    const start = Date.now()
    let n = 0
    if (mode === 'desktop') {
      const progress = this.db.get('weqProgress', {})
      let partial = false,
        failure
      await this.desktop(async (client) => {
        for (const g of groups) {
          if (rev !== this.revision) return
          const state = progress[g.id] || { checked: 0, through: 0, latest: 0 }
          try {
            const group = { ...g, since: Math.max(g.since, (state.through || 0) - 90) }
            // Continue a busy group's previous backfill without advancing its watermark.
            const cutoff = state.cutoff || Math.floor(start / 1000)
            for (let i = 0; i < 20; i++) {
              if (rev !== this.revision) return
              const { events, next, skipped } = await client.messages(group, state.before)
              if (rev !== this.revision) return
              const count = await ingestMessages(
                this.db,
                { events },
                account,
                [group],
                () => rev === this.revision,
              )
              if (rev !== this.revision) return
              n += count
              state.latest = Math.max(state.latest, ...events.map((e) => e.sendTime))
              state.checked = Date.now()
              state.failed = false
              if (skipped) state.skipped = true
              state.before = next
              state.cutoff = next ? cutoff : 0
              if (!next) state.through = cutoff
              progress[g.id] = state
              this.db.set('weqProgress', progress)
              if (!next) break
            }
            if (state.before) partial = true
          } catch (error) {
            if (rev !== this.revision) return
            failure = error
            progress[g.id] = { ...state, failed: true }
            this.db.set('weqProgress', progress)
          }
        }
      })
      if (rev !== this.revision) return 0
      if (failure) {
        if (n) this.incoming(n)
        throw failure
      }
      if (partial) {
        this.error = ''
        this.changed()
        if (n) this.incoming(n)
        return n
      }
    } else if (mode === 'notices') {
      const data = await this.bridge.run({ op: 'notices', names: groups.map((g) => g.name) })
      if (rev !== this.revision) return 0
      const prev = new Set(this.db.get('banners', []))
      const all = this.match(data.notices, groups)
      const events = all
        .filter((e) => !prev.has(e.msgId))
        .map((e) => ({ ...e, msgId: e.msgId + ':' + Math.floor(start / 3600000) }))
      n = await ingestMessages(this.db, { events }, account, groups, () => rev === this.revision)
      if (rev === this.revision)
        this.db.set(
          'banners',
          all.map((e) => e.msgId),
        )
    } else {
      if (account !== identity(file)) throw Error('本地库已更换，请重新选群')
      for (let i = 0; i < groups.length; i += 8) {
        const batch = groups
          .slice(i, i + 8)
          .map((g) => ({ ...g, since: Math.max(g.since, Math.floor((last || 0) / 1000) - 90) }))
        const result = await this.bridge.run({ op: 'poll', file, groups: batch })
        if (rev !== this.revision || identity(file) !== account) return n
        n += await ingestMessages(this.db, result, account, batch, () => rev === this.revision)
      }
    }
    if (rev !== this.revision) return 0
    const recover = !!this.error
    this.db.set('lastQQ', Date.now())
    if (mode === 'desktop' && this.needsReview && Date.now() >= this.reviewAfter)
      void this.recheck(true).catch(() => {})
    this.error = ''
    if (n || recover || !last || mode !== 'notices') this.changed()
    if (n) this.incoming(n)
    return n
  }
}
