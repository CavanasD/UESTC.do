import { digest } from '../keys.mjs'

export function suggestionStamp(task) {
  const fields = [task.title, task.course, task.kind, task.due, task.state, task.minutes]
  if (needsReview(task)) fields.push('review')
  return digest(JSON.stringify(fields))
}
function needsReview(t) {
  return !!(t.change || t.decision?.ambiguous || t.decision?.weekdayConflict)
}
export function sameProposal(a, b) {
  return (
    !!a &&
    !!b &&
    ['id', 'stamp', 'title', 'minutes', 'bucket', 'reason'].every((k) => a[k] === b[k])
  )
}

function checkedText(value, max) {
  if (typeof value !== 'string' || /[\p{Cc}<>{}\[\]]|https?:|@\S+|\d{7,}/iu.test(value)) return ''
  return value.trim().slice(0, max)
}
export function proposals(input, text) {
  const answer = text
    .trim()
    .replace(/^\x60{3}(?:json)?\s*/i, '')
    .replace(/\s*\x60{3}$/, '')
  let data
  try {
    data = JSON.parse(answer)
  } catch {
    throw Error('模型格式不匹配，请重试')
  }
  if (!Array.isArray(data)) throw Error('模型未返回清单')
  const result = new Map()
  for (const row of data) {
    if (!Number.isInteger(row?.index) || !input[row.index] || result.has(row.index)) continue
    const task = input[row.index]
    const title = checkedText(row.title, 48)
    if (!title) continue
    const bucket = needsReview(task)
      ? '核对'
      : ['行动', '参考', '核对'].includes(row.bucket)
        ? row.bucket
        : '核对'
    const minutes = Number.isInteger(row.minutes)
      ? Math.max(15, Math.min(240, 5 * Math.round(row.minutes / 5)))
      : 0
    result.set(row.index, {
      id: task.id,
      title,
      reason: checkedText(row.reason, 24),
      minutes,
      bucket,
      stamp: suggestionStamp(task),
    })
  }
  if (!result.size) throw Error('模型未返回可用建议')
  return [...result.values()]
}
