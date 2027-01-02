import { execFileSync } from 'node:child_process'
import { sign } from 'node:crypto'
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'
import { digest } from '../src/keys.mjs'
import { newer, stable } from '../src/updates/artifacts.mjs'
import {
  desktopRepo,
  uiName,
  uiFile,
  uiManifest,
  uiProduct,
  uiManifestName,
  unpackUI,
} from '../src/updates/desktop.mjs'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { publish: { type: 'boolean' } },
})
const [version] = positionals
const host = JSON.parse(readFileSync('package.json')).version
if (positionals.length !== 1 || !stable(host) || !newer(version, host))
  throw Error('请在正式版分支指定更高的界面版本号')
const dir = join('.private', 'updates', host, version)
mkdirSync(dir, { recursive: true, mode: 0o700 })
const files = readdirSync('build').filter(uiFile).sort()
const source = Buffer.from(
  JSON.stringify(
    Object.fromEntries(
      files.map((name) => [name, readFileSync(join('build', name)).toString('base64')]),
    ),
  ),
)
const packed = gzipSync(source, { level: 9 })
const name = uiName(version)
const payload = Buffer.from(
  JSON.stringify({
    product: uiProduct,
    schema: 1,
    api: 1,
    host,
    version,
    bundle: {
      name,
      size: source.length,
      sha256: digest(source),
      packedSize: packed.length,
      packedSha256: digest(packed),
    },
  }),
)
const key = readFileSync(process.env.UESTC_UI_KEY_FILE || '.private/keys/desktop-updates.pem')
const envelope = Buffer.from(
  JSON.stringify({
    payload: payload.toString('base64'),
    signature: sign(null, payload, key).toString('base64'),
  }) + '\n',
)
const manifest = uiManifest(envelope, host)
const checked = unpackUI(manifest.bundle, packed)
for (const [file, bytes] of checked)
  if (!bytes.equals(readFileSync(join('build', file)))) throw Error('界面文件已变更')
const archive = join(dir, name)
const index = join(dir, uiManifestName)
writeFileSync(archive, packed)
writeFileSync(index, envelope)
console.log('界面', version, '适用版本', host, dir)
if (values.publish) {
  const gh = (...args) =>
    execFileSync('gh', ['release', ...args, '--repo', desktopRepo], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    })
  const tag = 'v' + host
  const release = JSON.parse(gh('view', tag, '--json', 'isDraft,isPrerelease,tagName,assets'))
  if (release.isDraft || release.isPrerelease || release.tagName !== tag)
    throw Error('请先发布对应的桌面正式版')
  const previous = release.assets.find((a) => a.name === uiManifestName)
  if (previous) {
    const last = uiManifest(gh('download', tag, '-p', uiManifestName, '-O', '-'), host)
    if (!newer(version, last.version)) throw Error('已发布相同或更高的界面版本')
  }
  const known = release.assets.find((a) => a.name === name)
  if (!known) gh('upload', tag, archive)
  else if (known.digest !== 'sha256:' + manifest.bundle.packedSha256)
    throw Error('远端已有同名更新包')
  // The manifest goes last. Interrupted uploads never advertise a missing asset.
  gh('upload', tag, index, '--clobber')
  console.log('已发布', tag, name)
}
