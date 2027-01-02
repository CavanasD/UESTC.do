import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const windows = process.platform === 'win32'
const crates = windows ? ['agenda-worker', 'campus-unlock'] : ['agenda-worker']
execFileSync(
  'cargo',
  [
    'build',
    '--release',
    '--locked',
    '--manifest-path',
    'native/Cargo.toml',
    '--target-dir',
    'native/target',
    ...crates.flatMap((name) => ['-p', name]),
  ],
  { stdio: 'inherit' },
)
mkdirSync('build', { recursive: true })
for (const name of crates) {
  const binary = name + (windows ? '.exe' : '')
  copyFileSync(join('native', 'target', 'release', binary), join('build', binary))
  if (process.platform === 'darwin')
    execFileSync('codesign', ['--force', '--sign', '-', join('build', binary)])
}
