import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { Vault } from '../src/vault/index.mjs'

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
