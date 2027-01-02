import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { binaryName } from './updates/lithium.mjs'

// A single ordered, back-pressured pipe. No app database, network config or secrets go to the worker.
export class Lithium {
  constructor(mode, file = join(process.cwd(), 'build', binaryName)) {
    if (!['agenda', 'course'].includes(mode)) throw Error('未知分析任务')
    this.mode = mode
    this.file = file
    this.queue = Promise.resolve()
  }
  run(request) {
    const line =
      JSON.stringify({ version: 1, now: Math.floor(Date.now() / 1000), ...request }) + '\n'
    if (Buffer.byteLength(line) > 16 * 1024 * 1024)
      return Promise.reject(Error('待分析数据过多，请分批处理'))
    const result = this.queue.then(() => this.call(line))
    this.queue = result.catch(() => {})
    return result
  }
  start() {
    this.path = typeof this.file === 'function' ? this.file() : (this.file.open?.() ?? this.file)
    const child = spawn(this.path, [this.mode], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
      env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {},
    })
    this.child = child
    const stop = () => {
      if (child === this.child) this.close(true)
    }
    child.once('error', stop)
    child.once('exit', stop)
    child.stdin.on('error', stop)
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (this.child !== child || !this.job) return
      const job = this.job
      this.job = null
      clearTimeout(job.timer)
      try {
        const out = JSON.parse(line)
        if (
          out?.version !== 1 ||
          (this.mode === 'agenda' &&
            (!Array.isArray(out.decisions) ||
              !Array.isArray(out.plan) ||
              !Array.isArray(out.progress))) ||
          (this.mode === 'course' && !Array.isArray(out.wishlist) && !Array.isArray(out.events))
        )
          throw Error()
        job.resolve(out)
      } catch {
        job.reject(Error('分析结果不可用'))
      }
      this.idle = setTimeout(() => this.close(), 12000)
      this.idle.unref()
      child.unref()
      child.stdout.unref?.()
      child.stdin.unref?.()
    })
  }
  call(line, retry = true) {
    clearTimeout(this.idle)
    if (this.child && this.file.current && this.file.current() !== this.path) this.close()
    if (!this.child) this.start()
    const file = this.path
    return new Promise((resolve, reject) => {
      this.job = { resolve, reject, timer: setTimeout(() => this.close(true), 12000) }
      this.child.ref()
      this.child.stdout.ref?.()
      this.child.stdin.ref?.()
      this.child.stdin.write(line)
    }).catch((error) => {
      if (retry && error.workerStopped && this.file.retire?.(file)) return this.call(line, false)
      throw error
    })
  }
  close(workerStopped = false) {
    clearTimeout(this.idle)
    const child = this.child
    this.child = null
    if (this.job) {
      clearTimeout(this.job.timer)
      this.job.reject(Object.assign(Error('本地分析暂不可用'), { workerStopped }))
      this.job = null
    }
    if (child) child.kill()
  }
}
