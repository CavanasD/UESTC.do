import { courseList } from '../src/learning/links.mjs'
import { syncOrigin, siteOf } from '../src/learning/sites.mjs'

import { computingLists } from '../src/notices/catalog.mjs'

const storage = chrome.storage.local
const init = storage.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
async function post(path, body, grant) {
  const response = await fetch(syncOrigin + path, {
    method: 'POST',
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
    headers: {
      'Content-Type': 'application/json',
      ...(grant ? { Authorization: 'Bearer ' + grant } : {}),
    },
    body: JSON.stringify(body),
  })
  if (!response.ok) return null
  return response.json()
}
async function handle(message, sender) {
  await init
  const local = sender.url === chrome.runtime.getURL('popup.html')
  if (local && message.type === 'pair') {
    if (!/^\d{8}$/.test(message.code)) return { error: '请输入八位配对码' }
    const data = await post('/pair', { code: message.code })
    if (!data?.grant) return { error: '请重新生成配对码' }
    await storage.set({ grant: data.grant, last: null })
    return { ok: true }
  }
  if (local && message.type === 'stop') {
    const { grant } = await storage.get('grant')
    if (grant) await post('/unpair', {}, grant).catch(() => {})
    await storage.clear()
    return { ok: true }
  }
  if (!sender.tab) return {}
  if (message.type === 'paired' && !sender.frameId && siteOf(sender.url) === '中国大学 MOOC')
    return { ok: !!(await storage.get('grant')).grant }
  if (message.type === 'notices' && !sender.frameId && computingLists.includes(sender.url)) {
    const { grant } = await storage.get('grant')
    if (!grant) return {}
    const result = await post('/notices', { list: sender.url, links: message.links }, grant)
    if (result)
      await storage.set({ last: { site: '学院公告', count: result.count, at: Date.now() } })
    return { ok: !!result }
  }
  if (!['page', 'login'].includes(message.type)) return {}
  const site = siteOf(sender.url)
  if (!site) return {}
  const { grant } = await storage.get('grant')
  if (!grant) return {}
  if (message.type === 'login') {
    if (sender.frameId && !(site === '学习通' && siteOf(sender.tab.url) === site)) return {}
    const status = await post('/learning', { site, login: true }, grant)
    return { ok: !!status?.login }
  }
  const { rows, course, courses } = message.page
  const top =
    sender.frameId && site === '学习通'
      ? sender.tab.title?.replace(/^(个人空间|课程|作业|考试|学习通)$/, '')
      : ''
  const list =
    courseList(site, sender.url) || (sender.frameId && courseList(site, sender.tab.url)) || ''
  const result = await post(
    '/learning',
    { site, course: top || course, list, rows, courses },
    grant,
  )
  if (!result) return {}
  await storage.set({ last: { site, count: result.count, at: Date.now() } })
  return { ok: true }
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  handle(message, sender)
    .then(reply)
    .catch(() => reply({ error: '请先打开 UESTC.do' }))
  return true
})
