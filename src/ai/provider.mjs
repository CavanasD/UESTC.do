import { readLimited } from '../component.mjs'

export const protocols = ['chat', 'responses', 'anthropic', 'gemini']
export const magpie = 'http://127.0.0.1:3425/v1'
const loopback = new Set(['localhost', '127.0.0.1', '[::1]'])
export function endpoint(base) {
  let url
  try {
    url = new URL(String(base).trim())
  } catch {
    throw Error('请填写完整的 API 地址')
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback.has(url.hostname)))
    throw Error('请使用 HTTPS 或本机地址')
  if (url.search || url.hash || url.username || url.password || url.href.length > 1024)
    throw Error('请将密钥和地址分开填写')
  const full = url.href.replace(/\/+$/, '')
  const hinted = /\/messages$/i.test(full)
    ? 'anthropic'
    : /\/responses$/i.test(full)
      ? 'responses'
      : /\/v1beta(\/|$)|:generateContent$/i.test(full)
        ? 'gemini'
        : /\/chat\/completions$/i.test(full)
          ? 'chat'
          : ''
  let root = full.replace(
    /\/(?:chat\/completions|responses|messages|models(?:\/[^/]+:generateContent)?)$/i,
    '',
  )
  if (root === url.origin) root += '/v1'
  const gemini = /\/v1beta$/.test(root) ? root : root.replace(/\/v1$/, '') + '/v1beta'
  const anthropic = root.endsWith('/v1') ? root : root + '/v1'
  return { base: full, hinted, chat: root, responses: root, anthropic, gemini }
}
function protocolOrder(settings) {
  const { hinted } = endpoint(settings.base)
  if (settings.protocol && protocols.includes(settings.protocol)) return [settings.protocol]
  const direct =
    hinted ||
    (/^(?:gemini-)/.test(settings.model)
      ? 'gemini'
      : /^claude-/.test(settings.model)
        ? 'anthropic'
        : 'chat')
  return [...new Set([direct, ...protocols])]
}
const reason = {
  400: '请求格式或模型参数不匹配',
  401: '请检查 API Key',
  402: '服务商账户付款异常',
  403: '当前密钥没有访问权限',
  404: '未找到模型或接口',
  405: '接口不支持当前协议',
  408: '模型响应超时',
  413: '输入过长',
  429: '请求频率或用量已达上限',
  500: '模型服务暂不可用',
  502: '网关未能连接到模型',
  503: '模型暂不可用',
}
class ProviderError extends Error {
  constructor(code, message = reason[code] || '请求失败') {
    super(message + (code ? ' · ' + code : ''))
    this.code = code
  }
}

