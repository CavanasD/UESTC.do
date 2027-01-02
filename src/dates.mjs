import { isAssignment } from './attention.mjs'

const day = 86400000
export function when(ms = Date.now()) {
  return new Date(ms + 8 * 3600000).toISOString().slice(0, 16)
}
export function stamp(value) {
  return Date.parse(value + (value.length === 10 ? 'T00:00' : '') + '+08:00')
}
export function date(ms = Date.now()) {
  return when(ms).slice(0, 10)
}
export function shift(d, n) {
  return date(stamp(d) + n * day)
}
export function dow(d) {
  return new Date(d + 'T00:00Z').getUTCDay() || 7
}
export const cn = '一二三四五六日'
const pad = (n) => String(n).padStart(2, '0')
function digits(a) {
  if (/^\d+$/.test(a)) return Number(a)
  if (a.includes('十')) {
    const [b, c] = a.split('十')
    return (b ? digits(b) : 1) * 10 + (c ? digits(c) : 0)
  }
  return '零一二三四五六七八九'.indexOf(a.replace('两', '二'))
}
export function parseTime(text, at = Date.now()) {
  const t = text.replaceAll('：', ':').replace(/\s+/g, ' ')
  const start = date(at)
  let d = start,
    found = false
  const dt = t.match(/(?<![\d:])(?:(20\d\d)[年./-])?(\d{1,2})[月./-](\d{1,2})[日号]?(?![\d:周节])/)
  const week = t.match(/(本|这|下下|下)?(?:周|星期|礼拜)([一二三四五六日天])/)
  const offset = ['大后天', '后天', '明天', '明晚', '明早', '今天', '今晚', '今早'].find((s) =>
    t.includes(s),
  )
  if (dt) {
    let y = Number(dt[1] || start.slice(0, 4))
    const suffix = '-' + pad(dt[2]) + '-' + pad(dt[3])
    d = y + suffix
    if (!dt[1] && stamp(d) < stamp(start) - 180 * day) d = y + 1 + suffix
    if (!Number.isFinite(stamp(d)) || date(stamp(d)) !== d) return {}
    found = true
  } else if (offset) {
    d = shift(
      d,
      offset.startsWith('大') ? 3 : offset.startsWith('后') ? 2 : offset.startsWith('明') ? 1 : 0,
    )
    found = true
  } else if (week) {
    const n = cn.indexOf(week[2].replace('天', '日')) + 1 - dow(start)
    d = shift(d, n + (week[1] === '下下' ? 14 : week[1] === '下' || (!week[1] && n < 0) ? 7 : 0))
    found = true
  }
  const time = t.match(
    /(凌晨|晚上?|下午|中午|上午|早上?)?\s*(\d{1,2}|[一二两三四五六七八九十]{1,3})(?:点|时(?!间)|:)(半|\d{1,2}|[一二三四五六七八九十]{1,3})?/,
  )
  if (!time) return found ? { due: d } : {}
  if (!found && !/今天|明天|今晚|即日/.test(t) && /\d+[-~至]\d+周/.test(t)) return {}
  let h = digits(time[2]),
    m = time[3] === '半' ? 30 : digits(time[3] || '0')
  if (/晚|下午|中午/.test(time[1] || '') && h < 12) h += 12
  if (h === 24 && m === 0) {
    h = 0
    d = shift(d, 1)
  }
  if (h < 0 || h > 23 || m < 0 || m > 59) return {}
  return { due: d + 'T' + pad(h) + ':' + pad(m) }
}
export function extract(text, at = Date.now()) {
  const raw = text.trim().replace(/^(@全体成员|@所有人|通知)[\s，,:：]*/, '')
  const change = /延期|推迟|改到|延至|提前至|改为|顺延|调整为|更改为|取消/.test(raw)
  if (
    !change &&
    !/请.{0,16}(填|交|参加|完成|报名|查收)|截止|提交|上交|作业|测验|考试|报名|填报|选课|评教|调课|停课|收集表|实验报告|签到|答辩|互评/.test(
      raw,
    )
  )
    return null
  const parts = raw.split(/延期到?|推迟到?|延至|改为|改到|提前至|调整为|顺延至/)
  const { due } = parseTime(parts.at(-1), at)
  const kind = /考试|期末考|补考/.test(raw)
    ? '考试'
    : /选课|补选/.test(raw)
      ? '选课'
      : /调课|停课/.test(raw)
        ? '课程'
        : '待办'
  const title =
    raw
      .split(/[。\n！]/)[0]
      .replace(/^(请|麻烦)?(大家|同学们)(请)?/, '')
      .slice(0, 58) || '新通知'
  return {
    title,
    kind,
    due: due || '',
    change,
    notes: text.slice(0, 1200),
    link: raw.match(/https:\/\/[^\s，。；！？、）]+/)?.[0] || '',
  }
}
// A ten-minute snooze must leave time to act on a fixed start or online deadline.
export function canSnooze(task, now = Date.now()) {
  if (task.state !== 'open') return false
  if (
    !task.due ||
    (!task.deadlineOnly && !isAssignment(task) && !['课程', '日程', '考试'].includes(task.kind))
  )
    return true
  const until = task.due.length === 10 ? task.due + 'T23:59' : task.due
  return stamp(until) - now > 600000
}

export const defaults = {
  待办: [1440, 120],
  课程: [15],
  日程: [10],
  考试: [10080, 1440, 90],
  选课: [1440, 10, 0],
  通知: [],
}
