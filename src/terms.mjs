import { date, dow, shift, stamp } from './dates.mjs'
export const starts = { '2026-1': '2026-08-31', '2026-2': '2027-03-01' }
export const alertMinutes = [-1, 0, 5, 10, 15, 30, 60]
export const periods = [
  '08:30',
  '09:20',
  '10:20',
  '11:10',
  '14:30',
  '15:20',
  '16:20',
  '17:10',
  '19:30',
  '20:20',
  '21:10',
]
export const bells = [
  '09:15',
  '10:05',
  '11:05',
  '11:55',
  '15:15',
  '16:05',
  '17:05',
  '17:55',
  '20:15',
  '21:05',
  '21:55',
]
export function termOf(monday = date()) {
  const y = Number(monday.slice(0, 4)),
    m = Number(monday.slice(5, 7))
  return m >= 8 ? y + '-1' : m === 1 ? y - 1 + '-1' : y - 1 + '-2'
}
export function validTerm(key) {
  return typeof key === 'string' && /^20\d\d-[123]$/.test(key)
}
export function termLabel(key) {
  if (!validTerm(key)) return '当前学期'
  const year = Number(key.slice(0, 4)),
    n = Number(key.slice(-1))
  return year + '–' + (year + 1) + ' 学年 · 第' + ['', '一', '二', '三'][n] + '学期'
}
export function estimatedStart(key) {
  if (!validTerm(key)) throw Error('学期无效')
  if (starts[key]) return starts[key]
  const year = Number(key.slice(0, 4)),
    n = Number(key.slice(-1))
  const first = n === 1 ? year + '-09-01' : year + 1 + (n === 2 ? '-03-01' : '-07-01')
  return shift(first, 1 - dow(first))
}
export function weekOf(first, day = date()) {
  return Math.floor((stamp(day) - stamp(first)) / 604800000) + 1
}
export function validMonday(key, monday) {
  return (
    validTerm(key) &&
    typeof monday === 'string' &&
    /^20\d\d-\d\d-\d\d$/.test(monday) &&
    Number.isFinite(stamp(monday)) &&
    date(stamp(monday)) === monday &&
    dow(monday) === 1 &&
    Math.abs(weekOf(estimatedStart(key), monday) - 1) <= 10
  )
}
