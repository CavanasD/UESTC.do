import { load } from 'cheerio'
import { date, shift, stamp } from '../dates.mjs'
import { readLimited } from '../component.mjs'
import { college } from '../links.mjs'
import { digest } from '../engine.mjs'
import { computing, computingLists } from './catalog.mjs'
import { selectNotices } from './match.mjs'

export function notices(html, url) {
  const $ = load(html)
  const links = []
  $('a[href]').each((i, a) => {
    const el = $(a)
    links.push({
      href: el.attr('href'),
      title: el.attr('title') || el.find('p').first().text() || el.text(),
      text: el.closest('li,tr').text(),
    })
  })
  return noticeRows(links, url)
}
export function noticeRows(links, url) {
  const rows = new Map()
  const section = url === computing.教务科 ? '1016' : url === computing.学生科 ? '1017' : ''
  for (const { href, title: label, text } of links) {
    if (!href || !URL.canParse(href, url)) continue
    const u = new URL(href, url)
    if (
      !college(u.href) ||
      u.href.length > 2048 ||
      !/(\/info\/\d+\/|\/content\/|\/\d{4,}[^/]*\.html?$|\/\d{4}\/\d+\/|\/[^/]*\d{3,}\/page\.htm)/i.test(
        u.pathname,
      )
    )
      continue
    if (
      section &&
      (u.origin !== new URL(url).origin ||
        !u.pathname.startsWith('/info/' + section + '/') ||
        !/^\/info\/\d+\/\d+\.htm$/.test(u.pathname))
    )
      continue
    if (section) u.search = ''
    u.hash = ''
    const title = label
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/\s*20\d\d[-./]\d\d[-./]\d\d$/, '')
    if (title.length < 6 || title.length > 180) continue
    const raw = text.match(/20\d{2}[-./]\d{1,2}[-./]\d{1,2}/g)?.at(-1)
    const day = raw
      ?.split(/[-./]/)
      .map((part) => part.padStart(2, '0'))
      .join('-')
    const published = day && Number.isFinite(stamp(day)) && date(stamp(day)) === day ? day : ''
    rows.set(u.href, {
      key: 'web:' + digest(u.href + title),
      title,
      kind: '通知',
      link: u.href,
      published,
      notes: published ? '发布于 ' + published : '',
    })
    if (rows.size >= 30) break
  }
  return [...rows.values()]
}
export async function syncFeed(
  db,
  name,
  url,
  keywords = '',
  active = () => true,
  { readList, signal, browser = false } = {},
) {
  if (!college(url)) throw Error('请填写电子科大官网的 HTTPS 通知列表地址')
  const preset = computingLists.includes(url)
  let rows
  if (preset && readList) {
    const links = await readList(url, signal)
    rows = noticeRows(Array.isArray(links) ? links : [], url)
  } else {
    const html = await readLimited(
      await fetch(url, {
        redirect: 'error',
        signal: AbortSignal.any([AbortSignal.timeout(12000), ...(signal ? [signal] : [])]),
      }),
      3000000,
    )
    rows = notices(html.toString(), url)
  }
  if (signal?.aborted || !active()) return 0
  if (!rows.length)
    throw Error(preset ? '学院列表暂时无法读取' : '未识别到公告，请核对通知列表地址')
  const words = keywords.split(/[，,\s]+/).filter(Boolean)
  if (words.length) rows = rows.filter((r) => words.some((w) => r.title.includes(w)))
  const prev = db.get('feed:' + name)
  const first = !prev || prev.url !== url || prev.keywords !== keywords
  const selected = selectNotices(url, rows, db)
  const cutoff = shift(date(), -14)
  const fresh = first
    ? selected.filter((row) => !preset || !row.published || row.published >= cutoff).slice(0, 5)
    : selected
  const links = selected.flatMap((row) => row.links || [])
  const previous =
    !first && prev.links ? prev.links.filter((a) => !rows.some((b) => b.link === a.link)) : []
  return db.transaction(() => {
    const count = db.ingest(fresh.slice().reverse(), name)
    const feeds = db.get('feeds', {})
    feeds[name] = { url, keywords, ...(browser ? { browser: true } : {}) }
    db.set('feeds', feeds)
    if (first) for (const row of selected) db.mark(row.key)
    db.set('feed:' + name, {
      url,
      keywords,
      last: Date.now(),
      links: [...links, ...previous].slice(0, 64),
    })
    return count
  })
}
