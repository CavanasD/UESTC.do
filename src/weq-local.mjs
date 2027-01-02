import { homeWidget } from './weq-portrait.mjs'
import { readLimited } from './component.mjs'
import { createHash } from 'node:crypto'

// Local WeQ desktop exposes Streamable HTTP with JSON replies. Keep the small
// set of permitted operations here, out of the renderer and the message text.
const protocol = '2025-06-18'
const fingerprint = (id) =>
  createHash('sha256')
    .update('weq-desktop:' + id)
    .digest('hex')
const groupId = (id) => /^\d{1,20}$/.test(id)
class LocalSession {
  constructor(port, bearer) {
    if (!Number.isInteger(port) || port < 1024 || port > 65535)
      throw Error('请核对 WeQ 的本机服务端口')
    if (typeof bearer !== 'string' || !/^\S{16,256}$/.test(bearer))
      throw Error('请填写 WeQ 专用只读令牌')
    this.url = 'http://127.0.0.1:' + port + '/mcp'
    this.headers = {
      authorization: 'Bearer ' + bearer,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    }
    this.id = 0
  }
  async request(method, params, notification = false) {
    const id = ++this.id
    const response = await fetch(this.url, {
      method: 'POST',
      headers: this.headers,
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({ jsonrpc: '2.0', ...(notification ? {} : { id }), method, params }),
    }).catch(() => {
      throw Error('无法连接本机 WeQ，请确认 WeQ 已打开且本机服务端口正确')
    })
    if ([401, 403].includes(response.status)) throw Error('WeQ 拒绝访问，请检查专用只读授权')
    if (!response.ok) throw Error('WeQ 服务请求失败（' + response.status + '），请检查本机服务')
    if (notification) {
      await response.body?.cancel()
      return
    }
    const bytes = await readLimited(response, 8 * 1024 * 1024).catch(() => {
      throw Error('WeQ 响应过大或中断')
    })
    let reply
    try {
      reply = JSON.parse(bytes.toString())
    } catch {}
    if (!reply?.result || reply.id !== id || reply.error || reply.result.isError)
      throw Error('WeQ 查询失败，请确认当前账号已打开并授予只读权限')
    if (method === 'initialize') {
      const session = response.headers.get('mcp-session-id')
      if (!session || reply.result.serverInfo?.name?.toLowerCase() !== 'weq')
        throw Error('本机服务不是受支持的 WeQ 桌面版')
      this.headers['mcp-session-id'] = session
      this.headers['mcp-protocol-version'] = reply.result.protocolVersion || protocol
      return
    }
    try {
      return JSON.parse(reply.result.content.find((c) => c.type === 'text').text)
    } catch {
      throw Error('WeQ 返回格式异常，请更新桌面版')
    }
  }
  async open(expected) {
    await this.request('initialize', {
      protocolVersion: protocol,
      capabilities: {},
      clientInfo: { name: 'UESTC.do', version: '1.0' },
    })
    await this.request('notifications/initialized', {}, true)
    const accounts = await this.request('tools/call', { name: 'list_accounts', arguments: {} })
    if (!Array.isArray(accounts) || accounts.length !== 1 || !accounts[0].configId)
      throw Error('请在 WeQ 将专用令牌仅只读授权给当前一个账号')
    const { configId, open, uin, displayName } = accounts[0]
    const { avatarUrl, avatar, avatarPendant, pendant, pendantUrl } = accounts[0]
    this.identity = {
      picture: avatarUrl || avatar,
      pendant: pendantUrl || avatarPendant || pendant,
      qq: /^[1-9]\d{4,11}$/.test(String(uin)) ? String(uin) : '',
      nickname: typeof displayName === 'string' ? displayName.trim().slice(0, 32) : '',
    }
    const account = fingerprint(configId)
    if (expected && expected !== account) throw Error('WeQ 授权账号已更换，请断开后重新选群')
    if (!open) throw Error('请先在 WeQ 中打开已授权的账号')
    const ok = await this.request('tools/call', {
      name: 'select_open_account',
      arguments: { configId },
    })
    if (!ok?.ok || ok.configId !== configId) throw Error('无法确认 WeQ 账号')
    this.configId = configId
    return account
  }
  async portrait(appData) {
    const identity = this.identity
    if (!identity?.qq) return identity
    const local = await homeWidget(appData, this.configId, identity.qq)
    if (local) return { ...identity, widget: local }
    // WeQ lists accounts separately from the current user's dress. Keep only
    // the matching avatar widget. A missing reply must preserve the cache.
    const dress = await this.request('tools/call', { name: 'get_self_dress', arguments: {} })
    if (!dress?.ok || String(dress.uin) !== identity.qq || !Array.isArray(dress.items))
      return identity
    const widget = dress.items.find(
      (item) =>
        Number(item?.appId) === 4 ||
        /^(?:QQ)?(?:头像挂件|头像挂饰|头像框|挂件|widget|faceAddon|pendant)$/i.test(
          String(item?.kind || '').trim(),
        ) ||
        /\/faceAddon\/item\/[1-9]\d*\//i.test(item?.hdUrl),
    )
    if (!widget) return { ...identity, widget: null }
    const id = String(widget.itemId)
    if (!/^[1-9]\d{0,14}$/.test(id)) return identity
    return {
      ...identity,
      widget: id,
      pendant: widget.hdUrl || widget.previewUrl || identity.pendant,
    }
  }
  async groups() {
    const list = new Map()
    for (let offset = 0; offset < 10000; offset += 100) {
      const page = await this.request('tools/call', {
        name: 'list_groups',
        arguments: { limit: 100, offset },
      })
      if (!Array.isArray(page)) throw Error('WeQ 未能读取群列表')
      for (const g of page) {
        const id = String(g.groupCode)
        if (!groupId(id) || g.leaveFlag === 1) continue
        const name = String(g.groupName || g.remark || id)
          .trim()
          .slice(0, 100)
        list.set(id, { id, name })
      }
      if (page.length < 100) return [...list.values()]
    }
    throw Error('群列表过大，未能完整读取')
  }
  async messages(group, before) {
    if (!groupId(group.id)) throw Error('请重新选择课程群')
    const page = await this.request('tools/call', {
      name: 'get_messages',
      arguments: {
        kind: 'group',
        conv: group.id,
        includeIds: true,
        limit: 100,
        ...(before ? { before } : {}),
      },
    })
    if (page?.kind !== 'group' || String(page.conv) !== group.id || !Array.isArray(page.messages))
      throw Error('WeQ 返回的群与所选群不符，已停止本次同步')
    let reached = false,
      skipped = 0
    const events = []
    for (const m of page.messages) {
      // Desktop WeQ can include tombstones with zero time between valid records.
      const value = Number(m.sendTime)
      const sendTime = value >= 1e12 ? Math.floor(value / 1000) : value
      if (
        !Number.isSafeInteger(sendTime) ||
        sendTime <= 0 ||
        sendTime > Math.floor(Date.now() / 1000) + 86400
      ) {
        if (!m.recall && !m.deletedKind && m.text) skipped++
        continue
      }
      if (sendTime < group.since) {
        reached = true
        continue
      }
      if (m.recall || m.deletedKind || !m.text || typeof m.text !== 'string') continue
      if (!m.msgId || m.msgId === '0') {
        skipped++
        continue
      }
      events.push({
        type: 'message',
        convId: group.id,
        msgId: String(m.msgId),
        sendTime,
        text: m.text.slice(0, 4096),
        mentionAll: !!m.mentionAll,
        speaker:
          m.senderId || m.senderUin
            ? fingerprint(group.id + ':' + String(m.senderId || m.senderUin))
            : '',
      })
    }
    const more = !reached && page.hasMore
    if (more && (!page.nextBefore || page.nextBefore === before))
      throw Error('WeQ 群消息翻页中断，稍后自动重试')
    return { events, skipped, next: more ? page.nextBefore : '' }
  }
  async close() {
    if (this.headers['mcp-session-id']) {
      await fetch(this.url, {
        method: 'DELETE',
        headers: this.headers,
        redirect: 'error',
        signal: AbortSignal.timeout(1800),
      })
        .then((r) => r.body?.cancel())
        .catch(() => {})
    }
  }
}
export async function localWeQ(port, bearer, expected, read) {
  const session = new LocalSession(port, bearer)
  try {
    const account = await session.open(expected)
    return await read(session, account)
  } finally {
    await session.close()
  }
}
