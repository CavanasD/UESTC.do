// Isolated school reader. Only interact with the calendar on the two read-only views.
export function timetableTerm(doc, wanted, coursework = false) {
  const page = doc.location
  if (
    page.origin !== 'https://eams.uestc.edu.cn' ||
    !/^\/eams\//.test(page.pathname) ||
    doc.querySelector('input[type=password]')
  )
    return null
  if (
    coursework
      ? !doc.querySelector('form#usualIndexForm')
      : !doc.querySelector(
          'form[name="courseTableForm"],#manualArrangeCourseTable,#courseTableType',
        ) && !page.pathname.includes('courseTableForStd')
  )
    return null
  const years = Array.from(doc.querySelectorAll('#semesterCalendar_yearTb td[index]')).filter(
    (td) => /^\s*20\d\d\s*[-–]\s*20\d\d\s*$/.test(td.textContent),
  )
  const year = doc.querySelector('#semesterCalendar_year')
  const term = doc.querySelector('#semesterCalendar_term')
  const selected = doc.querySelector('#semesterCalendar_target')
  const select = doc.querySelector('select[name="semester.id"]')
  const label = (s) => {
    const parts = s?.match(/(20\d\d)\s*[-–]\s*20\d\d(?:学年)?[\s-]*(?:第)?([123一二三])/)
    if (!parts) return ''
    return parts[1] + '-' + (Number(parts[2]) || ' 一二三'.indexOf(parts[2]))
  }
  const yearNo = (el) => el?.textContent.trim().slice(0, 4)
  const options = select ? Array.from(select.options).filter((o) => !o.disabled) : []
  const available = options.length
    ? options.map((o) => label(o.textContent)).filter(Boolean)
    : years.flatMap((td) => [yearNo(td) + '-1', yearNo(td) + '-2'])
  const active = select
    ? label(select.selectedOptions[0]?.textContent)
    : label(year?.value + '学年' + term?.value) ||
      label(doc.querySelector('input.calendar-text[title="学年学期"]')?.value)
  const id = selected?.value || select?.value
  if (!wanted) {
    if (coursework)
      return {
        keys: available,
        key: active,
        id,
        pending: !!doc.__previousGradeRow?.isConnected,
      }
    const rendered = Array.from(doc.scripts)
      .map((s) => s.textContent.match(/(?:[?&]|\b)semester\.id=(\d+)(?:[&'"]|$)/)?.[1])
      .filter(Boolean)
      .at(-1)
    return {
      keys: available,
      key: active,
      pending:
        !!doc.__previousCourseTable?.isConnected || !!(rendered && id && String(rendered) !== id),
    }
  }
  if (!/^20\d\d-[123]$/.test(wanted) || !available.includes(wanted)) return false
  if (active === wanted) return true
  if (coursework) doc.__previousGradeRow = doc.querySelector('#contentDiv table tr:last-child')
  else
    doc.__previousCourseTable = doc.querySelector(
      '#manualArrangeCourseTable, #contentDiv table,table[data-timetable]',
    )
  if (select) {
    const next = options.find((o) => label(o.textContent) === wanted)
    if (!next) return false
    select.selectedIndex = next.index
    select.dispatchEvent(new doc.defaultView.Event('change', { bubbles: true }))
    return true
  }
  if (!year || !term || !selected) return false
  const y = years.find((td) => yearNo(td) === wanted.slice(0, 4))
  if (!y) return false
  if (!year.value.startsWith(yearNo(y))) y.click()
  const cell = Array.from(doc.querySelectorAll('#semesterCalendar_termTb td[val]')).find(
    (td) => td.querySelector('span')?.textContent.trim() === wanted.slice(-1),
  )
  if (!cell || !/^\d+$/.test(cell.getAttribute('val'))) return false
  cell.click()
  return true
}
