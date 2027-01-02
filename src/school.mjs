import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { webKitLogin } from './vault/device.mjs'

export class School {
  constructor(path, temporary = false, profile = 'local') {
    this.path = path
    this.profile = profile
    this.temporary = temporary
    this.next = 0
    this.pending = new Map()
  }
  #fill
  #cancelFill() {
    this.#fill?.controller.abort()
    this.#fill = null
  }
  async #fillLogin(child, request) {
    this.#cancelFill()
    const controller = new AbortController()
    this.#fill = { request, controller }
    let data
    try {
      data = await this.vault?.requestFill('成电教务', {
        owner: webKitLogin,
        signal: controller.signal,
      })
    } catch {}
    if (controller.signal.aborted || child !== this.child || !child.stdin.writable) return
    this.#fill = null
    await this.send('fillLogin', { request, data }).catch(() => {})
  }
  open() {
    if (this.child) return
    const args = this.temporary
      ? ['--temporary']
      : this.profile === 'local'
        ? []
        : ['--profile', this.profile]
    const child = spawn(this.path, args, {
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    this.child = child
    const closed = () => {
      if (this.child !== child) return
      this.#cancelFill()
      this.child = null
      for (const p of this.pending.values()) p.reject(Error('教务窗口已退出，请重新打开'))
      this.pending.clear()
    }
    child.once('error', closed)
    child.once('exit', closed)
    child.stdin.on('error', closed)
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (child !== this.child) return
      let msg
      try {
        msg = JSON.parse(line)
      } catch {
        return
      }
      if (msg.event === 'fillLogin') {
        if (Number.isSafeInteger(msg.request)) void this.#fillLogin(child, msg.request)
        return
      }
      if (msg.event === 'cancelFill') {
        if (this.#fill?.request === msg.request) this.#cancelFill()
        return
      }
      if (msg.event) {
        if (msg.event === 'authorized') this.onAuthorized?.()
        this.onEvent?.(msg.event)
        return
      }
      this.pending.get(msg.id)?.resolve(msg.value)
      this.pending.delete(msg.id)
    })
  }
  async send(op, params = {}) {
    this.open()
    const id = ++this.next
    let timer
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(Error('学校页面响应超时，请稍后重试')), 23000)
        this.pending.set(id, { resolve, reject })
        this.child.stdin.write(JSON.stringify({ id, op, ...params }) + '\n')
      })
    } finally {
      clearTimeout(timer)
      this.pending.delete(id)
    }
  }
  close() {
    this.#cancelFill()
    this.child?.stdin.end()
  }
}
