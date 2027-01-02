import { deriveKey, seal, unseal } from './crypto.mjs'
import { schoolSites, vaultSites } from './sites.mjs'
import { rateMaster } from './strength.mjs'

const recordName = 'passwordVault'
const lifetime = 10 * 60_000
export class VaultError extends Error {}
const reject = (message) => {
  throw new VaultError(message)
}
const valid = (value, n) =>
  typeof value === 'string' && value.length > 0 && value.length <= n && !/[\0\r\n]/.test(value)
// One explicit choice governs both IDAS services. An older per-site fill
// permission never grants permission to submit a form automatically.
const schoolAccount = (entries) =>
  schoolSites.includes(entries.idas) && entries[entries.idas]?.auto === true ? entries.idas : ''
const promptSites = (entries) => {
  const sites = vaultSites.filter((site) => entries[site]?.auto === true)
  if (schoolAccount(entries)) sites.push('IDAS')
  return sites
}
function credentials(entries, site, automatic) {
  const shared = schoolSites.includes(site) && schoolAccount(entries)
  if (automatic && !shared) return null
  const entry = entries[shared || site]
  if (entry?.auto !== true) return null
  return { username: entry.username, password: entry.password }
}

// This object belongs to one workspace. Its public command interface only
// returns lock state and site names. Filling is an internal, single-site call.
export class Vault {
  #material
  #timer
  #version = 0
  #expires = 0
  #failures = 0
  #retry = 0
  #busy = false
  #closed = false
  #request
  #session
  #sessionSites = []
  #available = false

