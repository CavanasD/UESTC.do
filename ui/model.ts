import { createContext, useContext } from 'react'
import type { AppTools, Task, AppState, Lesson } from './types'
import { date, when, dow, cn, shift, stamp } from '../src/dates.mjs'
import { isAssignment, importanceOf, importanceNames } from '../src/attention.mjs'

export const Campus = createContext<AppTools>(null)
export const useCampus = () => useContext(Campus)
export const pad = (n: number) => String(n).padStart(2, '0')
export const monthDay = (d: string) =>
  d ? Number(d.slice(5, 7)) + '月' + Number(d.slice(8, 10)) + '日' : ''
export const monthTitle = (d: string) => d.slice(0, 4) + '年' + Number(d.slice(5, 7)) + '月'
export const weekDay = (d: string) => '周' + cn[dow(d.slice(0, 10)) - 1]
export const monday = (d: string) => shift(d, 1 - dow(d))
export const days = (first: string, n = 7) => Array.from({ length: n }, (_, i) => shift(first, i))
export const monthOffset = (d: string, n: number) => {
  const next = new Date(stamp(d.slice(0, 7) + '-01') + 36000000)
  next.setUTCMonth(next.getUTCMonth() + n)
  return next.toISOString().slice(0, 10)
}
export const clock = (d: string) => d?.slice(11, 16) || ''
export const minutesOf = (d: string) => Number(d.slice(11, 13)) * 60 + Number(d.slice(14, 16))
export const atMinutes = (d: string, m: number) => when(stamp(d) + m * 60000)
export const duration = (n: number) =>
  n < 60 ? n + ' 分钟' : Math.floor(n / 60) + ' 小时' + (n % 60 ? ' ' + (n % 60) + ' 分钟' : '')
export function relative(d: string, today = date()) {
  const day = d?.slice(0, 10)
  if (!day) return ''
  return day === today
    ? '今天'
    : day === shift(today, 1)
      ? '明天'
      : day === shift(today, -1)
        ? '昨天'
        : (day.slice(0, 4) !== today.slice(0, 4) ? day.slice(0, 4) + '年' : '') + monthDay(day)
}
export function courseAdvice(end?: string, today = date()) {
  if (!end) return ''
  return relative(end, today) + '结课，' + (end > today ? '建议提前完成' : '请核对提交入口')
}
export const sharedCourseEnd = (ends: (string | undefined)[]) =>
  ends[0] && ends.every((end) => end === ends[0]) ? ends[0] : ''
export const syncTime = (ts: number) =>
  ts ? relative(when(ts)) + ' ' + clock(when(ts)) : '尚未同步'
export const stateOf = (s: AppState, t: Task) => s.plan?.[t.id]?.state || t.state
export const isActive = (s: AppState, t: Task) =>
  ['open', 'late', 'overdue'].includes(stateOf(s, t))
export const isDone = (s: AppState, t: Task) => ['done', 'submitted'].includes(stateOf(s, t))
export const isPast = (s: AppState, t: Task) =>
  ['expired', 'ended', 'cancelled', 'archived'].includes(stateOf(s, t))
export const isCandidate = (t: Task) =>
  ['inbox', 'dismissed'].includes(t.state) || (t.state === 'expired' && t.source?.startsWith('QQ'))
export const confirmed = (t: Task) => ['done', 'submitted', 'cancelled'].includes(t.learning?.state)
export const labels: Record<string, string> = {
  open: '待完成',
  overdue: '逾期',
  done: '已完成',
  submitted: '已提交',
  archived: '已结束',
  ended: '已结束',
  cancelled: '已取消',
  expired: '已截止',
  late: '可补交',
  dismissed: '已忽略',
  inbox: '待确认',
}
export const isFixed = (t: Partial<Task>) =>
  !t.deadlineOnly && (['课程', '日程', '考试'].includes(t.kind) || !!t.ends)
export const endOf = (t: Partial<Task>) =>
  t.examEnd ||
  t.ends ||
  (t.due?.length === 16
    ? when(
        stamp(t.due) +
          (t.kind === '考试' ? 120 : t.kind === '课程' ? 95 : t.kind === '日程' ? 60 : 25) * 60000,
      )
    : '')
export const timeSpan = (t: Partial<Task>) =>
  [clock(t.due), isFixed(t) && clock(endOf(t))].filter(Boolean).join('–')
