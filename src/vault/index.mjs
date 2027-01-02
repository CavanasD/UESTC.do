import { deriveKey, seal, unseal } from './crypto.mjs'
import { vaultSites } from './sites.mjs'
import { rateMaster } from './strength.mjs'

const recordName = 'passwordVault'
const lifetime = 10 * 60_000
export class VaultError extends Error {}
const reject = (message) => {
  throw new VaultError(message)
}
const valid = (value, n) =>
  typeof value === 'string' && value.length > 0 && value.length <= n && !/[\0\r\n]/.test(value)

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

  constructor(db, profile, onLock = () => {}) {
    this.db = db
    this.profile = profile
    this.onLock = onLock
  }
  lock() {
    this.#version++
    this.#expires = 0
    clearTimeout(this.#timer)
    this.#material?.key.fill(0)
    this.#material = null
    this.onLock()
  }
  close() {
    this.#closed = true
    this.lock()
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
      .map((site) => ({ site, auto: entries[site].auto }))
    return { created: !!record, unlocked, sites, retryAt: this.#retry }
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
        this.db.set(recordName, seal(this.profile, next, entries))
      }
      check()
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
    } else if (op === 'remove') {
      delete entries[site]
    } else if (op === 'auto' && entries[site] && typeof auto === 'boolean') {
      entries[site].auto = auto
    } else reject('操作无效')
    this.db.set(recordName, seal(this.profile, this.#material, entries))
    this.#renew()
  }
  async command(op, data = {}) {
    if (this.#closed) reject('用户已切换')
    if (op === 'lock') this.lock()
    if (op === 'status' || op === 'lock') return this.#status()
    if (this.#busy) reject('请稍候')
    this.#busy = true
    try {
      const record = this.db.get(recordName)
      if (['create', 'unlock', 'change'].includes(op)) await this.#unlock(op, data, record)
      else this.#edit(op, data, record)
      return this.#status()
    } catch (e) {
      if (e instanceof VaultError) throw e
      reject('密码库操作失败')
    } finally {
      this.#busy = false
    }
  }
  fill(site, deliver) {
    if (!this.#live() || !vaultSites.includes(site)) return false
    const entry = this.#read(this.db.get(recordName))[site]
    if (!entry?.auto) return false
    return deliver({ username: entry.username, password: entry.password })
  }
}
