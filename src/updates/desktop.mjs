import key from './desktop-key.json' with { type: 'json' }
import { asset, newer, openManifest, stable, unpack } from './artifacts.mjs'

export const desktopRepo = 'DevUESTCdo/UESTC.do'
export const desktopRelease = (host) =>
  'https://github.com/' + desktopRepo + '/releases/download/v' + host + '/'
export const uiName = (version) => 'uestc-ui-' + version + '.gz'
export const uiProduct = 'uestc-ui'
export const uiManifestName = 'uestc-ui.json'

// The entry HTML, CSP, preload, school windows and main process ship with the app.
const required = ['app.js', 'app.css', 'logo.svg']
export function uiFile(name) {
  return required.includes(name) || /^[a-zA-Z][\w-]{0,63}-[A-Z0-9]{8}\.js$/.test(name)
}
export function uiManifest(bytes, host) {
  const data = openManifest(bytes, key, uiProduct)
  if (!stable(host) || data.host !== host || data.api !== 1 || !newer(data.version, host))
    throw Error('界面更新与当前应用版本不匹配')
  return { version: data.version, bundle: asset(data.bundle, uiName(data.version)) }
}
export function unpackUI(info, bytes) {
  const entries = Object.entries(JSON.parse(unpack(info, bytes)))
  if (entries.length > 128) throw Error('界面资源过多')
  const files = new Map()
  for (const [name, base64] of entries) {
    if (!uiFile(name) || typeof base64 !== 'string') throw Error('界面资源名无效')
    const file = Buffer.from(base64, 'base64')
    if (!file.length || file.toString('base64') !== base64) throw Error('界面资源损坏')
    files.set(name, file)
  }
  if (required.some((name) => !files.has(name))) throw Error('界面资源不完整')
  return files
}
