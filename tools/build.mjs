import { target } from './targets.mjs'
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
  outfile: 'build/app.js',
})
