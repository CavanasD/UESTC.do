import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const binary = 'agenda-worker' + (process.platform === 'win32' ? '.exe' : '')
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
    '-p',
    'agenda-worker',
  ],
  { stdio: 'inherit' },
)
mkdirSync('build', { recursive: true })
copyFileSync(join('native', 'target', 'release', binary), join('build', binary))
if (process.platform === 'darwin')
  execFileSync('codesign', ['--force', '--sign', '-', join('build', binary)])
