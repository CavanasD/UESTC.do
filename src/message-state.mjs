import { shift, stamp } from './dates.mjs'

// A linked change or a cancellation can still affect an existing task.
// Older change records without an explicit action also need review.
export function canExpireMessage(t) {
  if (t.reviewed || t.organized) return false
  const action = t.decision?.action
  if (action === 'reschedule') return !t.decision.related
  return !t.change && (!action || action === 'add')
}

// Match the native parser's is_past rule when a notice ages in the inbox.
export function expiredMessage(t, now) {
  if (!t.messageId && !t.source?.startsWith('QQ · ')) return false
  if (!t.due || !canExpireMessage(t)) return false
  const day = t.due.slice(0, 10)
  const other = t.decision?.alternateDay
  const extra = other > day ? stamp(other) - stamp(day) : 0
  if (t.due.length === 10) return stamp(shift(day, 1)) + extra <= now
  if (!t.deadlineOnly) {
    if (t.ends) return stamp(t.ends) + extra <= now
    const duration = { 考试: 120, 课程: 95, 日程: 60 }[t.kind]
    if (duration) return stamp(t.due) + extra + duration * 60000 <= now
  }
  return stamp(t.due) + extra < now
}
