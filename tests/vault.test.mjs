import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { Vault } from '../src/vault/index.mjs'
import { loginSite } from '../src/vault/sites.mjs'

test('密码库只在当前用户解锁并启用相应平台时填充', async () => {
  const original = randomBytes(24).toString('base64url')
  const master = 'a2R$z8Kxp!'
  const entry = {
    site: '成电教务',
    username: 'sample-account',
    password: randomBytes(24).toString('hex'),
  }
  let record
  const db = {
    get: () => record,
    set: (_, value) => {
      record = value
    },
  }
  const vault = new Vault(db, 'first')
  await assert.rejects(vault.command('create', { master: master.slice(1) }))
  await assert.rejects(vault.command('create', { master: 'password12345678' }))
  await vault.command('create', { master: original })
  const state = await vault.command('save', entry)
  for (const value of [master, entry.username, entry.password])
    assert(!JSON.stringify([record, state]).includes(value))
  assert.equal(
    vault.fill(entry.site, () => true),
    false,
  )
  await vault.command('auto', { site: entry.site, auto: true })
  await vault.command('change', { master, previous: original })
  vault.lock()
  await vault.command('unlock', { master })
  assert.equal(
    vault.fill('学习通', () => true),
    false,
  )
  assert(vault.fill(entry.site, (data) => data.password === entry.password))
  vault.lock()
  assert.equal(
    vault.fill(entry.site, () => true),
    false,
  )
  const pending = vault.command('unlock', { master })
  vault.lock()
  await assert.rejects(pending)
  assert.equal((await vault.command('status')).unlocked, false)
  await assert.rejects(new Vault(db, 'other').command('unlock', { master }))
  record.tag = randomBytes(16).toString('base64')
  await assert.rejects(vault.command('unlock', { master }))
})

test('快捷解锁按用户生效，编辑账号保留授权，改密和锁定中断旧请求', async () => {
  let record, key, pending
  const db = {
    get: () => record,
    set: (_, value) => {
      record = value
    },
  }
  const device = {
    kind: 'test',
    available: async () => true,
    async perform(op, profile, saved, bytes, signal) {
      assert.equal(profile, 'first')
      if (op === 'enable') {
        key = Buffer.from(bytes)
        return randomBytes(64)
      }
      assert(['unlock', 'fill'].includes(op))
      if (pending) await pending(signal)
      return Buffer.from(key)
    },
  }
  const vault = new Vault(db, 'first', undefined, device)
  const master = randomBytes(24).toString('base64url')
  await vault.command('create', { master })
  await vault.command('enableDevice')
  await vault.command('save', { site: '学习通', username: 'test', password: 'example' })
  vault.lock()
  const status = await vault.command('status')
  assert(status.device.ready)
  assert(!JSON.stringify(status).includes(record.device.blob))
  assert(!JSON.stringify(record).includes(key.toString('base64')))
  pending = (signal) => new Promise((resolve) => signal.addEventListener('abort', resolve))
  const attempt = vault.command('unlockDevice')
  vault.lock()
  await assert.rejects(attempt)
  assert(!(await vault.command('status')).unlocked)
  pending = null
  assert.equal((await vault.command('unlockDevice')).sites.length, 1)
  await vault.command('auto', { site: '学习通', auto: true })
  vault.lock()
  const view = new AbortController()
  const context = { owner: {}, signal: view.signal }
  assert.equal(await vault.requestFill('成电教务', context), null)
  assert.equal((await vault.requestFill('学习通', context)).username, 'test')
  assert(!(await vault.command('status')).unlocked)
  pending = (signal) => new Promise((resolve) => signal.addEventListener('abort', resolve))
  const fill = vault.requestFill('学习通', context)
  view.abort()
  assert.equal(await fill, null)
  pending = null
  await vault.command('unlockDevice')
  const school = { site: '成电教务', username: 'student', password: 'fixture', auto: true }
  await vault.command('save', school)
  assert.equal(vault.canSignIn(), false)
  assert.equal((await vault.command('status')).idasReady, false)
  await vault.command('idas', { site: school.site, enabled: true })
  vault.lock()
  assert(vault.canSignIn())
  const locked = await vault.command('status')
  assert(locked.idasReady && !locked.sites.length)
  const request = { owner: {}, signal: new AbortController().signal, automatic: true }
  assert.equal((await vault.requestFill('成电慕课', request)).username, school.username)
  assert.equal(await vault.requestFill('学习通', request), null)
  assert(!(await vault.command('status')).unlocked)
  await vault.command('unlockDevice')
  await vault.command('auto', { site: school.site, auto: false })
  assert(!vault.canSignIn())
  assert.equal(await vault.requestFill('成电慕课', request), null)
  await vault.command('change', { previous: master, master: randomBytes(24).toString('hex') })
  vault.lock()
  await assert.rejects(vault.command('unlockDevice'))
  assert(!record.device)
})

test('学校认证按服务区分教务与成电慕课', () => {
  const login = 'https://idas.uestc.edu.cn/authserver/login?service='
  const callback = 'https://mooc2.uestc.edu.cn:8643/auth/realms/uestc/broker/cas-client/endpoint'
  assert.equal(loginSite(login + encodeURIComponent(callback + '?state=sample')), '成电慕课')
  assert.equal(loginSite(login + encodeURIComponent(callback + '?state=sample#/')), '成电慕课')
  assert.equal(loginSite(login + encodeURIComponent(callback + '#/other')), '')
  assert.equal(loginSite(login + 'https://eams.uestc.edu.cn/eams/login.action'), '成电教务')
  assert.equal(loginSite(login + callback + '/other'), '')
  assert.equal(loginSite(login + callback + '&service=' + callback), '')
})
