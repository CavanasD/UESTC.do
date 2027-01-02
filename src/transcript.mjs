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

function gradeDetails(root) {
  const items = []
  const details = { items }
  const number = (text) => (/^\d{1,3}(?:\.\d{1,4})?$/.test(text) && Number(text) <= 100 ? text : '')
  const textOf = (node) => node.textContent.normalize('NFKC').replace(/\s+/g, ' ').trim()
  const pct = (text) => {
    const m = text?.match(/^(\d{1,3}(?:\.\d{1,4})?)\s*(%)?$/)
    if (!m || !number(m[1])) return
    return Number((+m[1] * (!m[2] && +m[1] <= 1 ? 100 : 1)).toFixed(3))
  }
  for (const table of Array.from(root.querySelectorAll('table')).slice(0, 12)) {
    const rows = Array.from(table.rows)
      .slice(0, 80)
      .map((r) => Array.from(r.cells).slice(0, 20).map(textOf))
    const header = rows.findIndex((r) =>
      r.some((h) => /^(?:成绩|分数|得分|实际得分|平时成绩|项目成绩|原始成绩|考核成绩)$/.test(h)),
    )
    if (header < 0) continue
    const heads = rows[header].map((s) => s.replace(/\s/g, ''))
    const name = heads.findIndex((s) =>
      /^(?:(?:平时|考核|成绩|评分|教学|考评|考察|分项)(?:成绩)?|)(?:项目|项目名|项目名称|项|内容|名称|类型|环节|环节名称|类别|方式|构成|组成)$/.test(
        s,
      ),
    )
    const score = heads.findIndex((s) =>
      /^(?:成绩|分数|得分|实际得分|平时成绩|项目成绩|原始成绩|考核成绩)$/.test(s),
    )
    const ratio = heads.findIndex((s) => /(?:权重|比例|占比|百分比)/.test(s))
    function add(label, raw, weight) {
      if (
        !label ||
        label.length > 36 ||
        !number(raw) ||
        /^(?:总计|小计|合计|总分|序号|备注|学号|姓名|学生|课程|总评)/.test(label)
      )
        return
      if (items.length < 40 && !items.some((item) => item.name === label && item.score === raw))
        items.push({ name: label, score: raw, ...(weight != null ? { weight } : {}) })
    }
    for (const row of rows.slice(header + 1)) {
      if (row.length !== heads.length) continue
      if (name !== -1) add(row[name], row[score], pct(row[ratio]))
      else
        heads.forEach((h, i) => {
          const m = h.match(/^(.{1,30}?)(?:\((\d+(?:\.\d+)?%)\))?$/)
          if (
            m &&
            /作业|出勤|考勤|实验|课堂|测验|小测|讨论|期中|随堂|报告|实践|平时分项|签到/.test(m[1])
          )
            add(m[1], row[i], pct(m[2]))
        })
    }
  }
  root.querySelectorAll('script,style').forEach((n) => n.remove())
  const text = textOf(root).slice(0, 15000)
  for (const m of text.matchAll(
    /(平时|期末|卷面)(?:考试)?(?:成绩)?\s*(?:占(?:总(?:评|成绩|分))?比?|比例|权重|百分比)\s*[:(]?\s*(\d+(?:\.\d+)?\s*%)/g,
  )) {
    const value = pct(m[2])
    if (value != null) details[m[1] === '平时' ? 'usualWeight' : 'finalWeight'] = value
  }
  return details
}

async function transcript(operation, key, tables, details) {
  const origin = 'https://eams.uestc.edu.cn'
  const person = '/eams/teach/grade/course/person'
  const usual = '/eams/teach/grade/usual/usual-grade-std'
  if (
    location.origin !== origin ||
    !location.pathname.startsWith('/eams/') ||
    document.querySelector('input[type=password]') ||
    !document.querySelector(
      '.welcome_bar, a.subMenu[mytitle], a.childMenu[mytitle], #allSemesterScoreForm, #semesterGrade',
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
      if (!response.ok || (!raw && !response.headers.get('content-type')?.includes('text/html')))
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
  const page = document.querySelector('#allSemesterScoreForm') || (await load(person + '.action'))
  if (!page?.querySelector('#semesterGrade')) return null
  if (operation === 'history') {
    const form = page.querySelector('form#allSemesterForm')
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
  // Use the school's calendar to resolve a term. Semester IDs are opaque.
  const current =
    Array.from(page.querySelectorAll('script'))
      .map(
        (s) => s.textContent.match(/person!search\.action\?semesterId=(\d{1,9})&projectType=/)?.[1],
      )
      .find(Boolean) || page.querySelector('form#semesterForm [name="semester.id"]')?.value
  const semester = page.querySelector('form#semesterForm input[id$="Semester"]')
  let id = ''
  const option = Array.from(page.querySelectorAll('select[name="semester.id"] option')).find(
    (o) => {
      const m = o.textContent.match(/(20\d\d)\s*[-–]\s*20\d\d(?:学年)?[\s-]*(?:第)?([123])/)
      return m && m[1] + '-' + m[2] === key
    },
  )
  if (option) id = option.value
  if (
    !id &&
    semester &&
    /^semesterBar\d+Semester$/.test(semester.id) &&
    /^\d{1,9}$/.test(current)
  ) {
    const calendar = await load(
      '/eams/dataQuery.action',
      { tagId: semester.id, dataType: 'semesterCalendar', value: current, empty: 'false' },
      true,
    )
    if (calendar)
      for (const m of calendar.matchAll(
        /["']?id["']?\s*:\s*["']?(\d{1,9})["']?\s*,\s*["']?schoolYear["']?\s*:\s*["'](20\d\d)-20\d\d["']\s*,\s*["']?name["']?\s*:\s*["']?([123])["']?/g,
      )) {
        if (m[2] + '-' + m[3] === key) id = m[1]
      }
  }
  // With a partial calendar, only the default form can be queried. The caller
  // still checks the server's row labels against the requested semester.
  id ||= current
  if (!/^\d{1,9}$/.test(id)) return null
  const [main, coursework] = await Promise.all([
    load(person + '!search.action?semesterId=' + id + '&projectType='),
    load(usual + '!search.action', { 'semester.id': id }),
  ])
  return { tables: [...(main ? tables(main) : []), ...(coursework ? tables(coursework) : [])] }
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
    gradeDetails.toString() +
    ').catch(()=>null)'
  )
}
export const transcriptCode = script('history')
export const semesterGradesCode = script('term')
export const gradeDetailCode = script('detail')
