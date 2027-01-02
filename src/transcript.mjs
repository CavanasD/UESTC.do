import { gradeDetails } from './grade-details.mjs'
import { courseworkView } from './coursework.mjs'
import { timetableTerm } from './term-reader.mjs'

// These functions run in the school's isolated browser world. The host supplies
// a fixed operation and a validated term or a lesson from the student's sheet.
function gradeTables(root) {
  const tables = []
  const clean = (value) => value.trim().replace(/\s+/g, ' ').slice(0, 140)
  for (const table of Array.from(root.querySelectorAll('table')).slice(0, 80)) {
    const rows = []
    const spans = new Map()
    const links = []
    for (const tr of Array.from(table.rows).slice(0, 600)) {
      const cells = []
      for (const [col, span] of spans) {
        cells[col] = span.value
        if (--span.left <= 0) spans.delete(col)
      }
      let col = 0
      for (const cell of Array.from(tr.cells).slice(0, 40)) {
        if (col >= 48) break
        const value = clean(cell.textContent)
        for (let i = 0; i < Math.min(40, cell.colSpan); i++) {
          while (cells[col] != null) col++
          if (cell.rowSpan > 1) spans.set(col, { value, left: cell.rowSpan - 1 })
          cells[col++] = value
        }
      }
      rows.push(cells)
      const href = tr
        .querySelector('a[href*="usual-grade-std!usualInfo.action"]')
        ?.getAttribute('href')
      const id = href?.match(
        /^\/eams\/teach\/grade\/usual\/usual-grade-std!usualInfo\.action\?lessonId=(\d{1,15})$/,
      )?.[1]
      links.push(id || '')
    }
    const start = rows.findIndex((row) =>
      row.some((s) => /^课程(?:名称?|中文名)$/.test(s.replace(/\s/g, ''))),
    )
    if (start < 0) continue
    const columns = rows[start].map((s) => s.replace(/\s/g, ''))
    const visible = columns.map(
      (s) =>
        /^(学年学期|学年|学期|开课学期|课程名称?|课程中文名|课程代码|课程号|课序号|课程序号|教学班号|课程类别|课程类型|课程性质|课程属性|课程标记|学分|课程学分|(?:课程)?(?:成绩)?绩点|最终成绩|总评成绩|百分制成绩|最终|总评|成绩|总成绩|补考(?:总评)?成绩|补考总评)$/.test(
          s,
        ) ||
        /^(平时|过程性|平常|期末|期终|考试|卷面)(?:考核|考试)?(?:得分|分数|分|成绩)?(?:比例|占比|权重|百分比|占总评比例|[(（]?(?:占比?|权重)?\d+(?:\.\d+)?[%％][）)]?)?$/.test(
          s,
        ),
    )
    const selected = []
    for (let n = start; n < rows.length; n++) {
      const cells = rows[n]
      if (cells.length !== columns.length || (n > start && cells.every((x) => x === cells[0])))
        continue
      const row = cells.filter((_, i) => visible[i])
      if (links.some(Boolean)) row.push(n === start ? '平时详情编号' : links[n])
      selected.push(row)
    }
    if (selected.length > 1) tables.push(selected)
  }
  return tables
}

