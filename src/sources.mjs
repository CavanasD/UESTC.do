import { load } from 'cheerio'
import ICAL from 'ical.js'
import { createHash } from 'node:crypto'
import { EAMS } from './eams.mjs'
import { extract, parseTime, stamp, when } from './dates.mjs'
import { readLimited } from './component.mjs'
export const schoolFeed = 'https://www.jwc.uestc.edu.cn/tzgg/xsswgg.htm'
export const portals = {
  成电教务: [EAMS, 'eams.uestc.edu.cn', 'idas.uestc.edu.cn'],
  学习通: ['https://i.chaoxing.com/', 'chaoxing.com', 'chaoxing.cn'],
  '中国大学 MOOC': ['https://www.icourse163.org/', 'icourse163.org'],
  雨课堂: ['https://www.yuketang.cn/web', 'yuketang.cn'],
}
export function allowed(url, domains) {
  try {
    const u = new URL(url)
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      domains.some((domain) => u.hostname === domain || u.hostname.endsWith('.' + domain))
    )
  } catch {
    return false
  }
}
export function college(url) {
  return allowed(url, ['uestc.edu.cn'])
}
const hash = (s) => createHash('sha256').update(s).digest('hex')
export function notices(html, url) {
  const $ = load(html),
    rows = new Map()
  $('a[href]').each((i, a) => {
    const el = $(a),
      href = el.attr('href')
    if (!href || !URL.canParse(href, url)) return
    const u = new URL(href, url)
    if (
      !college(u.href) ||
      !/(\/info\/\d+\/|\/content\/|\/\d{4,}[^/]*\.html?$|\/\d{4}\/\d+\/|\/[^/]*\d{3,}\/page\.htm)/i.test(
        u.pathname,
      )
    )
      return
    const title = (el.attr('title') || el.find('p').first().text() || el.text())
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/\s*20\d\d[-./]\d\d[-./]\d\d$/, '')
    if (title.length < 6 || title.length > 180) return
    const published = el
      .closest('li,tr')
      .text()
      .match(/20\d{2}[-./]\d{1,2}[-./]\d{1,2}/)?.[0]
    rows.set(u.href, {
      key: 'web:' + hash(u.href + title),
      title,
      kind: '通知',
      link: u.href,
      notes: published ? '发布于 ' + published : '',
    })
  })
  return [...rows.values()].slice(0, 30)
}
export async function syncFeed(db, name, url, keywords = '') {
  if (!college(url)) throw Error('请填写电子科大官网的 HTTPS 通知列表地址')
  const html = (
    await readLimited(
      await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(12000) }),
      3000000,
    )
  ).toString()
  let rows = notices(html, url)
  if (!rows.length) throw Error('未识别到通知，请检查是否为学院的通知列表页')
  const words = keywords.split(/[，,\s]+/).filter(Boolean)
  if (words.length) rows = rows.filter((r) => words.some((w) => r.title.includes(w)))
  const prev = db.get('feed:' + name)
  const first = !prev || prev.url !== url || prev.keywords !== keywords
  const count = db.ingest(first ? rows.slice(0, 5) : rows, name)
  if (first) for (const r of rows.slice(5)) db.mark(r.key)
  db.set('feed:' + name, { url, keywords, last: Date.now() })
  return count
}
export function calendar(text, now = Date.now()) {
  const cal = new ICAL.Component(ICAL.parse(text)),
    rows = []
  const start = now - 14 * 86400000,
    stop = now + 370 * 86400000
  for (const comp of cal.getAllSubcomponents('vevent')) {
    if (comp.hasProperty('recurrence-id') || comp.getFirstPropertyValue('status') === 'CANCELLED')
      continue
    const event = new ICAL.Event(comp)
    const iter = event.iterator()
    for (let i = 0; i < 3000 && rows.length < 2000; i++) {
      const occurrence = iter.next()
      if (!occurrence) break
      const details = event.getOccurrenceDetails(occurrence)
      const time = details.startDate
      const ms =
        time.zone.tzid === 'floating' ? stamp(time.toString().slice(0, 16)) : time.toJSDate().getTime()
      if (ms > stop) break
      if (ms < start) continue
      const due = time.isDate ? time.toString().slice(0, 10) : when(ms),
        title = details.item.summary || '未命名课程'
      rows.push({
        key: 'ics:' + hash((event.uid || title) + '|' + due),
        title,
        due,
        kind: /考试|期末|期中/.test(title) ? '考试' : '课程',
        place: details.item.location || '',
      })
    }
  }
  return rows
}
export function pageRows(blocks, source) {
  const rows = new Map()
  for (const block of blocks) {
    const line = block.trim().replace(/\s+/g, ' ')
    if (
      line.length < 3 ||
      line.length > 450 ||
      /已完成|已提交|已批阅|已结束|查看成绩|验证码|密码登录/.test(line)
    )
      continue
    const data = extract(line)
    const after = line.split(/截止(?:时间|日期)?[：:]?/).at(-1)
    const time = parseTime(after)
    if (!time.due) time.due = parseTime(line).due
    if (
      !time.due ||
      !/(?:周|星期|明天|今天|后天|今晚|\d{1,2}[月/.\-]\d{1,2})/.test(line) ||
      (!data && source !== '成电教务')
    )
      continue
    const title = (data?.title || line).slice(0, 96)
    const kind = data?.kind || '课程'
    rows.set(title + time.due, {
      title,
      kind,
      notes: line,
      due: time.due,
      link: portals[source][0],
      key: 'portal:' + hash(source + line),
    })
  }
  return [...rows.values()].slice(0, 100)
}
export function gradeChanges(db, rows) {
  const old = db.get('grades')
  const next = { ...old },
    pending = []
  let valid = 0
  for (const [course, score, identity = course] of rows) {
    if (
      !course ||
      !score ||
      course.length > 100 ||
      score.length > 20 ||
      ['-', '未录入', '暂无'].includes(score)
    )
      continue
    valid++
    const k = hash(identity),
      v = hash(identity + '|' + score)
    if (old && old[k] !== v)
      pending.push({
        key: 'grade:' + k + ':' + v,
        title: course + ' · 成绩' + (old[k] ? '有变更' : '已发布'),
        kind: '通知',
        link: portals['成电教务'][0],
      })
    next[k] = v
  }
  if (!valid) throw Error('未识别到课程名称与成绩列')
  const n = db.ingest(pending, '成电教务')
  db.set('grades', next)
  return old ? '发现 ' + n + ' 条成绩变化' : '已建立成绩基线，下次对比时提示变化'
}
