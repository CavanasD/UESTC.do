import { randomBytes, scrypt, createCipheriv, createDecipheriv } from 'node:crypto'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
const algorithm = 'aes-256-gcm'
const version = 1
const decode = (value, size) => {
  if (typeof value !== 'string' || value.length > 131072) throw Error()
  const bytes = Buffer.from(value, 'base64')
  if ((size && bytes.length !== size) || bytes.toString('base64') !== value) throw Error()
  return bytes
}
const aad = (profile) => Buffer.from(JSON.stringify(['UESTC.do', 'vault', version, profile]))

// v1 fixes the KDF cost in code. Data on disk cannot lower it or request
// unbounded memory. Each master password change uses a fresh salt.
export async function deriveKey(input, record) {
  if (typeof input !== 'string' || !input || input.length > 512) throw Error()
  const salt = record ? decode(record.salt, 16) : randomBytes(16)
  const password = Buffer.from(input.normalize('NFC'))
  try {
    const key = await derive(password, salt, 32, {
      N: 131072,
      r: 8,
      p: 1,
      maxmem: 192 * 1024 * 1024,
    })
    return { key, salt: salt.toString('base64') }
  } finally {
    password.fill(0)
  }
}

export function seal(profile, material, entries) {
  const iv = randomBytes(12)
  const cipher = createCipheriv(algorithm, material.key, iv, { authTagLength: 16 })
  cipher.setAAD(aad(profile))
  const input = Buffer.from(JSON.stringify(entries))
  try {
    const data = Buffer.concat([cipher.update(input), cipher.final()])
    return {
      version,
      salt: material.salt,
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: data.toString('base64'),
    }
  } finally {
    input.fill(0)
  }
}

export function unseal(profile, material, record) {
  if (record.version !== version || record.salt !== material.salt) throw Error()
  const decipher = createDecipheriv(algorithm, material.key, decode(record.iv, 12), {
    authTagLength: 16,
  })
  decipher.setAAD(aad(profile))
  decipher.setAuthTag(decode(record.tag, 16))
  const first = decipher.update(decode(record.data))
  let plain
  try {
    plain = Buffer.concat([first, decipher.final()])
    return JSON.parse(plain.toString('utf8'))
  } finally {
    first.fill(0)
    plain?.fill(0)
  }
}
