// EAMS exposes the transcript as the “所有学期成绩” view of 我的成绩.
// Keep both requests in the school's browser. Only projected grade rows
// cross into the app. A different version can still use the live toolbar.
async function transcript() {
  const base = '/eams/teach/grade/course/person'
  const origin = 'https://eams.uestc.edu.cn'
  if (
    location.origin !== origin ||
    !location.pathname.startsWith('/eams/') ||
    document.querySelector('input[type=password]') ||
    !document.querySelector(
      '.welcome_bar, a.subMenu[mytitle], a.childMenu[mytitle], #allSemesterScoreForm',
    )
  )
    return null
  const load = async (url, method) => {
    const response = await fetch(origin + url, {
      method,
      mode: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(5200),
      headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'text/html' },
      ...(method === 'POST' && { body: new URLSearchParams() }),
    })
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return null
    const text = await response.text()
    if (!text || text.length > 3_000_000) return null
    const template = document.createElement('template')
    template.innerHTML = text
    return template.content
  }
  const current =
    document.querySelector('#allSemesterScoreForm') || (await load(base + '.action', 'GET'))
  const form = current?.querySelector('form#allSemesterForm')
  if (
    !form ||
    form.getAttribute('method')?.toLowerCase() !== 'post' ||
    new URL(form.getAttribute('action'), location.href).href !== origin + base + '.action' ||
    !current.querySelector('#semesterGrade') ||
    !current.textContent.includes('所有学期成绩')
  )
    return null
  const report = await load(base + '!historyCourseGrade.action?projectType=MAJOR', 'POST')
  if (!report || report.querySelector('input[type=password]')) return null
  const tables = []
  for (const table of Array.from(report.querySelectorAll('table')).slice(0, 80)) {
    const rows = []
    const spans = new Map()
    for (const row of Array.from(table.rows).slice(0, 600)) {
      const cells = []
      for (const [col, span] of spans) {
        cells[col] = span.value
        if (--span.left <= 0) spans.delete(col)
      }
      let col = 0
      for (const cell of Array.from(row.cells).slice(0, 40)) {
        while (cells[col] != null) col++
        const value = cell.textContent.trim().replace(/\s+/g, ' ').slice(0, 180)
        if (cell.rowSpan > 1) spans.set(col, { value, left: cell.rowSpan - 1 })
        cells[col++] = value
      }
      rows.push(cells)
    }
    const header = rows.findIndex((cells) =>
      cells.some((s) => /^课程(?:名称?|中文名)$/.test(s.replace(/\s/g, ''))),
    )
    if (header < 0) continue
    const columns = rows[header].map((s) => s.replace(/\s/g, ''))
    const visible = columns.map((s) =>
      /^(学年学期|学年|学期|开课学期|课程名称?|课程中文名|课程代码|课程号|课序号|课程序号|教学班号|课程类别|课程类型|课程性质|课程属性|课程标记|学分|课程学分|绩点|课程绩点|最终成绩|总评成绩|百分制成绩|最终|总评|成绩|总成绩)$/.test(
        s,
      ),
    )
    const selected = rows
      .slice(header)
      .filter((row) => row.length === columns.length)
      .map((row) => row.filter((_, i) => visible[i]))
    if (selected.length > 1) tables.push(selected)
  }
  return { tables }
}
export const transcriptCode = '(' + transcript.toString() + ')().catch(() => null)'
