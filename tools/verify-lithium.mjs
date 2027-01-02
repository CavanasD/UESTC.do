import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { renameSync, rmSync, writeFileSync } from 'node:fs'
import * as http from 'node:http'
import pin from '../lithium.lock.json' with { type: 'json' }
import { digest } from '../src/keys.mjs'
import { download, manifestLimit, newer, stable, unpack } from '../src/updates/artifacts.mjs'
import { lithiumManifest, release } from '../src/updates/lithium.mjs'

const args = process.argv.slice(2)
const update = args.length === 2 && args[0] === '--pin'
assert(update || !args.length, '请运行 npm run native:check 或 npm run native:pin -- <版本号>')
const version = update ? args[1] : pin.version
assert(stable(version), '请输入完整的 Lithium 版本号')
if (update) assert(newer(version, pin.version), '请选择更高版本，已发布版本的清单不可替换')

http.setGlobalProxyFromEnv?.()
const base = release(version)
const bytes = await download(base + 'lithium.json', manifestLimit)
const platforms = ['darwin', 'win32', 'linux'].flatMap((os) => [os + '-x64', os + '-arm64'])
const files = platforms.flatMap((platform) => {
  const data = lithiumManifest(bytes, {
    pinned: !update,
    platform,
    helpers: true,
  })
  assert.equal(data.version, version, 'Lithium 发行版本和清单不符')
  return [data.engine, data.unlock].filter(Boolean)
})
// Bound the concurrent downloads and decompression, including on low-memory runners.
for (let i = 0; i < files.length; i += 3) {
  await Promise.all(
    files.slice(i, i + 3).map(async (entry) => {
      unpack(entry, await download(base + entry.name, entry.packedSize))
      console.log('✓', entry.name)
    }),
  )
}
if (update) {
  const path = 'lithium.lock.json'
  const temp = path + '.' + randomUUID()
  try {
    const next = { ...pin, version, sha256: digest(bytes) }
    writeFileSync(temp, JSON.stringify(next, null, 2) + '\n', { flag: 'wx' })
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
}
console.log('Lithium', version, '·', files.length, '个文件已校验')
