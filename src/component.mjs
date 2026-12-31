import { createPublicKey, verify, randomUUID } from 'node:crypto'
import {
  readFileSync as read,
  writeFileSync as write,
  existsSync as exists,
  renameSync,
  mkdirSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import pub from './publisher.json' with { type: 'json' }
const system = process.platform + '-' + process.arch
const key = createPublicKey({ key: pub, format: 'jwk' })
export const componentFile = system + '.json'
export function check(bytes, now = Date.now() / 1000) {
  if (bytes.length > 9_000_000) throw Error('组件超过大小限制')
  const { payload, signature } = JSON.parse(bytes)
  const data = Buffer.from(payload, 'base64')
  if (!verify(null, data, key, Buffer.from(signature, 'base64'))) throw Error('组件签名无效')
  const p = JSON.parse(data)
  if (
    p.api !== 2 ||
    p.target !== system ||
    !Number.isSafeInteger(p.issued) ||
    p.issued > now + 120 ||
    p.expires !== p.issued + 2592000
  )
    throw Error('组件版本、平台或有效期不符')
  return p
}
function call(path, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      path,
      [],
      { timeout: 45000, maxBuffer: 18e6, env: { PATH: '/usr/bin:/bin' } },
      (err, output) => {
        if (err) return reject(Error('组件未能运行，请检查系统权限或更新组件'))
        try {
          const result = JSON.parse(output)
          if (result.error) throw Error(result.error)
          resolve(result)
        } catch (e) {
          reject(e)
        }
      },
    )
    child.stdin.on('error', () => {})
    child.stdin.end(JSON.stringify(input))
  })
}
export async function readLimited(response, max) {
  if (!response.ok) throw Error('远端服务返回 ' + response.status)
  let n = 0
  const list = []
  for await (const part of response.body) {
    n += part.length
    if (n > max) throw Error('响应超过大小限制')
    list.push(part)
  }
  return Buffer.concat(list)
}
export class Component {
  constructor(dir, seeds = []) {
    this.dir = dir
    this.seeds = seeds
    this.current = join(dir, 'active.json')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
  }
  status() {
    const { issued, expires } = this.meta || {}
    return {
      issued,
      expires,
      ready: !!expires && expires > Date.now() / 1000,
      checked: this.checked,
      error: this.error,
      checking: !!this.checking,
    }
  }
  async refresh(url = '') {
    if (this.checking) return this.checking
    this.checking = this.update(url).finally(() => {
      this.checking = null
    })
    return this.checking
  }
  async update(url) {
    this.error = ''
    this.checked = Date.now()
    for (const path of [this.current, ...this.seeds, join(this.dir, componentFile)]) {
      if (!exists(path)) continue
      try {
        await this.install(read(path), path === this.current)
      } catch (e) {
        this.error = e.message
      }
    }
    if (url)
      try {
        const endpoint = new URL(url)
        if (
          endpoint.protocol !== 'https:' ||
          endpoint.username ||
          endpoint.password ||
          endpoint.search ||
          endpoint.hash
        )
          throw Error('请使用 HTTPS 更新目录地址')
        const path = new URL(componentFile, url.replace(/\/?$/, '/'))
        const bytes = await readLimited(
          await fetch(path, { redirect: 'error', signal: AbortSignal.timeout(15000) }),
          9e6,
        )
        if (check(bytes).issued < (this.meta?.issued || 0)) throw Error('已拒绝旧版本')
        await this.install(bytes)
      } catch (e) {
        this.error = '更新检查失败 · ' + e.message
      }
  }
  async install(bytes, active = false) {
    const item = check(bytes)
    if (item.issued <= (this.meta?.issued || 0)) return
    if (item.expires <= Date.now() / 1000) {
      if (active || !this.meta) this.meta = item
      return
    }
    const file = join(this.dir, 'bridge-' + item.issued)
    const tmp = file + '-' + randomUUID()
    try {
      write(tmp, Buffer.from(item.binary, 'base64'), { flag: 'wx', mode: 0o700 })
      const info = await call(tmp, { op: 'info' })
      if (info.api !== 2 || info.issued !== item.issued || info.expires !== item.expires)
        throw Error('组件自检失败')
      renameSync(tmp, file)
      if (!active) {
        write(tmp, bytes, { mode: 0o600, flag: 'wx' })
        renameSync(tmp, this.current)
      }
      const old = this.file
      this.meta = item
      this.file = file
      this.error = ''
      if (old && old !== file) rmSync(old, { force: true })
    } finally {
      rmSync(tmp, { force: true })
    }
  }
  async run(input) {
    if (!this.status().ready) throw Error(this.meta ? 'WeQ 组件已过期，请更新' : '未安装 WeQ 组件')
    if (!read(this.file).equals(Buffer.from(this.meta.binary, 'base64')))
      throw Error('组件完整性检查失败')
    const result = await call(this.file, input)
    if (!this.status().ready) throw Error('WeQ 组件已过期')
    return result
  }
}
