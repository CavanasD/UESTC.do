import { createServer } from 'node:http'
import assert from 'node:assert/strict'
export const sample = 'synthetic-test-client-credential'
export async function weqFixture() {
  const state = {
    calls: [],
    account: 'synthetic-1',
    kind: 'group',
    time: Math.floor(Date.now() / 1000),
    closed: 0,
  }
  const server = createServer(async (req, res) => {
    assert.equal(req.url, '/mcp')
    assert.equal(req.headers.authorization, 'Bearer ' + sample)
    if (req.method === 'DELETE') {
      state.closed++
      res.writeHead(204).end()
      return
    }
    let body = ''
    for await (const chunk of req) body += chunk
    const { id, method, params } = JSON.parse(body)
    const send = (result) =>
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ jsonrpc: '2.0', id, result }))
    if (method === 'initialize') {
      res.setHeader('mcp-session-id', 'fixture-session')
      return send({ protocolVersion: params.protocolVersion, serverInfo: { name: 'weq' } })
    }
    assert.equal(req.headers['mcp-session-id'], 'fixture-session')
    if (method === 'notifications/initialized') return res.writeHead(202).end()
    assert.equal(method, 'tools/call')
    const { name, arguments: args } = params
    state.calls.push({ name, args })
    const result = (value) => send({ content: [{ type: 'text', text: JSON.stringify(value) }] })
    if (name === 'list_accounts') return result([{ open: true, configId: state.account }])
    if (name === 'select_open_account') return result({ ok: true, configId: state.account })
    if (name === 'list_groups')
      return result([
        { groupName: '课程群', groupCode: '10001' },
        { groupName: '其他群', groupCode: '10002' },
      ])
    assert.equal(name, 'get_messages')
    assert.equal(args.kind, 'group')
    if (state.second && args.conv === '10002')
      return result({ kind: 'group', conv: args.conv, messages: [], hasMore: false })
    assert.equal(args.conv, '10001')
    assert.equal(args.includeIds, true)
    if (state.fail && args.before) return send({ isError: true })
    const row = (id, text, ago, meta = {}) => ({
      msgId: String(id),
      text,
      sendTime: String(state.time - ago),
      ...meta,
    })
    const messages = args.before
      ? [
          row(0, '明天提交作业', 1, { sendTime: '0' }),
          row(1, '历史作业改到明天交', 9 * 86400),
          row(2, '实验报告改到下周五下午五点提交', 4 * 86400),
        ]
      : [
          row(3, '下周有考试', 360, { recall: true }),
          row(4, '明天抽查作业', 240, { deletedKind: 'qq' }),
          row(5, '明晚九点前提交实验作业', 60),
          row(6, '周末吃饭', 4),
        ]
    return result({
      kind: state.kind,
      conv: args.conv,
      hasMore: !args.before,
      nextBefore: 'older',
      messages,
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { state, server }
}
