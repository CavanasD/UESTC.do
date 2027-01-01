import { when } from './dates.mjs'
export const examTypes = ['期末考试', '期中考试', '补缓考']
export function normalizeExam(name) {
  const t = (name || '').replace(/\s+/g, '')
  if (/补考|缓考|补缓/.test(t)) return '补缓考'
  if (t.includes('期末')) return '期末考试'
  if (t.includes('期中')) return '期中考试'
  return ''
}
export function examStatus(t, at = when()) {
  if (t.kind !== '考试' || t.state === 'inbox') return ''
  const end = t.examEnd || t.due
  if (t.state === 'archived' || (end && (end.length === 10 ? end < at.slice(0, 10) : end <= at)))
    return '已结束'
  if (t.state === 'done') return '已完成'
  if (!t.due || t.due.length === 10) return '时间待定'
  if (t.due <= at) return '考试中'
  return '待考'
}