export function examRules(t: Partial<Task>) {
  if (!t.learning) return ''
  const { limitMinutes, singleAttempt } = t.learning
  return [limitMinutes && '限时 ' + limitMinutes + ' 分钟', singleAttempt && '仅 1 次作答']
    .filter(Boolean)
    .join(' · ')
}
export const displayKind = (t: Task) =>
  isAssignment(t) ? '作业' : t.deadlineOnly && t.kind === '考试' ? '线上考试' : t.examType || t.kind
export const shortTitle = (t: Task) =>
  t.title.replace(/\s*·\s*(期末考试|期中考试|考试|补缓考)$/, '')
export const examLabel = (t: Task) =>
  displayKind(t).replace('期末考试', '期末').replace('期中考试', '期中')
export function eventTitle(t: Task) {
  if (t.parentId) return t.title.replace(/^专注\s*·\s*/, '')
  const base = shortTitle(t)
  if (t.kind !== '考试' || /期[末中]|考试|补缓考/.test(base)) return base
  return examLabel(t) + ' · ' + base
}
// A small, consistent palette across the week, month, agenda and mini calendar.
export function calendarMark(s: AppState, t: Task) {
  if (isDone(s, t)) return ' past complete'
  if (stateOf(s, t) === 'expired') return ' past expired'
  return isPast(s, t) ? ' past' : ''
}
export function calendarTint(t: Task) {
  if (t.kind === '课程') return 'blue'
  if (t.kind === '考试') return 'rose'
  if (t.kind === '日程') return 'aqua'
  return 'amber'
}
export const publicationDate = (t: Task) =>
  t.kind === '通知' && ['教务科', '学生科', '学院', '教务处'].includes(t.source)
    ? t.notes?.match(/^发布于 (20\d\d-\d\d-\d\d)$/)?.[1]
    : ''
export const origin = (t: Task) =>
  t.source?.replace('中国大学 MOOC', '慕课').replace('QQ · ', '') || ''
const natural = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
export const ordered = (a: Task, b: Task) =>
  (a.due || 'z').localeCompare(b.due || 'z') ||
  natural.compare(a.course || '', b.course || '') ||
  (a.sequence ?? Infinity) - (b.sequence ?? Infinity) ||
  natural.compare(a.title, b.title) ||
  b.created - a.created
export function rank(s: AppState, a: Task, b: Task) {
  return (s.plan?.[b.id]?.priority || 0) - (s.plan?.[a.id]?.priority || 0) || ordered(a, b)
}
export function groupBy<T>(data: T[], key: (t: T) => string) {
  const map = new Map<string, T[]>()
  for (const item of data) {
    const k = key(item)
    if (!map.has(k)) map.set(k, [])
    map.get(k).push(item)
  }
  return Array.from(map.entries())
}
export function matches(t: Task, query: string) {
  const normalize = (str: string) => str.normalize('NFKC').toLowerCase()
  const label = normalize(
    [
      t.title,
      t.course,
      t.place,
      t.seat && '座位 ' + t.seat,
      displayKind(t),
      importanceNames[importanceOf(t)],
      t.notes,
      t.kind,
      t.examType,
      t.due,
      t.source,
      labels[t.state],
    ].join(' '),
  )
  return normalize(query.trim())
    .split(/\s+/)
    .every((w) => label.includes(w))
}
export const palette = ['blue', 'aqua', 'lilac', 'amber', 'iris', 'green']
export function tint(t: Partial<Task>) {
  if (t.kind === '考试') return 'rose'
  if (t.kind === '日程') return 'aqua'
  if (t.kind === '选课') return 'amber'
  if (t.kind === '通知') return 'lilac'
  if (t.kind === '课程')
    return palette[
      Array.from(t.course || t.title || '').reduce((v, c) => v + c.charCodeAt(0), 0) %
        palette.length
    ]
  return t.important ? 'amber' : 'blue'
}
export const asClass = (lesson: Lesson, key: string): Task => ({
  ...lesson,
  kind: '课程',
  source: '成电教务',
  id: 'class:' + key + ':' + lesson.identity,
  state: 'open',
  created: 0,
  courseTerm: key,
  virtual: true,
  reminders: [],
  notes: '',
  link: '',
})
export const sameSlot = (t: Partial<Task>) => [t.course || t.title, t.due].join('|')
export const shortcut = (mac: boolean) => (mac ? '⌘' : 'Ctrl ')
export const errorText = (e: any) =>
  String(e?.message || '操作失败')
    .split('Error: ')
    .at(-1)
    .slice(0, 160)
export function retime(t: Task, due: string) {
  const old = t.examEnd || t.ends
  const ends =
    old && due.length === 16 && t.due.length === 16
      ? when(stamp(old) + stamp(due) - stamp(t.due))
      : ''
  return { ...t, due, ends, examEnd: '' }
}
