import { test } from 'node:test'
import assert from 'node:assert/strict'
import { weqFixture, sample } from './weq-fixture.mjs'
import { WeQ } from '../src/weq.mjs'
import { Store } from '../src/store.mjs'
const vault = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (s) => Buffer.from(s.split('').reverse().join('')),
  decryptStringAsync: async (b) => ({ result: b.toString().split('').reverse().join('') }),
}
async function fixture(t) {
  const { state, server } = await weqFixture()
  const db = new Store()
  const q = new WeQ(
    db,
    { status: () => ({ ready: true }) },
    () => {},
    () => {},
    vault,
  )
  t.after(() => {
    q.stop()
    db.db.close()
    server.closeAllConnections()
    server.close()
  })
  const groups = await q.pair(server.address().port, sample)
  return { q, db, state, groups }
}
test('本机 WeQ 只读选群、跨页补读，去重、跳过撤回和未选群，断开移除授权', async (t) => {
  const { q, db, state, groups } = await fixture(t)
  assert.equal(groups.length, 2)
  assert.ok(!JSON.stringify(q.state()).includes(sample))
  assert.ok(!JSON.stringify(db.get('weq')).includes(sample))
  assert.equal(
    state.calls.some((c) => c.name === 'get_messages'),
    false,
  )
  assert.throws(() => q.select([{ id: '99999' }], 7), /重新选择/)
  q.select([{ ...groups[0], course: '数据结构' }], 7)
  assert.equal(await q.poll(), 2)
  assert.equal(db.all().length, 2)
  assert.ok(
    db.all().every((t) => t.course === '数据结构' && t.state === 'inbox' && !t.alarms.length),
  )
  assert.equal(db.all().filter((t) => t.change).length, 1)
  assert.equal(await q.poll(), 0)
  assert.equal(state.calls.filter((c) => c.name === 'get_messages').length, 3)
  assert.equal(q.state().progress['10001'].latest, state.time - 4)
  state.account = 'synthetic-2'
  await assert.rejects(q.poll(), /已更换/)
  assert.equal(state.calls.filter((c) => c.name === 'get_messages').length, 3)
  assert.equal(state.closed, 4)
  q.disconnect()
  assert.deepEqual(db.get('weq'), {})
  assert.equal(db.all().length, 2)
})
test('本机 WeQ 中断时保留翻页进度，重试后继续，拒绝错误会话类型', async (t) => {
  const { q, db, state, groups } = await fixture(t)
  state.fail = true
  q.select([groups[0]], 7)
  await assert.rejects(q.poll(), /查询失败/)
  assert.ok(!q.state().last)
  assert.equal(db.all().length, 1)
  state.fail = false
  assert.equal(await q.poll(), 1)
  assert.equal(state.calls.at(-1).args.before, 'older')
  assert.equal(db.all().length, 2)
  state.kind = 'c2c'
  await assert.rejects(q.poll(), /所选群不符/)
  assert.equal(db.all().length, 2)
})
test('缺失时间不阻止同页消息，某群异常不阻止其他关注群', async (t) => {
  const { q, db, state, groups } = await fixture(t)
  state.second = true
  state.fail = true
  q.select(groups, 7)
  await assert.rejects(q.poll(), /查询失败/)
  assert.equal(q.state().progress['10001'].failed, true)
  assert.equal(q.state().progress['10002'].failed, false)
  state.fail = false
  await q.poll()
  assert.equal(q.state().progress['10001'].skipped, true)
  assert.equal(q.state().progress['10001'].failed, false)
  assert.equal(db.all().length, 2)
})
test('独立桌面连接无需私有组件，拒绝不安全的系统存储', async (t) => {
  const { q, state, db } = await fixture(t)
  q.bridge = { status: () => ({ ready: false }) }
  assert.equal(q.available('desktop'), true)
  assert.equal(q.available('notices'), false)
  const port = db.get('weq').port
  q.disconnect()
  const groups = await q.pair(port, sample)
  q.select([groups[0]], 30)
  assert.equal(await q.poll(), 2)
  assert.equal(db.all().length, 3)
  const expired = db.all().find((t) => t.state === 'expired')
  assert.equal(expired?.decision.action, 'reschedule')
  assert.deepEqual(expired.alarms, [])
  const count = state.calls.length
  q.vault = { ...vault, getSelectedStorageBackend: () => 'basic_text' }
  await assert.rejects(q.directory(), /密钥存储/)
  await assert.rejects(q.pair(port, sample), /密钥存储/)
  assert.equal(state.calls.length, count)
})

test('等待系统授权期间可以断开，迟到的确认不会重新连接', async (t) => {
  const { q, state, db } = await fixture(t)
  const calls = state.calls.length
  const gate = Promise.withResolvers()
  q.vault = { ...vault, isAsyncEncryptionAvailable: () => gate.promise }
  const directory = q.directory()
  q.disconnect()
  gate.resolve(true)
  await assert.rejects(directory, /已取消/)
  assert.equal(state.calls.length, calls)
  assert.deepEqual(db.get('weq'), {})
})
