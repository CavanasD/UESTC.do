import { college } from '../links.mjs'
import { presets, computing } from './catalog.mjs'
import { syncFeed } from './feed.mjs'

export class Subscriptions {
  constructor(db, readList, changed, added) {
    Object.assign(this, { db, readList, changed, added })
    this.requests = new Map()
    this.errors = {}
  }
  state() {
    const feeds = this.db.get('feeds', {})
    const checked = Object.fromEntries(
      Object.keys(feeds).map((name) => [name, this.db.get('feed:' + name)?.last]),
    )
    return { feeds, checked, feedErrors: this.errors }
  }
  configure({ name, url, keywords, remove }) {
    if (name !== '学院' && !Object.hasOwn(presets, name)) throw Error('来源无效')
    if (remove) {
      this.requests.get(name)?.abort()
      this.requests.delete(name)
      delete this.errors[name]
      const feeds = this.db.get('feeds', {})
      delete feeds[name]
      this.db.set('feeds', feeds)
      this.changed()
      return
    }
    const link = presets[name] ?? String(url || '').trim()
    if (!college(link) || link.length > 2048) throw Error('请填写电子科大官网的 HTTPS 通知列表地址')
    const words =
      name === '学院'
        ? String(keywords || '')
            .trim()
            .slice(0, 256)
        : ''
    return this.sync(name, { url: link, keywords: words })
  }
  viaBrowser(name) {
    if (!Object.hasOwn(computing, name) || this.closed) throw Error('来源无效')
    this.requests.get(name)?.abort()
    this.requests.delete(name)
    const url = computing[name]
    this.db.set('feeds', {
      ...this.db.get('feeds', {}),
      [name]: { url, keywords: '', browser: true },
    })
    delete this.errors[name]
    this.changed()
    return url
  }
  receive(list, links, active) {
    const name = Object.keys(computing).find((key) => computing[key] === list)
    if (!name || this.closed || !active()) return
    const feed = this.db.get('feeds', {})[name]
    if (
      !feed?.browser ||
      feed.url !== list ||
      !Array.isArray(links) ||
      !links.length ||
      links.length > 60
    )
      return
    if (
      !links.every(
        (r) =>
          r &&
          typeof r.href === 'string' &&
          r.href.length <= 1024 &&
          typeof r.title === 'string' &&
          r.title.length <= 200 &&
          typeof r.text === 'string' &&
          r.text.length <= 10,
      )
    )
      return
    return this.sync(name, feed, () => links, active)
  }
  async sync(name, feed, readList = this.readList, active = () => true) {
    const prior = this.requests.get(name)
    if (prior) throw Error('栏目正在同步')
    const job = new AbortController()
    this.requests.set(name, job)
    try {
      const count = await syncFeed(
        this.db,
        name,
        feed.url,
        feed.keywords,
        () => !this.closed && active(),
        { readList, signal: job.signal, browser: feed.browser },
      )
      if (job.signal.aborted) return
      delete this.errors[name]
      if (count) this.added(count)
      return count
    } catch (e) {
      if (job.signal.aborted) return
      const problem =
        e instanceof TypeError || e.name === 'TimeoutError' ? '暂时无法连接公告网站' : e.message
      this.errors[name] = problem
      throw Error(problem)
    } finally {
      if (this.requests.get(name) === job) this.requests.delete(name)
      if (!job.signal.aborted) this.changed()
    }
  }
  async refresh() {
    for (const name of Object.keys(this.db.get('feeds', {}))) {
      if (this.closed) return
      const current = this.db.get('feeds', {})[name]
      if (current && !current.browser && !this.requests.has(name))
        await this.sync(name, current).catch(() => {})
    }
  }
  close() {
    this.closed = true
    for (const job of this.requests.values()) job.abort()
    this.requests.clear()
  }
}
