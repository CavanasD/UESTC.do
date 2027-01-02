import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { webKitLogin } from './vault/device.mjs'
import { SchoolAccess } from './school-access.mjs'
import { campusMooc } from './learning/campus-links.mjs'

const eams = '成电教务'

export class School {
  constructor(path, temporary = false, profile = 'local') {
    this.path = path
    this.profile = profile
    this.temporary = temporary
    this.next = 0
    this.pending = new Map()
    this.identity = new SchoolAccess()
    this.identity.webKit = this
    this.generation = 0
  }
  #fill
  #cancelFill() {
    this.#fill?.controller.abort()
    this.#fill = null
  }
  async #fillLogin(child, { request, site, action }) {
    if (![eams, campusMooc].includes(site)) return
    this.#cancelFill()
    const controller = new AbortController()
    this.#fill = { request, controller }
    let data
    try {
      if (action === 'offer') {
        data = this.identity.owns(site) && !!this.vault?.canSignIn()
      } else if (action === 'manual' || (action === 'automatic' && this.identity.owns(site))) {
        data = await this.vault?.requestFill(site, {
          owner: webKitLogin,
          automatic: action === 'automatic',
          signal: controller.signal,
        })
      }
    } catch {}
    if (controller.signal.aborted || child !== this.child || !child.stdin.writable) return
    this.#fill = null
    await this.send('fillLogin', { request, data }).catch(() => {})
  }
  #begin(site) {
    this.identity.begin(site, site, () => {
      void this.send('focus', { site }).catch(() => {})
    })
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
      const site = this.identity.owner
      if (site) this.identity.finish(site)
      if (site === eams) this.onEvent?.('unavailable')
      this.onCampus?.({ event: 'closed' })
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
        if (Number.isSafeInteger(msg.request)) void this.#fillLogin(child, msg)
        return
      }
      if (msg.event === 'cancelFill') {
        if (this.#fill?.request === msg.request) this.#cancelFill()
        return
      }
      if (msg.event) {
        const campus = msg.site === campusMooc
        const site = campus ? campusMooc : eams
        if (msg.event === 'authentication') this.#begin(site)
        if (['authorized', 'closed', 'unavailable', 'verification', 'viewing'].includes(msg.event))
          this.identity.finish(site, msg.event === 'authorized')
        if (campus) return this.onCampus?.(msg)
        if (msg.event === 'authorized') this.onAuthorized?.()
        this.onEvent?.(msg.event)
        return
      }
      this.pending.get(msg.id)?.resolve(msg.value)
      this.pending.delete(msg.id)
    })
  }
  async send(op, params = {}) {
    if (!this.child && ['stop', 'campusStop', 'close', 'campusClose'].includes(op)) return
    if (op === 'login' || op === 'campusOpen') {
      if (this.identity.focus()) return
      const site = op === 'login' ? eams : campusMooc
      this.#begin(site)
      try {
        return await this.#command(op, params)
      } catch (error) {
        this.identity.finish(site)
        throw error
      }
    }
    if (op === 'stop' || op === 'clear') this.generation++
    if (op === 'home') {
      const generation = this.generation
      return this.identity.navigate(
        () => generation === this.generation && this.#command(op, params),
      )
    }
    return this.#command(op, params)
  }
  async #command(op, params) {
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
    this.generation++
    this.#cancelFill()
    this.identity.dispose()
    this.onCampus = null
    this.child?.stdin.end()
  }
}
