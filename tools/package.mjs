import { unlockBinary } from '../src/vault/device.mjs'
import { binaryName } from '../src/updates/lithium.mjs'
import { target } from './targets.mjs'
import { packager } from '@electron/packager'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
import { execFileSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { homedir } from 'node:os'
import { existsSync, globSync } from 'node:fs'
import { createHash } from 'node:crypto'
const { platform, arch, mac, windows, executable } = target()
const version = JSON.parse(readFileSync('node_modules/electron/package.json')).version
const asset = 'electron-v' + version + '-' + platform + '-' + arch + '.zip'
const expected = JSON.parse(readFileSync('node_modules/electron/checksums.json'))[asset]
const cached =
  mac &&
  globSync(join(homedir(), 'Library/Caches/electron/*', asset)).find(
    (p) => createHash('sha256').update(readFileSync(p)).digest('hex') === expected,
  )
if (mac) {
  const set = 'build/app.iconset'
  mkdirSync(set, { recursive: true })
  for (const size of [16, 32, 128, 256, 512])
    for (const scale of [1, 2]) {
      writeFileSync(
        join(set, 'icon_' + size + 'x' + size + (scale === 2 ? '@2x' : '') + '.png'),
        new Resvg(readFileSync('ui/logo.svg'), { fitTo: { mode: 'width', value: size * scale } })
          .render()
          .asPng(),
      )
    }
  execFileSync('iconutil', ['-c', 'icns', set, '-o', 'build/app.icns'])
} else if (windows) {
  // One PNG-compressed 256 × 256 image in an ICO directory.
  const png = new Resvg(readFileSync('ui/logo.svg'), { fitTo: { mode: 'width', value: 256 } })
    .render()
    .asPng()
  const header = Buffer.alloc(22)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(1, 4)
  header.writeUInt16LE(1, 10)
  header.writeUInt16LE(32, 12)
  header.writeUInt32LE(png.length, 14)
  header.writeUInt32LE(header.length, 18)
  writeFileSync('build/app.ico', Buffer.concat([header, png]))
}
const paths = await packager({
  dir: '.',
  name: 'UESTC.do',
  out: join('release', JSON.parse(readFileSync('package.json')).version),
  overwrite: true,
  appBundleId: 'campus.uestcdo.desktop',
  asar: true,
  extraResource: [
    join('build', 'companion'),
    join('build', binaryName),
    ...(unlockBinary ? [join('build', unlockBinary)] : []),
    ...(mac ? ['build/CampusSchool'] : []),
  ],
  platform,
  arch,
  icon: mac ? 'build/app.icns' : windows ? 'build/app.ico' : undefined,
  electronVersion: version,
  electronZipDir: cached ? dirname(cached) : undefined,
  prune: false,
  ignore: (path) => {
    const p = path.replaceAll(String.fromCharCode(92), '/')
    return (
      !!p &&
      (!/^\/(build(\/|$)|package\.json$)/.test(p) ||
        p.includes('app.iconset') ||
        p.startsWith('/build/companion') ||
        p.endsWith('/CampusSchool') ||
        (unlockBinary && p.endsWith('/' + unlockBinary)) ||
        p.endsWith('/' + binaryName))
    )
  },
})
for (const path of paths) {
  const binary = join(path, executable)
  if (!existsSync(binary)) throw Error('未生成启动文件 ' + binary)
  if (!mac) {
    console.log(binary)
    continue
  }
  const app = join(path, 'UESTC.do.app')
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' })
  execFileSync('codesign', ['--verify', '--deep', '--strict', app])
  console.log(app)
}
