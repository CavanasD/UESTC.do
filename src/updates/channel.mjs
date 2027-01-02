import {
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { digest } from '../keys.mjs'
import { download, manifestLimit, newer, stable } from './artifacts.mjs'

function read(file, max) {
  const entry = lstatSync(file)
  if (!entry.isFile() || entry.size > max) throw Error('更新文件异常')
  return readFileSync(file)
}

// Keep the immutable signed pair separate from the tiny, atomically replaced journal.
// "high" advances even when a trial is rejected, so a broken patch won't loop.
export class Channel {
  constructor(dir, base, parse) {
    Object.assign(this, { dir, base, parse })
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    this.file = join(dir, 'state.json')
    this.state = { high: base }
    try {
      const state = JSON.parse(read(this.file, 1024))
      for (const k of ['high', 'good', 'pending', 'trying']) {
        if (newer(state[k], base)) this.state[k] = state[k]
      }
      for (const k of ['good', 'pending', 'trying'])
        if (newer(this.state[k], this.state.high)) this.state.high = this.state[k]
    } catch {}
    if (this.state.trying) this.reject(this.state.trying)
    this.clean()
  }
  write(patch) {
    const next = { ...this.state, ...patch }
    const tmp = this.file + '-' + randomUUID()
    try {
      writeFileSync(tmp, JSON.stringify(next), { flag: 'wx', mode: 0o600, flush: true })
      renameSync(tmp, this.file)
      this.state = next
    } finally {
      rmSync(tmp, { force: true })
    }
  }
  clean() {
    const { good, pending, trying } = this.state
    for (const name of readdirSync(this.dir)) {
      if (stable(name) && ![good, pending, trying].includes(name))
        try {
          rmSync(join(this.dir, name), { recursive: true, force: true })
        } catch {}
    }
  }
  read(version) {
    if (!newer(version, this.base)) throw Error('更新版本无效')
    const dir = join(this.dir, version)
    const manifest = this.parse(read(join(dir, 'manifest'), manifestLimit))
    if (manifest.version !== version) throw Error('更新版本已变化')
    return { ...manifest, packed: read(join(dir, 'payload'), manifest.bundle.packedSize) }
  }
  async stage(url, location, request, optional = false) {
    const raw = await download(url, manifestLimit, request).catch((err) => {
      if (!optional || err.status !== 404) throw err
    })
    if (!raw) return false
    const { version, bundle } = this.parse(raw)
    if (!newer(version, this.state.high) || this.state.trying) return false
    const packed = await download(location(version) + bundle.name, bundle.packedSize, request)
    if (packed.length !== bundle.packedSize || digest(packed) !== bundle.packedSha256)
      throw Error('更新下载不完整')
    if (this.state.trying) return false
    const dir = join(this.dir, version)
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { mode: 0o700 })
    writeFileSync(join(dir, 'manifest'), raw, { flag: 'wx', mode: 0o600, flush: true })
    writeFileSync(join(dir, 'payload'), packed, { flag: 'wx', mode: 0o600, flush: true })
    return version
  }
  queue(version) {
    this.write({ pending: version, high: version })
    this.clean()
  }
  trial() {
    const { pending, good } = this.state
    const version = pending || good
    if (version) this.write({ trying: version, pending: undefined })
    return version
  }
  accept(version) {
    this.write({
      good: version,
      trying: undefined,
      high: newer(version, this.state.high) ? version : this.state.high,
    })
    this.clean()
  }
  reject(version) {
    const { good, high, pending } = this.state
    this.write({
      good: good === version ? undefined : good,
      pending: pending === version ? undefined : pending,
      high: newer(version, high) ? version : high,
      trying: undefined,
    })
  }
}
