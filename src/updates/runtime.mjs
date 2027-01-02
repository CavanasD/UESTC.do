import { join } from 'node:path'
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync, lstatSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { digest } from '../keys.mjs'
import { Lithium } from '../lithium.mjs'
import { Channel } from './channel.mjs'
import { stable, unpack } from './artifacts.mjs'
import { binaryName, bundledVersion, repo, release, lithiumManifest, target } from './lithium.mjs'
import { desktopRelease, uiManifest, uiManifestName, unpackUI } from './desktop.mjs'

const run = promisify(execFile)
async function verifyWorker(file, version) {
  const { stdout } = await run(file, ['--version'], {
    env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {},
    timeout: 5000,
    maxBuffer: 256,
    windowsHide: true,
  })
  if (stdout.trim() !== 'lithium ' + version + ' api=1') throw Error('引擎版本异常')
  for (const mode of ['agenda', 'course']) {
    const worker = new Lithium(mode, file)
    try {
      const result = await worker.run(
        mode === 'agenda' ? { tasks: [], plan: true } : { op: 'evaluate', courses: [] },
      )
      if (mode === 'course' && !Array.isArray(result.courses)) throw Error('选课能力不可用')
    } finally {
      worker.close()
    }
  }
}

export class Updates {
  constructor({ root, host, packaged, demo, request, changed }) {
    this.enabled = packaged && !demo && stable(host)
    if (!this.enabled) return
    Object.assign(this, { host, request, changed })
    try {
      this.ui = new Channel(join(root, 'ui-' + host), host, (raw) => uiManifest(raw, host))
      this.native = new Channel(join(root, 'engine-' + target), bundledVersion, (raw) => {
        const { version, engine } = lithiumManifest(raw)
        return { version, bundle: engine }
      })
      // Old Windows workers can keep their executables open until app exit.
      for (const name of readdirSync(this.native.dir)) {
        if (/^run-[a-zA-Z0-9]{6}$/.test(name)) {
          try {
            rmSync(join(this.native.dir, name), { recursive: true, force: true })
          } catch {}
        }
      }
    } catch {
      this.enabled = false
    }
  }
  status() {
    if (!this.enabled) return null
    return {
      engine: this.engine?.version ?? bundledVersion,
      ui: this.screen?.version ?? this.host,
      pending: this.ui.state.pending,
      checking: !!this.job,
      problem: this.problem,
    }
  }
  async restore() {
    const version = this.native?.state.good
    if (version) await this.activate(version).catch(() => {})
  }
  async activate(version) {
    const channel = this.native
    try {
      const { bundle, packed } = channel.read(version)
      const body = unpack(bundle, packed)
      const dir = mkdtempSync(join(channel.dir, 'run-'))
      const file = join(dir, binaryName)
      writeFileSync(file, body, { flag: 'wx', mode: 0o500 })
      await verifyWorker(file, version)
      if (this.closed) return
      channel.accept(version)
      this.engine = { version, file, bundle }
    } catch {
      channel.reject(version)
      throw Error('引擎自检失败')
    }
  }
  worker(fallback) {
    if (!this.enabled) return fallback
    return {
      current: () => this.engine?.file ?? fallback,
      open: () => this.engineFile() ?? fallback,
      retire: (file) => {
        if (file === fallback) return false
        this.retire(file)
        return true
      },
    }
  }
  // Recheck the unpacked file before spawning a worker. A verified previous
  // download is not proof that a writable cache still has the same bytes.
  engineFile() {
    if (!this.engine) return
    const { file, bundle } = this.engine
    try {
      const stat = lstatSync(file)
      if (
        stat.isFile() &&
        stat.size === bundle.size &&
        digest(readFileSync(file)) === bundle.sha256
      )
        return file
    } catch {}
    this.retire(file)
  }
  retire(file) {
    if (!file || file !== this.engine?.file) return
    const { version } = this.engine
    this.engine = null
    try {
      this.native.reject(version)
    } catch {}
    this.problem = '引擎已恢复内置版本'
    this.changed()
  }
  async checkEngine() {
    const version = await this.native.stage(
      repo + '/latest/download/lithium.json',
      release,
      this.request,
    )
    if (version && !this.closed) await this.activate(version)
  }
  async checkUI() {
    const url = desktopRelease(this.host)
    const version = await this.ui.stage(url + uiManifestName, () => url, this.request, true)
    if (!version || this.closed) return
    const { bundle, packed } = this.ui.read(version)
    unpackUI(bundle, packed)
    this.ui.queue(version)
  }
  check() {
    if (!this.enabled || this.closed) return Promise.resolve(null)
    if (this.job) return this.job
    this.job = Promise.allSettled([this.checkUI(), this.checkEngine()]).then((result) => {
      const failures = result.flatMap((r, i) =>
        r.status === 'rejected' ? [i ? 'Lithium' : '界面'] : [],
      )
      this.problem = failures.length ? failures.join('、') + '更新检查失败' : ''
      this.job = null
      if (!this.closed) this.changed()
      return this.status()
    })
    this.changed()
    return this.job
  }
  start() {
    if (!this.enabled) return
    this.first = setTimeout(() => void this.check(), 30000)
    this.timer = setInterval(() => void this.check(), 6 * 3600000)
    this.first.unref()
    this.timer.unref()
  }
  close() {
    this.closed = true
    clearTimeout(this.screen?.timer)
    clearTimeout(this.first)
    clearInterval(this.timer)
  }
}
