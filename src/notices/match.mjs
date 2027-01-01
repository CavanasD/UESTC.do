import { courseNameKey } from '../course-name.mjs'
import { normalizeExam } from '../exams.mjs'
import { termOf } from '../terms.mjs'
import { computing } from './catalog.mjs'

// A short course name, a course with a level, and its next level can be
// three different exams. Treat the level as part of the course identifier.
function compact(name) {
  return courseNameKey(name)
    .replace(/[—–－]/g, '-')
    .replace(/\((i{1,3}|iv|v|[一二三四五1-5])\)/g, '$1')
    .replace(/学(?=i{1,3}(?![iv]))/g, '')
}
function mentions(title, name) {
  const full = compact(name)
  const stem = full.split('-')[0]
  for (const variant of new Set([full, stem])) {
    if (variant.length < 3) continue
    let at = title.indexOf(variant)
    while (at !== -1) {
      const rest = title.slice(at + variant.length)
      if (
        /^(?:$|[()、,，:：和及与《》”“\-]|等|课程|期末|期中|补考|缓考|补缓|考试|机考|重修)/.test(
          rest,
        )
      )
        return true
      at = title.indexOf(variant, at + 1)
    }
  }
  return false
}
function noticeTerm(row) {
  const season = row.title.match(/(20\d\d)年?([春秋])/)
  if (season) return season[2] === '秋' ? season[1] + '-1' : Number(season[1]) - 1 + '-2'
  if (row.published) return termOf(row.published)
  return ''
}
function examTerm(t) {
  return t.examTerm && /^20\d\d-[123]$/.test(t.examTerm) ? t.examTerm : termOf(t.examTerm || t.due)
}

export function selectNotices(url, rows, db) {
  if (url === computing.学生科) {
    return rows.filter(
      (row) => !/研究生|博士生|硕士生/.test(row.title) || /本科|本研|推免/.test(row.title),
    )
  }
  if (url !== computing.教务科) return rows
  const cache = db.get('courseCache', {})
  const exams = db.all().filter((t) => t.kind === '考试' && t.source === '成电教务')
  const selected = []
  for (const row of rows) {
    const term = noticeTerm(row)
    const type = normalizeExam(row.title)
    const numbered = /【20\d\d年?[春秋](?:季)?考试\d+】/.test(row.title)
    if (!term || (!numbered && !type)) {
      selected.push(row)
      continue
    }
    const courses = new Set(
      [...(cache[term]?.lessons || []), ...exams.filter((t) => examTerm(t) === term)]
        .map((t) => t.course)
        .filter(Boolean),
    )
    const title = compact(row.title)
    const matches = [...courses].filter((c) => mentions(title, c))
    if (!matches.length && numbered && cache[term]?.lessons.length) continue
    const links = type
      ? matches.map((course) => ({
          course,
          term,
          type,
          link: row.link,
          title: row.title,
          published: row.published,
        }))
      : []
    selected.push({ ...row, course: matches.length === 1 ? matches[0] : '', links })
  }
  return selected
}

// Decorate the current snapshot only. The registrar remains authoritative
// for rooms, seats, times and alarms, even when an announcement changes.
export function linkExamNotices(db, tasks) {
  const feeds = db.get('feeds', {})
  const lists = Object.entries(feeds).filter(([, feed]) => feed.url === computing.教务科)
  for (const [name] of lists) {
    const links = db.get('feed:' + name)?.links || []
    if (!links.length) continue
    const related = new Map()
    for (const t of tasks) {
      if (t.source !== '成电教务' || t.kind !== '考试' || !t.examType || !t.course) continue
      const match = links.find(
        (r) =>
          r.term === examTerm(t) &&
          r.type === t.examType &&
          compact(t.course) === compact(r.course),
      )
      if (!match) continue
      t.examNotice = { title: match.title, link: match.link }
      related.set(match.link, related.has(match.link) ? null : t.id)
    }
    for (const t of tasks) {
      if (t.source === name && t.kind === '通知' && related.get(t.link))
        t.noticeFor = related.get(t.link)
    }
  }
}
