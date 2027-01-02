import { execFile } from 'node:child_process'
import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

// The WeQ home screen caches its active faceAddon under the selected account.
// Accept only WeQ's <uin>[_<8 hex>] naming scheme, never enumerate profiles.
// Only the public artwork number is needed. Build the CDN URL ourselves.
export async function homeWidget(appData, configId, qq) {
  if (!appData || typeof configId !== 'string' || !/^[1-9]\d{4,11}$/.test(qq)) return
  const match = /^([1-9]\d{4,11})(?:_[a-f0-9]{8})?$/.exec(configId)
  if (match?.[1] !== qq) return
  const path = join(appData, 'weq', 'config', 'accounts', configId + '.json')
  try {
    const file = await lstat(path)
    if (!file.isFile() || file.size > 8 * 1024 * 1024) return
    let widget
    if (process.platform === 'darwin') {
      const field = async (key) => {
        const { stdout } = await run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', path], {
          timeout: 2000,
          maxBuffer: 256,
        })
        return stdout.trim()
      }
      if ((await field('uin')) !== qq) return
      widget = await field('homeDress.widgetId')
    } else {
      const bytes = await readFile(path)
      try {
        const { uin, homeDress } = JSON.parse(bytes.toString('utf8'))
        if (String(uin) !== qq) return
        widget = String(homeDress?.widgetId)
      } finally {
        bytes.fill(0)
      }
    }
    if (/^[1-9]\d{0,14}$/.test(widget)) return widget
  } catch {
    // A missing or unavailable home snapshot falls back to get_self_dress.
  }
}
