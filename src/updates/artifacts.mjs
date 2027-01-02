import { createPublicKey, verify } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { digest } from '../keys.mjs'
import { readLimited } from '../component.mjs'

export const manifestLimit = 64 * 1024
const maxSize = 32 * 1024 * 1024
export function stable(version) {
  return (
    typeof version === 'string' && /^(?:0|[1-9]\d{0,7})(?:\.(?:0|[1-9]\d{0,7})){2}$/.test(version)
  )
}
export function newer(version, previous) {
  if (!stable(version) || !stable(previous)) return false
  const prior = previous.split('.').map(Number)
  for (const [i, part] of version.split('.').map(Number).entries())
    if (part !== prior[i]) return part > prior[i]
  return false
}
export function openManifest(bytes, publicKey, product) {
  if (!bytes?.length || bytes.length > manifestLimit) throw Error('更新清单大小异常')
  const { payload, signature } = JSON.parse(bytes)
  if (typeof payload !== 'string' || typeof signature !== 'string') throw Error('更新清单格式错误')
  const body = Buffer.from(payload, 'base64')
  const key = createPublicKey({ key: publicKey, format: 'jwk' })
  if (!verify(null, body, key, Buffer.from(signature, 'base64'))) throw Error('更新签名无效')
  const manifest = JSON.parse(body)
  if (manifest.product !== product || manifest.schema !== 1 || !stable(manifest.version))
    throw Error('更新版本不兼容')
  return manifest
}
export function asset(info, expectedName) {
  const size = (n) => Number.isSafeInteger(n) && n > 0 && n <= maxSize
  const hash = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
  if (
    info?.name !== expectedName ||
    !size(info.size) ||
    !size(info.packedSize) ||
    !hash(info.sha256) ||
    !hash(info.packedSha256)
  )
    throw Error('更新文件信息有误')
  return info
}
export function unpack(info, packed) {
  if (packed.length !== info.packedSize || digest(packed) !== info.packedSha256)
    throw Error('更新包校验失败')
  const data = gunzipSync(packed, { maxOutputLength: info.size })
  if (data.length !== info.size || digest(data) !== info.sha256) throw Error('文件校验失败')
  return data
}
export async function download(url, limit, request = fetch) {
  const res = await request(url, {
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(30000),
    headers: { Accept: 'application/octet-stream' },
  })
  if (!res.ok) {
    await res.body?.cancel()
    const error = Error('下载失败（' + res.status + '）')
    error.status = res.status
    throw error
  }
  return readLimited(res, limit)
}
