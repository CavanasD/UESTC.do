import { setTimeout as wait } from 'node:timers/promises'
import { campusCourses, campusHome, campusPageURL } from './campus-links.mjs'

// Both browser engines wait for two identical list snapshots after an SPA
// navigation. No login or callback address leaves the browser adapter.
export function campusPages(identity, signal, source) {
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    signal.removeEventListener('abort', close)
    source.close()
  }
  signal.addEventListener('abort', close, { once: true })
  const snapshot = async (url, before, ms) => {
    const end = Date.now() + ms
    let last = '',
      loginSince = 0,
      stable = 0,
      issue = 'loading',
      partial
    while (!closed && Date.now() < end) {
      await wait(340, undefined, { signal })
      const page = await source.capture()
      if (page === 'identity') {
        loginSince ||= Date.now()
        if (Date.now() - loginSince > 3600) return { login: true }
        continue
      }
      loginSince = 0
      if (page === 'pending') continue
      if (!page) return { issue: 'unavailable' }
      if (page.login) return page
      if (page.route && page.route !== url) return { issue: 'route' }
      if (!page.ready) {
        issue = page.issue || 'loading'
        partial = page.rows?.length ? page : null
        last = ''
        continue
      }
      const signature = JSON.stringify(page)
      // A placeholder can briefly show “暂无作业” before the response arrives.
      // Also avoid treating a stale page as the next page of the list.
      stable = last === signature ? stable + 1 : 1
      last = signature
      const empty = !page.rows.length && !page.courses.length
      if (stable >= (empty ? 4 : 2) && before !== signature) return { page, signature }
    }
    if (partial && !last) return { ...partial, ready: true, partial: true }
    return { issue }
  }
  const read = async (url) => {
    if (closed || signal.aborted || !url || campusPageURL(url) !== url) return null
    if (!(await source.load(url)) || signal.aborted) return null
    let value = await snapshot(url, '', 18000)
    if (!value.page) return value
    const out = { ...value.page, rows: [...value.page.rows], courses: [...value.page.courses] }
    if (url === campusHome) return out
    const seen = new Set([value.signature])
    while (!signal.aborted && (await source.next())) {
      if (seen.size >= (url === campusCourses ? 20 : 30)) {
        out.partial = true
        break
      }
      value = await snapshot(url, value.signature, 6500)
      if (value?.login) return value
      if (!value.page || seen.has(value.signature) || value.page.term !== out.term) {
        out.partial = true
        break
      }
      seen.add(value.signature)
      out.rows.push(...value.page.rows)
      out.courses.push(...value.page.courses)
    }
    return out
  }
  return { read: (url) => identity.navigate(() => read(url)), close }
}
