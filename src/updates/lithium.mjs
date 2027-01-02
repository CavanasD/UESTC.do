import pin from '../../lithium.lock.json' with { type: 'json' }
import { digest } from '../keys.mjs'
import { openManifest, asset } from './artifacts.mjs'

export const target = process.platform + '-' + process.arch
export const binaryName = process.platform === 'win32' ? 'lithium.exe' : 'lithium'
export const repo = 'https://github.com/DevUESTCdo/lithium_release/releases'
export const bundledVersion = pin.version
export const release = (version) => repo + '/download/v' + version + '/'
export function lithiumManifest(
  bytes,
  { pinned = false, platform = target, helpers = pinned } = {},
) {
  if (pinned && digest(bytes) !== pin.sha256) throw Error('Lithium 清单与锁定版本不一致')
  const data = openManifest(bytes, pin.publicKey, 'lithium')
  const entry = data.targets?.[platform]
  if (data.api !== 1 || !entry || (pinned && data.version !== pin.version))
    throw Error('Lithium 平台或协议不兼容')
  const prefix = 'lithium-' + data.version + '-' + platform + '-'
  const engine = asset(entry.engine, prefix + 'engine.gz')
  const unlock =
    helpers && !platform.startsWith('linux-') ? asset(entry.unlock, prefix + 'unlock.gz') : null
  return { version: data.version, engine, unlock }
}
