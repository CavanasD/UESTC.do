// Serialized into the isolated school reader. Only return the published marks and weights.
export function gradeDetails(root) {
  const items = []
  const details = { items }
  root.querySelectorAll('script,style,template,noscript').forEach((n) => n.remove())
  const clean = (s) => s.normalize('NFKC').replace(/\s+/g, ' ').trim()
  const text = (el) => clean(el.textContent)
  const numeric = (s) => /^\d{1,3}(?:\.\d{1,4})?$/.test(s) && Number(s) <= 100
  // Some courses publish a letter or a rating for each assignment. Keep
  // these as display values, independent of the numeric overall mark.
  const published = (s) =>
    numeric(s) ||
    /^(?:[a-z][+−-]?|优(?:秀)?|良(?:好)?|中(?:等)?|差|不?(?:及格|合格|通过)|免考|缺考)$/i.test(s)
  function pct(s) {
    const match = s?.match(/^(\d{1,3}(?:\.\d{1,4})?)\s*(%)?$/)
    if (!match || !numeric(match[1])) return
    const n = Number(match[1])
    return Number((!match[2] && n <= 1 ? n * 100 : n).toFixed(3))
  }
  function add(label, raw, weight) {
    if (!label || !published(raw) || items.length >= 40) return
    const part = label.match(/^(.+?)\s*[\[(](?:占比?|权重|比例)?[: ]*(\d+(?:\.\d+)?\s*%)[)\]]$/)
    const name = part ? part[1].trim() : label
    if (
      name.length > 36 ||
      /^(?:总计|小计|合计|总分|序号|备注|学号|姓名|学生|课程名称|课程代码|课程序号|总评|平时成绩$)/.test(
        name,
      )
    )
      return
    const ratio = weight ?? pct(part?.[2])
    items.push({ name, score: raw, ...(ratio != null && { weight: ratio }) })
  }
  const scoreHeader = /^(?:成绩|分数|得分|实际得分|平时成绩|项目成绩|原始成绩|考核成绩)$/
  const nameHeader =
    /^(?:(?:平时|考核|成绩|评分|教学|考评|考察|分项)(?:成绩)?)?(?:项目|项目名|项目名称|项|内容|名称|类型|环节|环节名称|类别|方式|构成|组成)$/
  const lines = (table) => Array.from(table.rows).slice(0, 80)
  function values(cell) {
    if (!cell) return []
    // EAMS nests a column of labels and a *separate* column of scores in one row.
    // An empty cell still consumes a position. Never zip independently filtered lists.
    const inner = Array.from(cell.querySelectorAll('table')).filter(
      (t) => !t.querySelector('table'),
    )
    if (inner.length) return inner.slice(0, 12).flatMap((t) => lines(t).map(text))
    if (!cell.querySelector('br')) return [text(cell)]
    const copy = cell.cloneNode(true)
    copy.querySelectorAll('br').forEach((b) => b.replaceWith('\n'))
    return copy.textContent.split('\n').map(clean)
  }
  function aligned(names, scores, weights) {
    if (names.length !== scores.length) return
    for (let i = 0; i < names.length; i++)
      add(names[i], scores[i], weights?.length === names.length ? pct(weights[i]) : undefined)
  }
  const tables = Array.from(root.querySelectorAll('table')).slice(0, 60)
  for (const [index, table] of tables.entries()) {
    if (table.parentElement?.closest('table') && table.rows[0]?.cells.length === 1) continue
    const rows = lines(table)
    const header = rows.findIndex((r) =>
      Array.from(r.cells).some(
        (c) => !c.querySelector('table') && scoreHeader.test(text(c).replace(/\s/g, '')),
      ),
    )
    if (header < 0) continue
    const heads = Array.from(rows[header].cells, (c) => text(c).replace(/\s/g, ''))
    const name = heads.findIndex((h) => nameHeader.test(h))
    const score = heads.findIndex((h) => scoreHeader.test(h))
    const ratio = heads.findIndex((h) => /(?:权重|比例|占比|百分比)/.test(h))
    const start = items.length
    for (const row of rows.slice(header + 1)) {
      const cells = Array.from(row.cells)
      // 后续行可以省略带 rowspan 的次数列。
      if (cells.length === heads.length - 1 && /^(次数|序号)$/.test(heads[0])) cells.unshift(null)
      if (cells.length !== heads.length) continue
      if (name !== -1) {
        aligned(values(cells[name]), values(cells[score]), values(cells[ratio]))
      } else {
        heads.forEach((h, i) => {
          if (
            /作业|出勤|考勤|实验|课堂|测验|小测|讨论|期中|随堂|报告|实践|平时分项|签到/.test(h) &&
            cells[i]
          )
            add(h, text(cells[i]))
        })
      }
    }
    // Some templates render the two single-column tables as siblings under a blank grid.
    if (name < 0 || items.length !== start || !heads.includes('次数')) continue
    const columns = []
    for (const other of tables.slice(index + 1, index + 5)) {
      if (other.querySelector('table')) continue
      const records = lines(other)
      if (records.some((r) => r.cells.length !== 1)) break
      const column = records.map(text)
      if (column.some(Boolean)) columns.push(column)
      if (columns.length === 2) break
    }
    if (columns.length === 2 && columns[0].every((x) => !numeric(x))) aligned(...columns)
  }
  for (const m of text(root)
    .slice(0, 15000)
    .matchAll(
      /(平时|期末|卷面)(?:考试)?(?:成绩)?\s*(?:占(?:总(?:评|成绩|分))?比?|比例|权重|百分比)\s*[:(]?\s*(\d+(?:\.\d+)?\s*%)/g,
    )) {
    const value = pct(m[2])
    if (value != null) details[m[1] === '平时' ? 'usualWeight' : 'finalWeight'] = value
  }
  return details
}
