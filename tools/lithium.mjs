import * as http from 'node:http'
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
  chmodSync,
  statSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { target } from './targets.mjs'
import { binaryName, bundledVersion, lithiumManifest, release } from '../src/updates/lithium.mjs'
import { download, manifestLimit, unpack } from '../src/updates/artifacts.mjs'
import { unlockBinary } from '../src/vault/device.mjs'

target()
http.setGlobalProxyFromEnv?.()
const dir = join('.private', 'lithium', bundledVersion)
mkdirSync(dir, { recursive: true, mode: 0o700 })
mkdirSync('build', { recursive: true })
const url = release(bundledVersion)
function atomic(path, bytes, mode) {
  const temp = path + '.' + randomUUID()
  try {
    writeFileSync(temp, bytes, { flag: 'wx', mode })
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
}
async function get(name, limit, check) {
  const path = join(dir, name)
  try {
    if (statSync(path).size <= limit) return check(readFileSync(path))
  } catch {}
  let bytes
  try {
    bytes = await download(url + name, limit)
  } catch (err) {
    if (err.status && err.status < 500) throw err
    bytes = await download(url + name, limit)
  }
  const data = check(bytes)
  atomic(path, bytes, 0o600)
  return data
}
const { engine, unlock } = await get('lithium.json', manifestLimit, (bytes) =>
  lithiumManifest(bytes, { pinned: true }),
)
const files = [[binaryName, engine]]
if (unlockBinary) files.push([unlockBinary, unlock])
await Promise.all(
  files.map(async ([name, info]) => {
    const content = await get(info.name, info.packedSize, (bytes) => unpack(info, bytes))
    const path = join('build', name)
    atomic(path, content, 0o755)
    if (process.platform !== 'win32') chmodSync(path, 0o755)
  }),
)
const version = execFileSync(join('build', binaryName), ['--version'], {
  encoding: 'utf8',
  timeout: 6000,
  windowsHide: true,
}).trim()
if (version !== 'lithium ' + bundledVersion + ' api=1') throw Error('Lithium 版本检查失败')
console.log(version)