  constructor(db, profile, onLock = () => {}, device = null) {
    this.db = db
    this.profile = profile
    this.onLock = onLock
    this.device = device
  }
  lock() {
    this.#version++
    this.#request?.abort()
    this.#expires = 0
    clearTimeout(this.#timer)
    this.#material?.key.fill(0)
    this.#material = null
    this.onLock()
  }
  close() {
    this.#closed = true
    this.lock()
    this.#clearSession()
    this.device?.dispose()
  }
  #renew() {
    clearTimeout(this.#timer)
    this.#expires = Date.now() + lifetime
    this.#timer = setTimeout(() => this.lock(), lifetime)
    this.#timer.unref()
  }
  #live() {
    if (this.#material && this.#expires <= Date.now()) this.lock()
    return !!this.#material && !this.#closed
  }
  #read(record) {
    if (!this.#live()) reject('请先解锁密码库')
    try {
      return unseal(this.profile, this.#material, record)
    } catch {
      this.lock()
      reject('密码库校验失败')
    }
  }
  #status() {
    if (this.#closed) reject('用户已切换')
    const record = this.db.get(recordName)
    const unlocked = this.#live()
    const entries = unlocked ? this.#read(record) : {}
    const sites = vaultSites
      .filter((site) => Object.hasOwn(entries, site))
      .map((site) => ({ site, auto: entries[site].auto, idas: schoolAccount(entries) === site }))
    const { device } = this
    const enabled = device?.sessionOnly
      ? !!this.#session || entries.sessionUnlock === device.kind
      : !!device && record?.device?.kind === device.kind
    return {
      created: !!record,
      unlocked,
      sites,
      // Only surface whether the sign-in button can use the vault. The
      // selected site and account stay private until the vault is unlocked.
      idasReady: unlocked
        ? !!schoolAccount(entries)
        : enabled && this.#prompts(record).includes('IDAS'),
      retryAt: this.#retry,
      device: device && {
        label: device.label,
        sessionOnly: device.sessionOnly,
        available: this.#available,
        enabled,
        ready: enabled && this.#available && (!device.sessionOnly || !!this.#session),
      },
    }
  }
  #clearSession() {
    this.#session?.fill(0)
    this.#session = null
    this.#sessionSites = []
  }
  async #perform(op, record, bytes, context) {
    const controller = (this.#request = new AbortController())
    const signal = context
      ? AbortSignal.any([controller.signal, context.signal])
      : controller.signal
    try {
      const result = await this.device.perform(
        op,
        this.profile,
        record,
        bytes,
        signal,
        context?.owner,
      )
      if (
        signal.aborted ||
        !Buffer.isBuffer(result) ||
        (op === 'unlock' || op === 'fill'
          ? result.length !== 32
          : result.length <= 32 || result.length > 16_384)
      ) {
        if (Buffer.isBuffer(result)) result.fill(0)
        reject('验证已结束')
      }
      this.#available = true
      return result
    } catch (error) {
      if (signal.aborted) reject('密码库已锁定')
      if (error.message === 'cancelled') reject('已取消验证')
      if (error.message === 'inactive') reject('请回到密码库后重试')
      reject(this.device.label + ' 验证失败，请使用主密码')
    } finally {
      this.#request = null
    }
  }
  async #configure(enable, record) {
    const { device } = this
    if (!device) reject('设备暂不支持')
    if (!this.#live()) reject('请先解锁密码库')
    const version = this.#version
    const blob = enable ? await this.#perform('enable', record, this.#material.key) : null
    try {
      if (!this.#live() || this.#version !== version) reject('密码库已锁定')
      const entries = this.#read(record)
      // Windows stores only the preference inside the encrypted vault. The
      // protected key lives for the current workspace, even across auto-locks.
      delete entries.sessionUnlock
      if (enable && device.sessionOnly) entries.sessionUnlock = device.kind
      const next = seal(this.profile, this.#material, entries)
      if (enable && !device.sessionOnly)
        next.device = {
          kind: device.kind,
          blob: blob.toString('base64'),
          prompts: promptSites(entries),
        }
      this.db.set(recordName, next)
      this.#clearSession()
      if (enable && device.sessionOnly) {
        this.#session = Buffer.from(blob)
        this.#sessionSites = promptSites(entries)
      }
      this.#renew()
    } finally {
      blob?.fill(0)
    }
  }
  async #recover(record, context) {
    const { device } = this
    if (!device || this.#live()) reject('请使用主密码')
    const saved = record.device
    const payload = device.sessionOnly
      ? this.#session
      : saved?.kind === device.kind && typeof saved.blob === 'string' && saved.blob.length <= 21848
        ? Buffer.from(saved.blob, 'base64')
        : null
    if (!payload || payload.length <= 32 || payload.length > 16_384) reject('请先用主密码解锁')
    const key = await this.#perform(context ? 'fill' : 'unlock', record, payload, context)
    const material = { key, salt: record.salt }
    try {
      if (!context) unseal(this.profile, material, record)
      return material
    } catch {
      key.fill(0)
      reject('验证失败，请使用主密码')
    }
  }
  async #verify(master, record, version) {
    if (this.#retry > Date.now()) reject('请稍后再试')
    let material
    try {
      material = await deriveKey(master, record)
      unseal(this.profile, material, record)
      this.#failures = this.#retry = 0
      return material
    } catch {
      material?.key.fill(0)
      if (version === this.#version)
        this.#retry = Date.now() + Math.min(60, 2 ** this.#failures++) * 1000
      reject('主密码不正确或密码库已损坏')
    }
  }
  async #unlock(op, data, record) {
    const version = this.#version
    const check = () => {
      if (this.#closed || this.#version !== version) reject('密码库已锁定')
    }
    let next, old
    try {
      if (op === 'create' && record) reject('密码库已存在')
      if (op !== 'create' && !record) reject('请先创建密码库')
      if (op === 'change' && !this.#live()) reject('请先解锁密码库')
      if (op === 'unlock') {
        next = await this.#verify(data.master, record, version)
        check()
        if (
          this.device?.sessionOnly &&
          !this.#session &&
          unseal(this.profile, next, record).sessionUnlock === this.device.kind
        ) {
          const blob = await this.#perform('prepare', record, next.key).catch(() => null)
          if (version !== this.#version) blob?.fill(0)
          check()
          this.#session = blob
        }
      } else if (op === 'unlockDevice') {
        next = await this.#recover(record)
        this.#failures = this.#retry = 0
      } else {
        const rating = await rateMaster(data.master)
        check()
        if (rating.level < 2) reject(rating.message)
        if (op === 'change') {
          old = await this.#verify(data.previous, record, version)
          check()
          if (data.master.normalize('NFC') === data.previous.normalize('NFC'))
            reject('请使用新的主密码')
        }
        next = await deriveKey(data.master)
        check()
        const entries = old ? unseal(this.profile, old, record) : {}
        delete entries.sessionUnlock
        this.db.set(recordName, seal(this.profile, next, entries))
        this.#clearSession()
      }
      check()
      if (this.#session || (record?.device && op !== 'change' && !record.device.prompts)) {
        const prompts = promptSites(unseal(this.profile, next, record))
        if (this.#session) this.#sessionSites = prompts
        else this.db.set(recordName, { ...record, device: { ...record.device, prompts } })
      }
      this.#material?.key.fill(0)
      this.#material = next
      next = null
      this.#renew()
    } finally {
      next?.key.fill(0)
      old?.key.fill(0)
    }
  }
  #edit(op, data, record) {
    const { site, auto } = data
    if (!vaultSites.includes(site)) reject('平台无效')
    const entries = this.#read(record)
    if (op === 'save') {
      const username = typeof data.username === 'string' ? data.username.trim() : ''
      if (!valid(username, 256) || !valid(data.password, 2048)) reject('请检查账号和密码')
      entries[site] = { username, password: data.password, auto: auto === true }
    } else if (
      op === 'idas' &&
      schoolSites.includes(site) &&
      entries[site] &&
      typeof data.enabled === 'boolean'
    ) {
      if (data.enabled) {
        entries.idas = site
        entries[site].auto = true
      } else if (entries.idas === site) delete entries.idas
    } else if (op === 'remove') {
      delete entries[site]
    } else if (op === 'auto' && entries[site] && typeof auto === 'boolean') {
      entries[site].auto = auto
    } else reject('操作无效')
    if (!schoolAccount(entries) || (op === 'save' && entries.idas === site)) delete entries.idas
    const next = seal(this.profile, this.#material, entries)
    if (record.device) next.device = { ...record.device, prompts: promptSites(entries) }
    this.db.set(recordName, next)
    if (this.#session) this.#sessionSites = promptSites(entries)
    this.#renew()
  }
  async command(op, data = {}) {
    if (this.#closed) reject('用户已切换')
    if (op === 'lock') this.lock()
    if (op === 'status' || op === 'lock') return this.#status()
    if (op === 'deviceStatus') {
      if (this.device) this.#available = await this.device.available().catch(() => false)
      return this.#status()
    }
    if (this.#busy) reject('请稍候')
    this.#busy = true
    try {
      const record = this.db.get(recordName)
      if (['create', 'unlock', 'unlockDevice', 'change'].includes(op))
        await this.#unlock(op, data, record)
      else if (op === 'enableDevice' || op === 'disableDevice')
        await this.#configure(op === 'enableDevice', record)
      else this.#edit(op, data, record)
      return this.#status()
    } catch (e) {
      if (e instanceof VaultError) throw e
      reject('密码库操作失败')
    } finally {
      this.#busy = false
    }
  }
  fill(site, deliver, automatic = false) {
    if (!this.#live() || !vaultSites.includes(site)) return false
    const data = credentials(this.#read(this.db.get(recordName)), site, automatic)
    return data ? deliver(data) : false
  }
  #prompts(record) {
    const hints = this.device?.sessionOnly ? this.#sessionSites : record?.device?.prompts
    return Array.isArray(hints) ? hints : []
  }
  canSignIn() {
    if (this.#closed || this.#busy) return false
    const record = this.db.get(recordName)
    if (this.#live()) return !!schoolAccount(this.#read(record))
    return !!this.device && this.#prompts(record).includes('IDAS')
  }
  // A prompt hint only selects whether to show device verification. Always
  // recheck the authenticated preferences before releasing any fields.
  async requestFill(site, context) {
    if (
      this.#closed ||
      this.#busy ||
      !vaultSites.includes(site) ||
      !context?.owner ||
      !context.signal ||
      context.signal.aborted
    )
      return null
    const automatic = context.automatic === true
    if (automatic && !schoolSites.includes(site)) return null
    if (this.#live()) return this.fill(site, (entry) => entry, automatic) || null
    const record = this.db.get(recordName)
    if (!record || !this.device) return null
    const prompts = this.#prompts(record)
    const shared = schoolSites.includes(site) && prompts.includes('IDAS')
    if (!shared && (automatic || !prompts.includes(site))) return null
    const version = this.#version
    this.#busy = true
    let material
    try {
      material = await this.#recover(record, context)
      if (context.ready && !(await context.ready())) return null
      if (version !== this.#version || this.#closed || context.signal.aborted) return null
      return credentials(unseal(this.profile, material, record), site, automatic)
    } catch {
      return null
    } finally {
      material?.key.fill(0)
      this.#busy = false
    }
  }
}
