import {
  readFileSync as read,
  writeFileSync as write,
  existsSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { copyFileSync } from 'node:fs'
import { execFileSync as run } from 'node:child_process'
if (process.platform !== 'darwin') throw Error('当前私有 WeQ 原生组件仅支持 macOS 构建')
const file = '.private/publisher.pem',
  pub = 'src/publisher.json'
if (!existsSync(file)) {
  if (existsSync(pub)) throw Error('缺少私有签名密钥，不能替换原发布者。')
  const pair = generateKeyPairSync('ed25519')
  write(file, pair.privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600, flag: 'wx' })
  write(pub, JSON.stringify(pair.publicKey.export({ format: 'jwk' })) + '\n', { flag: 'wx' })
}
const key = createPrivateKey(read(file))
if (createPublicKey(key).export({ format: 'jwk' }).x !== JSON.parse(read(pub)).x)
  throw Error('发布者不一致')
const issued = Math.floor(Date.now() / 1000),
  target = process.platform + '-' + process.arch
const p = '.private/weq-campus'
run('cargo', ['build', '--locked', '--release'], {
  cwd: '.private/qq',
  env: {
    ...process.env,
    WEQ_NATIVE_SOURCE:
      process.env.WEQ_NATIVE_SOURCE || join(homedir(), 'Documents/Projects/WeQ/nt_helper'),
    ISSUED: String(issued),
  },
  stdio: 'inherit',
})
copyFileSync('.private/qq/target/release/campus-qq', p)
run('codesign', ['--sign', '-', '--force', p])
const payload = Buffer.from(
  JSON.stringify({
    target,
    api: 2,
    issued,
    expires: issued + 30 * 86400,
    binary: read(p).toString('base64'),
  }),
)
const bundle = JSON.stringify({
  signature: sign(null, payload, key).toString('base64'),
  payload: payload.toString('base64'),
})
write('.private/next', bundle)
renameSync('.private/next', '.private/' + target + '.json')
rmSync(p)
console.log(target, '签名完成，有效至', new Date((issued + 2592000) * 1000).toISOString())
