import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'

const windows = process.platform === 'win32'
// Only School's private pipe can supply this identity. The native host checks
// key-window status on both sides of the system prompt.
export const webKitLogin = Symbol('CampusSchool')
const recoversKey = (op) => op === 'unlock' || op === 'fill'
export const unlockBinary = windows
  ? 'campus-unlock.exe'
  : process.platform === 'darwin'
    ? 'CampusUnlock'
    : null
const limit = 16_384

// One private pipe per operation. Only the operation and window identity may
// appear in a command line. A cancelled or oversized response never yields a key.
function invoke(file, op, args, input, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, [op, ...args], {
      windowsHide: true,
      signal,
      timeout: op === 'check' ? 5000 : 60_000,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    let size = 0
    let failed = false
    const parts = []
    const stop = () => {
      failed = true
      if (!child.killed) child.kill()
    }
    child.on('error', () => {
      failed = true
    })
    child.stdin.on('error', stop)
    child.stdout.on('error', stop)
    child.stdout.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        chunk.fill(0)
        stop()
      } else parts.push(chunk)
    })
    child.on('close', (code) => {
      const valid = op === 'check' ? size === 0 : recoversKey(op) ? size === 32 : size > 32
      if (!failed && code === 0 && valid && !signal?.aborted) resolve(Buffer.concat(parts, size))
      else reject(new Error(code === 2 ? 'cancelled' : 'unavailable'))
      for (const bytes of parts) bytes.fill(0)
    })
    child.stdin.end(input, () => input.fill(0))
  })
}

export function deviceUnlock(file, window) {
  if (!unlockBinary) return null
  const kind = windows ? 'windows-hello' : 'touch-id'
  // DPAPI is scoped to the Windows user. Also bind it to a live workspace.
  const nonce = windows ? randomBytes(32) : Buffer.alloc(0)
  return {
    kind,
    label: windows ? 'Windows Hello' : 'Touch ID',
    sessionOnly: windows,
    available: () =>
      invoke(file, 'check', [], Buffer.alloc(0)).then(
        () => true,
        () => false,
      ),
    dispose: () => nonce.fill(0),
    async perform(op, profile, record, bytes, signal, login) {
      const owner = op === 'fill' ? login : window
      const native = process.platform === 'darwin' && owner === webKitLogin
      if (
        signal.aborted ||
        window.isDestroyed() ||
        !owner ||
        (!native && (owner.isDestroyed() || !owner.isFocused() || !owner.isVisible()))
      )
        throw Error('inactive')
      if (!Buffer.isBuffer(bytes) || bytes.length < 32 || bytes.length > limit) throw Error('size')
      const args = windows
        ? [owner.getNativeWindowHandle().readBigUInt64LE().toString(16), String(process.pid)]
        : []
      const scope = createHash('sha256')
        .update(JSON.stringify(['UESTC.do', kind, profile, record.version, record.salt]))
        .update(nonce)
        .digest()
      const input = Buffer.concat([scope, bytes])
      scope.fill(0)
      try {
        return await invoke(file, op, args, input, signal)
      } finally {
        input.fill(0)
      }
    },
  }
}