async function call(url, protocol, key, body, signal, limit = 25000) {
  const headers = { accept: 'application/json' }
  if (body) headers['content-type'] = 'application/json'
  if (protocol === 'anthropic') headers['anthropic-version'] = '2023-06-01'
  if (key) {
    if (protocol === 'anthropic') headers['x-api-key'] = key
    else if (protocol === 'gemini') headers['x-goog-api-key'] = key
    else headers.authorization = 'Bearer ' + key
  }
  const stop = AbortSignal.timeout(limit)
  const requestSignal = signal ? AbortSignal.any([signal, stop]) : stop
  try {
    const reply = await fetch(url, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      headers,
      signal: requestSignal,
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!reply.ok) {
      await reply.body?.cancel()
      throw new ProviderError(reply.status)
    }
    const payload = (await readLimited(reply, body ? 1500000 : 4000000)).toString('utf8')
    try {
      return JSON.parse(payload)
    } catch {
      throw new ProviderError(0, '接口未返回 JSON')
    }
  } catch (e) {
    if (e instanceof ProviderError) throw e
    if (signal?.aborted) throw new ProviderError(0, '请求已取消')
    if (stop.aborted) throw new ProviderError(408)
    throw new ProviderError(0, '连接失败，请检查服务地址')
  }
}
export function modelName(v) {
  const clean = typeof v === 'string' ? v.trim() : ''
  if (!clean || clean.length > 220 || /[\p{Cc}?#]/u.test(clean)) throw Error('请填写模型 ID')
  return clean
}
export async function discover(settings, key = '', signal) {
  const address = endpoint(settings.base)
  let error
  const tried = new Set()
  for (const protocol of protocolOrder(settings)) {
    const url = address[protocol] + '/models'
    const auth = protocol === 'responses' ? 'chat' : protocol
    const route = url + (key ? auth : '')
    if (tried.has(route)) continue
    tried.add(route)
    try {
      const data = await call(url, protocol, key, undefined, signal, 9000)
      const list = Array.isArray(data) ? data : data?.data || data?.models
      if (!Array.isArray(list)) throw new ProviderError(0, '未返回模型列表')
      const models = new Set()
      for (const row of list) {
        if (
          Array.isArray(row?.supportedGenerationMethods) &&
          !row.supportedGenerationMethods.includes('generateContent')
        )
          continue
        const id = typeof row === 'string' ? row : row?.id || row?.name
        try {
          models.add(modelName(id).replace(/^models\//, ''))
        } catch {}
      }
      if (models.size) return [...models].slice(0, 2000)
      throw new ProviderError(0, '暂无模型，可直接填写模型 ID')
    } catch (e) {
      error ||= e
      if (signal?.aborted || [402, 408, 429].includes(e.code) || e.message.startsWith('连接失败'))
        break
    }
  }
  throw error || Error('无法获取模型列表')
}
function shape(protocol, model, system, text, limit) {
  const messages = [{ role: 'user', content: text }]
  switch (protocol) {
    case 'responses':
      return [
        '/responses',
        {
          model,
          instructions: system,
          input: text,
          max_output_tokens: limit,
          store: false,
          stream: false,
        },
        (r) =>
          r.output_text ||
          r.output
            ?.flatMap((x) => x.content || [])
            .map((p) => p.text)
            .filter(Boolean)
            .join('\n'),
      ]
    case 'anthropic':
      return [
        '/messages',
        { model, system, messages, max_tokens: limit, stream: false },
        (r) =>
          r.content
            ?.filter((p) => p.type === 'text')
            .map((p) => p.text)
            .join('\n'),
      ]
    case 'gemini':
      return [
        '/models/' + encodeURIComponent(model.replace(/^models\//, '')) + ':generateContent',
        {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text }] }],
          generationConfig: { maxOutputTokens: limit },
        },
        (r) =>
          r.candidates?.[0]?.content?.parts
            ?.filter((p) => !p.thought)
            .map((p) => p.text)
            .join('\n'),
      ]
    default:
      return [
        '/chat/completions',
        {
          model,
          messages: [{ role: 'system', content: system }, ...messages],
          stream: false,
          ...(/^(?:o[134]|gpt-5)/.test(model)
            ? { max_completion_tokens: limit }
            : { max_tokens: limit }),
        },
        (r) => r.choices?.[0]?.message?.content,
      ]
  }
}

export async function complete(settings, key, system, text, { signal, probe = false } = {}) {
  const { base } = settings,
    model = modelName(settings.model)
  const address = endpoint(base)
  const tested = []
  let error
  for (const protocol of protocolOrder(settings)) {
    const [path, payload, read] = shape(protocol, model, system, text, probe ? 192 : 2304)
    const start = Date.now()
    try {
      const result = await call(
        address[protocol] + path,
        protocol,
        key,
        payload,
        signal,
        probe ? 15000 : 45000,
      )
      const answer = read(result)
      const value = Array.isArray(answer)
        ? answer
            .map((p) => p?.text)
            .filter(Boolean)
            .join('\n')
        : answer
      if (typeof value !== 'string' || !value.trim())
        throw new ProviderError(0, '模型未返回有效文本')
      const elapsed = Date.now() - start
      return {
        protocol,
        elapsed,
        text: value.trim(),
        tested: [...tested, { protocol, ok: true, elapsed }],
      }
    } catch (e) {
      const message = e instanceof ProviderError ? e.message : '响应格式不匹配'
      tested.push({ protocol, ok: false, message })
      error ||= new Error(message)
      if (
        signal?.aborted ||
        [402, 408, 429, 500, 502, 503].includes(e.code) ||
        message.startsWith('连接失败')
      ) {
        error = new Error(message)
        break
      }
    }
  }
  throw Object.assign(error || new Error('没有可用协议'), { tested })
}
