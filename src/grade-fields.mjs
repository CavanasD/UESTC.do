// Preserve the first seven fields used by the change feed. Extra columns belong
// to the encrypted grade sheet, never to the notification or task index.
export function mark(raw) {
  const text = String(raw ?? '').trim()
  return text.length <= 20 &&
    !/^(?:[-—–.·/]+|未录入|未公布|暂无|未发布|null|undefined)$/i.test(text)
    ? text
    : ''
}
export function weight(raw, asFraction = false) {
  const text = String(raw ?? '')
    .normalize('NFKC')
    .replace(/\s/g, '')
  const match = text.match(/(\d+(?:\.\d+)?)%/) || (asFraction && text.match(/^(\d+(?:\.\d+)?)$/))
  if (!match) return
  const n = Number(match[1])
  if (n > 100) return
  return Number((n * (!text.includes('%') && n <= 1 ? 100 : 1)).toFixed(3))
}
const usual = /^(?:平时|平常|过程性|平时考核)(?:成绩|分数|得分|分)?$/
const exam = /^(?:期末(?:考试|考核)?|卷面|考试|期终)(?:成绩|分数|得分|分)?$/
const clean = (s) =>
  s
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/[(\[]?(?:占比?|权重|比例)?[:：]?\d+(?:\.\d+)?%[)\]]?/g, '')
export function isGradeColumn(header) {
  const field = clean(header)
  return (
    /^(?:总评成绩|最终成绩|成绩|总成绩|百分制成绩|最终|总评)$/.test(field) ||
    usual.test(field) ||
    (field !== '考试' && exam.test(field))
  )
}
export function gradeEntry(headers, values, course, semester, code) {
  const columns = headers.map(clean)
  const get = (pattern) => mark(values[columns.findIndex((s) => pattern.test(s))])
  const score = get(/^(最终|最终成绩)$/) || get(/^(总评成绩|总评|成绩|总成绩|百分制成绩)$/)
  const parts = {}
  const courseCode = get(/^(课程代码|课程号)$/)
  const section = get(/^(课序号|课程序号|教学班号)$/)
  if (courseCode) parts.code = courseCode
  if (section) parts.section = section
  for (const [key, pattern, ratio] of [
    ['usual', usual, /^(?:平时|过程性)(?:成绩)?(?:比例|占比|权重|百分比|占总评比例)$/],
    ['final', exam, /^(?:期末(?:考试)?|考试|卷面)(?:成绩)?(?:比例|占比|权重|百分比|占总评比例)$/],
  ]) {
    const col = columns.findIndex((s) => pattern.test(s))
    const cell = mark(values[col])
    const value = mark(clean(cell).replace(/[()]+$/, ''))
    if (value) parts[key] = value
    const percent = weight(headers[col]) ?? weight(cell) ?? weight(get(ratio), true)
    if (percent != null) parts[key + 'Weight'] = percent
  }
  const makeup = get(/^(?:补考总评|补考成绩|补考总评成绩)$/)
  if (makeup) parts.makeup = makeup
  const link = get(/^平时详情编号$/)
  if (/^\d{1,15}$/.test(link)) parts.lesson = link
  return [
    course,
    score,
    [semester, code, course].join('/'),
    semester,
    get(/^(?:学分|课程学分)$/),
    get(/^(?:绩点|课程绩点|成绩绩点|课程成绩绩点)$/),
    get(/^(?:课程类别|课程类型|课程性质|课程属性|课程标记)$/),
    parts,
  ]
}
