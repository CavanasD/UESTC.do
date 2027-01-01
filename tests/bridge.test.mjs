import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Component, componentFile, check } from '../src/component.mjs'
import { WeQ } from '../src/weq.mjs'
import { Store } from '../src/store.mjs'

const bundle = '.private/' + componentFile
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'campus-bridge-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return new Component(dir, [bundle])
}
test('签名包校验、运行自检、30 天到期与损坏更新回退', { skip: !existsSync(bundle) }, async (t) => {
  const bridge = fixture(t)
  const bytes = readFileSync(bundle)
  const meta = check(bytes)
  assert.equal(meta.expires - meta.issued, 2592000)
  const damaged = JSON.parse(bytes)
  damaged.payload = damaged.payload.slice(0, 30) + 'AABB' + damaged.payload.slice(34)
  assert.throws(() => check(JSON.stringify(damaged)), /签名/)
  await bridge.refresh()
  assert.equal((await bridge.run({ op: 'info' })).issued, meta.issued)
  writeFileSync(join(bridge.dir, componentFile), JSON.stringify(damaged))
  await bridge.refresh()
  assert.match(bridge.status().error, /签名/)
  assert.equal(bridge.status().ready, true)
  const time = Date.now
  try {
    Date.now = () => meta.expires * 1000
    assert.equal(bridge.status().ready, false)
    await assert.rejects(bridge.run({ op: 'info' }), /过期/)
  } finally {
    Date.now = time
  }
  writeFileSync(bridge.file, 'bad')
  await assert.rejects(bridge.run({ op: 'info' }), /完整性/)
})
function int(n) {
  const bytes = []
  while (n >= 128) {
    bytes.push((n % 128) | 128)
    n >>>= 7
  }
  return [...bytes, n]
}
function body(text) {
  const token = Buffer.from(text)
  const element = Buffer.from([
    ...int(45002 * 8),
    1,
    ...int(45101 * 8 + 2),
    ...int(token.length),
    ...token,
  ])
  return Buffer.from([...int(40800 * 8 + 2), ...int(element.length), ...element])
}
test(
  '独立 WeQ Native 实际读取合成 NT 库，过滤未选群、旧记录和撤回，检查文件不变',
  { skip: !existsSync(bundle) },
  async (t) => {
    const bridge = fixture(t)
    await bridge.refresh()
    const file = join(bridge.dir, 'nt_msg.db'),
      info = new DatabaseSync(join(bridge.dir, 'group_info.db'))
    info.exec(
      "CREATE TABLE group_detail_info_ver1([60001] INTEGER,[60007] TEXT);INSERT INTO group_detail_info_ver1 VALUES (123,'课程群'),(456,'非关注群')",
    )
    info.close()
    const conn = new DatabaseSync(file)
    conn.exec(
      'CREATE TABLE group_msg_table([40001] INTEGER,[40003] INTEGER,[40027] TEXT,[40050] INTEGER,[40011] INTEGER,[40012] INTEGER,[40800] BLOB)',
    )
    const write = (id, g, at, text, deleted = 0) =>
      conn
        .prepare('INSERT INTO group_msg_table VALUES (?,?,?,?,?,?,?)')
        .run(id, id, g, at, deleted, deleted, body(text))
    write(1, '123', 10, '历史作业')
    write(2, '456', 20, '旧作业')
    const db = new Store(),
      client = new WeQ(db, bridge, () => {})
    t.after(() => {
      client.stop()
      db.db.close()
    })
    const groups = await client.connect(file)
    assert.equal(groups.find((g) => g.id === '123').name, '课程群')
    client.select([groups.find((g) => g.id === '123')])
    await client.poll()
    const now = client.state().groups[0].since
    write(3, '123', now, '周五下午三点交作业')
    write(4, '123', now, '已撤回的考试', 1)
    write(5, '456', now, '私密作业')
    write(6, '123', now, '吃饭吗')
    conn.close()
    const bytes = readFileSync(file)
    await client.poll()
    await client.poll()
    assert.deepEqual(readFileSync(file), bytes)
    assert.equal(db.all().length, 1)
    assert.equal(db.all()[0].due.slice(-5), '15:00')
    assert.equal(db.all()[0].source, 'QQ · 课程群')
    client.disconnect()
    assert.equal(db.all().length, 1)
  },
)
test('QQ 横幅初次绑定只建基线，新消息按群名精确匹配并去重', async (t) => {
  const db = new Store()
  const notices = [{ name: '课程', text: '旧作业' }]
  const bridge = { status: () => ({ ready: true }), run: async () => ({ notices }) }
  const client = new WeQ(db, bridge, () => {})
  t.after(() => client.stop())
  await client.notices([{ name: '课程' }])
  await client.poll()
  notices.push({ name: '课程2', text: '明天考试' }, { name: '课程', text: '提交实验报告' })
  await client.poll()
  await client.poll()
  assert.equal(db.all().length, 1)
  assert.equal(db.all()[0].title, '提交实验报告')
})
