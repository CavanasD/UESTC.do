import { packager } from '@electron/packager'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
import { execFileSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { homedir } from 'node:os'
import { globSync } from 'node:fs'
import { createHash } from 'node:crypto'
const version = JSON.parse(readFileSync('node_modules/electron/package.json')).version
const asset = 'electron-v' + version + '-darwin-' + process.arch + '.zip'
const expected = JSON.parse(readFileSync('node_modules/electron/checksums.json'))[asset]
const cached = globSync(join(homedir(), 'Library/Caches/electron/*', asset)).find(
  (p) => createHash('sha256').update(readFileSync(p)).digest('hex') === expected,
)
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
const paths = await packager({
  dir: '.',
  name: 'UESTC.do',
  out: join('release', JSON.parse(readFileSync('package.json')).version),
  overwrite: true,
  appBundleId: 'campus.uestcdo.desktop',
  asar: true,
  extraResource: ['build/CampusSchool'],
  platform: 'darwin',
  arch: process.arch,
  icon: 'build/app.icns',
  electronVersion: version,
  electronZipDir: cached ? dirname(cached) : undefined,
  prune: false,
  ignore: (p) =>
    !!p &&
    (!/^\/(build(\/|$)|package\.json$)/.test(p) ||
      p.includes('app.iconset') ||
      p.endsWith('/CampusSchool')),
})
for (const path of paths) {
  const app = join(path, 'UESTC.do.app')
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' })
  execFileSync('codesign', ['--verify', '--deep', '--strict', app])
  console.log(app)
}
