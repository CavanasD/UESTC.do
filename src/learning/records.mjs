import { digest } from '../keys.mjs'
import { date, parseTime, stamp, when } from '../dates.mjs'
import { termOf, validTerm } from '../terms.mjs'
import { campusMooc } from './campus-links.mjs'
import { courseNameKey } from '../course-name.mjs'

import { courseList, preferredList } from './links.mjs'
import { sites } from './sites.mjs'
const clean = (txt, n = 120) =>
  typeof txt === 'string'
    ? txt
        .replace(/[\p{Cc}\u200b-\u200f]/gu, ' ')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, n)
    : ''
const normalized = (text) => text.normalize('NFKC').replace(/\s/g, '').toLowerCase()
// A campus SPOC and its public MOOC can mirror the same assessment. Only
// match a full title and timestamp; keep section, level and source separate.
export function mirrorKey(site, { course, kind, title, due }) {
  if (site !== '中国大学 MOOC' || !course || due?.length !== 16) return ''
  const stem = courseNameKey(course)
  if (stem.length < 3) return ''
  return digest([stem, normalized(title), kind, due].join('|'))
}
const validTitle = (title) =>
  title.length >= 2 &&
  !/(?:验证码|密码登录|https?:\/\/|^暂无|^查看答案|^全部$|^截止时间|^前往测验|^请在截止时间)/.test(
    title,
  )
const timePattern =
  /(?:20\d\d[年./-])?\d{1,2}[月./-]\d{1,2}[日号]?(?:[T\s]*(?:周[一二三四五六日]\s*)?\d{1,2}[:：]\d\d(?::\d\d)?)?/
