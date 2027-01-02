import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { courseNameKey } from './course-name.mjs'
import { courseEndDates } from './learning/course-end.mjs'
import { isAssignment, importanceOf } from './attention.mjs'

export const binaryName = 'agenda-worker' + (process.platform === 'win32' ? '.exe' : '')

// A single ordered, back-pressured pipe. No app database, network config or secrets go to the worker.
export class Engine {
  constructor(file = join(process.cwd(), 'build', binaryName)) {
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
    const child = spawn(this.file, [], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
      env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {},
    })
    this.child = child
    const stop = () => {
      if (child === this.child) this.close()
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
          !Array.isArray(out.decisions) ||
          !Array.isArray(out.plan) ||
          !Array.isArray(out.progress)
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
  call(line) {
    clearTimeout(this.idle)
    if (!this.child) this.start()
    return new Promise((resolve, reject) => {
      this.job = { resolve, reject, timer: setTimeout(() => this.close(), 12000) }
      this.child.ref()
      this.child.stdout.ref?.()
      this.child.stdin.ref?.()
      this.child.stdin.write(line)
    })
  }
  close() {
    clearTimeout(this.idle)
    const child = this.child
    this.child = null
    if (this.job) {
      clearTimeout(this.job.timer)
      this.job.reject(Error('本地分析暂不可用'))
      this.job = null
    }
    if (child) child.kill()
  }
}
export const defaultEngine = new Engine()

export function facts(tasks, endsById) {
  return tasks.map((t) => {
    const importance = importanceOf(t)
    return {
      id: t.id,
      course: courseNameKey(t.course),
      courseEnds: endsById?.get(t.id),
      title: t.title,
      kind: t.kind,
      state: t.state,
      due: t.due || '',
      end: t.examEnd || t.ends || '',
      scope: t.scope,
      sent: t.sent,
      place: t.place || '',
      signature: t.signature,
      parentId: t.parentId,
      estimatedByModel: !!t.organized,
      minutes: t.learning?.limitMinutes
        ? Math.max(t.minutes || 0, t.learning.limitMinutes)
        : t.minutes,
      uninterrupted: !!(t.learning?.limitMinutes || t.learning?.singleAttempt),
      assignment: isAssignment(t),
      importance,
      important: importance > 0,
      deadlineOnly: t.deadlineOnly,
    }
  })
}

export async function planFor(store, tasks) {
  const routine = store.get('preferences', {}).routine
  const revision =
    JSON.stringify(routine || {}) + ':' + store.revision + ':' + Math.floor(Date.now() / 60000)
  if (store.schedule?.revision !== revision) {
    const job = store.engine
      .run({ tasks: facts(tasks, courseEndDates(store, tasks)), plan: true, routine })
      .then((r) => Object.fromEntries(r.plan.map((p) => [p.id, p])))
    store.schedule = { job, revision }
    job.catch(() => {
      if (store.schedule?.job === job) store.schedule = null
    })
  }
  return store.schedule.job
}
