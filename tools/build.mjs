import { target } from './targets.mjs'
import { unlockBinary } from '../src/vault/device.mjs'
import { buildSchool } from './school.mjs'
import { execFileSync } from 'node:child_process'
import { build } from 'esbuild'
import { mkdirSync, copyFileSync, existsSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
import { componentFile } from '../src/component.mjs'
rmSync('build', { recursive: true, force: true })
mkdirSync('build')
await import('./core.mjs')
const { mac } = target()
if (mac) {
  const unlock = 'build/' + unlockBinary
  execFileSync('swiftc', ['-O', 'src/vault/TouchID.swift', '-o', unlock])
  execFileSync('codesign', ['--force', '--sign', '-', unlock])
  buildSchool('build/CampusSchool')
  execFileSync('codesign', ['--force', '--sign', '-', 'build/CampusSchool'])
}
for (const name of ['index.html', 'portal.html', 'toolbar.js', 'logo.svg'])
  copyFileSync('ui/' + name, 'build/' + name)
for (const [path, name] of [
  ['preload', 'preload'],
  ['portal-preload', 'portal'],
])
  copyFileSync('src/' + path + '.cjs', 'build/' + name + '.cjs')
if (mac && existsSync('.private/' + componentFile))
  copyFileSync('.private/' + componentFile, 'build/' + componentFile)
const logo = readFileSync('ui/logo.svg')
for (const [name, width] of [
  ['icon', 1024],
  ['tray', 36],
])
  writeFileSync(
    'build/' + name + '.png',
    new Resvg(logo, { fitTo: { mode: 'width', value: width } }).render().asPng(),
  )
await build({
  entryPoints: ['src/vault/preload.mjs'],
  bundle: true,
  platform: 'browser',
  external: ['electron'],
  format: 'cjs',
  target: 'chrome140',
  outfile: 'build/fill-login.cjs',
})
await build({
  entryPoints: ['src/main.mjs'],
  bundle: true,
  platform: 'node',
  external: ['electron'],
  format: 'cjs',
  target: 'node24',
  outfile: 'build/main.cjs',
})
await build({
  entryPoints: ['ui/app.tsx'],
  bundle: true,
  platform: 'browser',
  jsx: 'automatic',
  minify: true,
  target: 'chrome140',
  format: 'esm',
  splitting: true,
  outdir: 'build',
})

mkdirSync('build/companion')
for (const file of ['manifest.json', 'popup.html', 'popup.js'])
  copyFileSync('browser/' + file, 'build/companion/' + file)
writeFileSync(
  'build/companion/icon.png',
  new Resvg(logo, { fitTo: { mode: 'width', value: 128 } }).render().asPng(),
)
await build({
  entryPoints: ['browser/list.mjs', 'browser/worker.mjs'],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'chrome116',
  outdir: 'build/companion',
})