function deadline(value, now) {
  const raw = clean(value, 45)
  if (!raw) return ''
  if (
    /^20\d\d-\d\d-\d\d(?:T\d\d:\d\d)?$/.test(raw) &&
    Number.isFinite(stamp(raw)) &&
    when(stamp(raw)).startsWith(raw)
  )
    return raw
  const matched = raw.match(timePattern)?.[0]
  if (!matched) return ''
  // During winter finals, yearless December deadlines are normally last month.
  const time = matched.replace('T', ' ')
  const due = parseTime(time, now).due || ''
  if (due && !/^20\d\d[年./-]/.test(time) && stamp(due) > now + 183 * 86400000)
    return parseTime(Number(due.slice(0, 4)) - 1 + '-' + time, now).due || ''
  return due
}
export function courseKey(site, course, term, list) {
  const id = site === campusMooc ? courseList(site, list) : ''
  return digest([site, id || normalized(course), term].join('|'))
}
export function occurrenceKey(series, due) {
  return 'study:' + digest([series, due].join('|'))
}
export function learningPage(site, input, now = Date.now()) {
  if (!Object.hasOwn(sites, site)) throw Error('未知学习平台')
  const rows = new Map(),
    courses = new Map()
  const fallback = clean(input?.course, 80)
  const list = courseList(site, input?.list)
  for (const c of Array.isArray(input?.courses) ? input.courses.slice(0, 200) : []) {
    const name = clean(c?.name, 80)
    if (!validTitle(name)) continue
    const ends = deadline(c.ends, now).slice(0, 10)
    const good =
      Number.isSafeInteger(c.done) &&
      Number.isSafeInteger(c.total) &&
      c.total > 0 &&
      c.total <= 100000 &&
      c.done >= 0 &&
      c.done <= c.total
    const list = courseList(site, c.list)
    if (!good && !ends && !list) continue
    const schoolYear = name.match(/^(20\d\d)-20\d\d-([123])学期/)
    if (site === campusMooc && (!validTerm(c.term) || !list)) continue
    const term =
      site === campusMooc
        ? c.term
        : schoolYear
          ? schoolYear[1] + '-' + schoolYear[2]
          : termOf(ends || date(now))
    const key = courseKey(site, name, term, list)
    courses.set(key, {
      name,
      term,
      list,
      done: good ? c.done : null,
      total: good ? c.total : null,
      ends,
      closed: c.closed === true || !!(ends && ends < date(now)),
    })
  }
  const mirrors = new Map(),
    dates = new Map(),
    entries = []
  for (const x of Array.isArray(input?.rows) ? input.rows.slice(0, 600) : []) {
    const title = clean(x?.title)
    if (!validTitle(title)) continue
    const label = clean(x.label)
    const course = clean(x.course, 80) || fallback
    const due = deadline(x.due, now)
    // Keep the platform category for stable IDs when an old exam list is
    // re-read. The list supplies a submission deadline, not an exam sitting.
    const sourceKind = x.kind === '考试' ? '考试' : '待办'
    const limitMinutes =
      Number.isInteger(x.limitMinutes) && x.limitMinutes >= 1 && x.limitMinutes <= 480
        ? x.limitMinutes
        : undefined
    const singleAttempt = x.singleAttempt === true || undefined
    const summaryOnly = !!(x.summaryOnly === true && (limitMinutes || singleAttempt))
    if (!due && !label && !summaryOnly) continue
    const link = courseList(site, x.list) || list
    if (site === campusMooc && (!validTerm(x.term) || !link)) continue
    const term = site === campusMooc ? x.term : termOf(due || date(now))
    const section = site === campusMooc ? term + '|' + link : normalized(course)
    const identity = digest([site, section, normalized(title), sourceKind].join('|'))
    const mirror = mirrorKey(site, { course, title, kind: sourceKind, due })
    const series = mirrors.get(mirror) || 'study:' + digest([identity, term].join('|'))
    if (mirror) mirrors.set(mirror, series)
    if (!dates.has(series)) dates.set(series, new Set())
    if (due) dates.get(series).add(due)
    entries.push({
      series,
      identity,
      mirror,
      kind: '待办',
      sourceKind,
      summaryOnly,
      limitMinutes,
      singleAttempt,
      course,
      title,
      term,
      due,
      label,
      link,
    })
  }
  // Repeated titles on one page are distinct assignments. Undated receipts
  // can be attached only if the visible list has one unambiguous occurrence.
  for (const entry of entries) {
    const { series, due } = entry
    const repeated = dates.get(series).size > 1
    if (repeated && !due) continue
    const key = repeated ? occurrenceKey(series, due) : series
    const previous = rows.get(key)
    rows.set(key, {
      ...entry,
      key,
      identity: previous?.identity || entry.identity,
      mirror: entry.mirror || previous?.mirror || '',
      summaryOnly: entry.summaryOnly && (!previous || previous.summaryOnly),
      limitMinutes: entry.limitMinutes || previous?.limitMinutes,
      singleAttempt: entry.singleAttempt || previous?.singleAttempt,
      course: previous?.course || entry.course,
      title: previous?.title || entry.title,
      link: preferredList(site, previous?.link, entry.link) || sites[site][0],
      due: due || previous?.due || '',
      label: [previous?.label, entry.label].filter(Boolean).join('\n').slice(0, 300),
    })
  }
  return { rows: [...rows.values()], courses: Object.fromEntries(courses) }
}

// Compact text lists from older pages, separate from the structured card reader.
export function pageRows(blocks, site, now = Date.now()) {
  const rows = []
  for (const block of blocks) {
    const s = clean(block, 451)
    if (s.length > 450 || !/(?:作业|测验|考试|报告|试卷|任务|测试|答辩)/.test(s)) continue
    const label =
      s
        .match(
          /已(?:提交|完成|过期|结束|交卷|批阅|批改|截止|退回|取消)|待批阅|可补交|未(?:完成|提交)|进行中|重新开放/g,
        )
        ?.join(' ') || ''
    const part = s.split(/(?:截止|截至|结束)(?:时间|日期)?[:：]?/).at(-1)
    const due = deadline(part, now)
    const title = s
      .split(/(?:提交)?(?:截止|截至|结束)(?:时间|日期)?[:：]?/)[0]
      .split(timePattern)[0]
      .replace(
        /已(?:提交|完成|过期|结束|交卷|批阅|批改|退回|取消)|待批阅|可补交|未(?:完成|提交)|进行中|重新开放/g,
        '',
      )
      .trim()
    if (!title || (!due && !label)) continue
    rows.push({ title, due, label, kind: /考试|试卷/.test(title) ? '考试' : '待办' })
  }
  return learningPage(site, { rows }, now).rows
}