async function transcript(operation, key, tables, details, courseworkView, calendar) {
  const origin = 'https://eams.uestc.edu.cn'
  const person = '/eams/teach/grade/course/person'
  const usual = '/eams/teach/grade/usual/usual-grade-std'
  if (
    location.origin !== origin ||
    !location.pathname.startsWith('/eams/') ||
    document.querySelector('input[type=password]') ||
    !document.querySelector(
      '.welcome_bar, a.subMenu[mytitle], a.childMenu[mytitle], #allSemesterScoreForm, #semesterGrade, form#usualIndexForm',
    )
  )
    return null
  const deadline = AbortSignal.timeout(14000)
  async function load(url, body, raw = false) {
    try {
      const response = await fetch(origin + url, {
        mode: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        signal: deadline,
        headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: raw ? '*/*' : 'text/html' },
        ...(body && { method: 'POST', body: new URLSearchParams(body) }),
      })
      if (
        response.status !== 200 ||
        (!raw && !response.headers.get('content-type')?.includes('text/html'))
      )
        return null
      const text = await response.text()
      if (!text || text.length > 3000000) return null
      if (raw) return text
      const template = document.createElement('template')
      template.innerHTML = text
      return template.content.querySelector('input[type=password]') ? null : template.content
    } catch {
      return null
    }
  }
  if (operation === 'detail') {
    if (!/^\d{1,15}$/.test(key)) return null
    const page = await load(usual + '!usualInfo.action?lessonId=' + key)
    return page && details(page)
  }
  if (operation === 'history') {
    const page = document.querySelector('#allSemesterScoreForm') || (await load(person + '.action'))
    const form = page?.querySelector('form#allSemesterForm')
    if (
      !form ||
      form.getAttribute('method')?.toLowerCase() !== 'post' ||
      new URL(form.getAttribute('action'), location.href).href !== origin + person + '.action' ||
      !page.textContent.includes('所有学期成绩')
    )
      return null
    const report = await load(person + '!historyCourseGrade.action?projectType=MAJOR', {})
    return report && { tables: tables(report) }
  }
  if (operation !== 'term' || !/^20\d\d-[123]$/.test(key)) return null

  const rendered = courseworkView(key, calendar, tables)
  if (rendered?.pending) return rendered
  if (rendered?.missing) return { tables: [] }
  if (rendered?.id) {
    const main = await load(person + '!search.action?semesterId=' + rendered.id + '&projectType=')
    return { tables: [...(main ? tables(main) : []), ...rendered.tables] }
  }

  const valid = (value) => /^\d{1,9}$/.test(value)
  const query = '/eams/dataQuery.action'
  const [report, index] = await Promise.all([
    document.querySelector('#allSemesterScoreForm #semesterGrade')
      ? document.querySelector('#allSemesterScoreForm')
      : load(person + '.action'),
    load(usual + '.action'),
  ])
  const selected = (page) => page?.querySelector('form#usualIndexForm [name="semester.id"]')?.value
  const defaultTerm = selected(index)
  const current =
    report &&
    (Array.from(report.querySelectorAll('script'))
      .map(
        (s) => s.textContent.match(/person!search\.action\?semesterId=(\d{1,9})&projectType=/)?.[1],
      )
      .find(Boolean) ||
      report.querySelector('form#semesterForm [name="semester.id"]')?.value)
  async function semesterId(page, value) {
    if (!page) return
    for (const o of page.querySelectorAll('select[name="semester.id"] option')) {
      const m = o.textContent.match(/(20\d\d)\s*[-–]\s*20\d\d(?:学年)?[\s-]*(?:第)?([123一二三])/)
      if (m && m[1] + '-' + (Number(m[2]) || ' 一二三'.indexOf(m[2])) === key && valid(o.value))
        return o.value
    }
    const tagId = page.querySelector('form#semesterForm input[id$="Semester"]')?.id
    if (!/^semesterBar\d+Semester$/.test(tagId) || !valid(value)) return
    // The school returns an object literal. Read only semester records, never evaluate the script.
    const calendar = await load(
      query,
      { tagId, dataType: 'semesterCalendar', value, empty: 'false' },
      true,
    )
    for (const record of calendar?.match(/\{[^{}]{1,1000}\}/g) || []) {
      const year = record.match(/["']?\bschoolYear["']?\s*:\s*["'](20\d\d)-20\d\d["']/)?.[1]
      const term = record.match(/["']?\bname["']?\s*:\s*["']?([123])\b/)?.[1]
      const id = record.match(/["']?\bid["']?\s*:\s*["']?(\d{1,9})\b/)?.[1]
      if (year + '-' + term === key && id) return id
    }
  }
  // EAMS can default the coursework form to next spring while the transcript still shows autumn.
  const term = (await semesterId(index, defaultTerm)) || (await semesterId(report, current))
  const id = term || current || defaultTerm
  if (!valid(id)) return null
  async function coursework() {
    let page = index
    if (valid(defaultTerm) && defaultTerm !== id) {
      const project =
        index.querySelector('#semesterForm [name="project.id"]')?.value ||
        (await load(query, { dataType: 'projectId' }, true))?.trim()
      if (!valid(project)) return null
      page = await load(usual + '.action', { 'project.id': project, 'semester.id': id })
      if (selected(page) !== id) return null
    }
    if (page && !page.querySelector('form#usualIndexForm')) return null
    return load(usual + '!search.action', { 'semester.id': id })
  }
  const [main, parts] = await Promise.all([
    load(person + '!search.action?semesterId=' + id + '&projectType='),
    coursework(),
  ])
  // The host also checks each row's year and semester before saving.
  return { tables: [...(main ? tables(main) : []), ...(parts ? tables(parts) : [])] }
}

function script(op) {
  return (
    '(' +
    transcript.toString() +
    ')(' +
    JSON.stringify(op) +
    ',"__GRADE_KEY__",' +
    gradeTables.toString() +
    ',' +
    (op === 'detail' ? gradeDetails.toString() : 'null') +
    (op === 'term' ? ',' + courseworkView.toString() + ',' + timetableTerm.toString() : '') +
    ').catch(()=>null)'
  )
}
export const transcriptCode = script('history')
export const semesterGradesCode = script('term')
export const gradeDetailCode = script('detail')
