import { campusPageURL, campusTerm } from './campus-links.mjs'

// Shared between the desktop's isolated world and the optional companion.
// Only the dashboard, enrolled courses and homework list have readers.
export function readCampus(doc, pageOf, termOf) {
  const page = { ready: false, course: '', rows: [], courses: [] }
  const href = pageOf(doc.location.href)
  if (!href) return { ...page, issue: 'route' }
  if (!doc.body || doc.readyState === 'loading') return { ...page, issue: 'loading' }
  page.route = href
  const { pathname } = new URL(href)
  const listOf = (url) => {
    const list = pageOf(url, true)
    return list.includes('/course/') ? list : ''
  }
  const all = (root, selector) => Array.from(root?.querySelectorAll(selector) || [])
  // Background WebKit can pause a fade-in at opacity 0. Check layout and
  // visibility, not the current frame of an animation.
  const visible = (el) =>
    !!el?.getClientRects().length && el.checkVisibility?.({ visibilityProperty: true }) !== false
  const text = (el) =>
    visible(el) ? (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ') : ''
  const get = (root, selector) => text(all(root, selector).find(visible))
  if (all(doc, 'input[type=password]').some(visible)) return { ...page, login: true }

  const dates = /20\d\d[年./-]\d{1,2}[月./-]\d{1,2}[日号]?(?:[T\s]*\d{1,2}[:：]\d\d(?::\d\d)?)?/g
  const deadline = (s) => {
    for (const match of s.matchAll(dates)) {
      const before = s.slice(0, match.index)
      const after = s.slice(match.index + match[0].length)
      if (
        /^\s*(?:前提交|前上交|截止|截至|结束|到期)/.test(after) ||
        /(?:截止|截至|到期|结束|交付期限|提交期限)(?:时间|日期)?\s*(?:[:：]|于|至|为)?\s*$/.test(
          before,
        )
      )
        return match[0]
      if (/(?:至|~|～|—|–|--?)\s*$/.test(before) && before.match(dates)) return match[0]
    }
    return ''
  }
  // A countdown can expose its full date on hover. Only inspect the time
  // label in this row, never the notification date or the module title.
  const dueOf = (root, info) => {
    const due = deadline(info)
    if (due) return due
    for (const el of all(
      root,
      '.end-time,.deadline,.due-date,[title*="截止"],[aria-label*="截止"]',
    ).filter(visible)) {
      const description = el.title || el.getAttribute('aria-label') || ''
      const value = deadline(description)
      if (value) return value
      if (el.matches('.end-time,.deadline,.due-date')) {
        const exact = [description, el.getAttribute('datetime'), text(el)]
          .map((v) => v?.match(dates)?.at(-1))
          .find(Boolean)
        if (exact) return exact
      }
    }
    return ''
  }
  const add = (course, title, due, label, list) => {
    if (!title || (!course && !list) || title.length > 120 || !(due || label)) return
    page.rows.push({ course, title, due, label, list, kind: '待办' })
  }
  if (pathname === '/user/courses' || pathname === '/user/index') {
    const home = pathname === '/user/index'
    if (!home)
      page.term =
        all(doc, '.function-bar .multi-select')
          .map((el) => termOf(text(el)))
          .find(Boolean) || ''
    // Recent visits span semesters. Only the enrolment list establishes membership.
    const cards = home ? '.visited-course' : '.semester-list .course'
    for (const el of all(doc, cards).filter(visible).slice(0, 200)) {
      const anchor = el.querySelector(home ? 'a[href]' : '.course-name a[href]')
      const list = listOf(anchor?.href)
      const name = get(el, '.course-name')
      if (!list || !name) continue
      const label = get(el, '.course-academic-year-semester')
      const term = home ? '' : label ? termOf(label) : page.term
      const cycle = get(el, '.course-cycle').match(dates)
      const ends = cycle?.length === 2 ? cycle[1] : ''
      page.courses.push({
        name,
        list,
        term,
        ends,
        closed: !!get(el, '.course-ended,.course-closed'),
      })
    }
    page.ready =
      page.courses.length > 0 ||
      (home
        ? all(doc, '.latest-todo-list,.notification-t-item,.notification-title-wrapper').some(
            visible,
          )
        : visible(doc.querySelector('.teaching-class-header')) &&
          !!get(doc, '.blank-message,.empty-message'))
    if (!page.ready) page.issue = home ? 'dashboard' : page.term ? 'enrolment' : 'catalog'
    if (!home) return page

    const courseLink = (name) => {
      const hits = page.courses.filter((c) => c.name === name)
      return hits.length === 1 ? hits[0].list : ''
    }
    // Publication time is the card header. The due date is in the sentence
    // following the second link. Never use the date of the notification.
    for (const item of all(doc, '.notification-t-item').filter(visible).slice(0, 120)) {
      if (
        !item.querySelector('.font-homework') &&
        !item.matches(
          '.notification-item-homework_expiring_today,.notification-item-homework_opened_for_submission',
        )
      )
        continue
      const links = all(item, 'a.ng-binding')
        .filter(visible)
        .filter((el) => !el.closest('.notification-attachment'))
      if (links.length < 2) continue
      const course = text(links[0]),
        title = text(links[1])
      const summary =
        get(item, '.notification-summary,.notification-estimate-main-content') || text(item)
      const end = summary.lastIndexOf(title)
      const due = end < 0 ? '' : deadline(summary.slice(end + title.length))
      if (due) add(course, title, due, '', listOf(links[0].href) || courseLink(course))
    }
    for (const el of all(
      doc,
      '.latest-todo-list .todo-item,.latest-todo-list .todo,.latest-todo-list li,.latest-todo-list .todo-list-item',
    ).filter(visible)) {
      if (
        !el.querySelector('.font-homework') &&
        !el.matches('.homework,[data-type="homework"]') &&
        !/作业/.test(get(el, '.type,.activity-type'))
      )
        continue
      const course = get(el, '.course-name,.course-title,.course')
      const title = get(el, '.activity-title,.activity-name,.todo-title,.todo-name,.title,.name')
      const due = dueOf(el, text(el))
      add(course, title, due, '待提交', courseLink(course))
    }
    return page
  }

  const list = href
  const toolbar = all(doc, '.course-toolbar.homework').find(visible)
  if (!toolbar) return { ...page, issue: 'toolbar' }
  const course = get(doc, '.course-name-header .course-name,a.course-name')
  page.course = course
  // Some layouts wrap the status and grade in a separate container. Read
  // columns in DOM order up to the end marker or the next assignment.
  const scope = toolbar.closest('.content-under-nav-2') || toolbar.closest('.with-loading') || doc
  const columns = all(scope, '.column').filter(visible)
  const titles = all(scope, '.column .shorten-title').filter(visible)
  const positions = new Map(columns.map((el, i) => [el, i]))
  for (const node of titles.slice(0, 600)) {
    const title = text(node)
    const first = node.closest('.column')
    const cells = []
    const start = positions.get(first)
    if (start === undefined) continue
    for (const el of columns.slice(start + 1, start + 6)) {
      if (el.matches('.end') || el.querySelector('.shorten-title')) break
      if (el.matches('.group-set') || el.querySelector('.column')) continue
      cells.push(text(el))
    }
    const info = text(first).replace(title, '').replace(get(first, '.shorten-module'), '').trim()
    const state = cells[0] || ''
    const submitted = /^(?:已交|已上交|已提交|已补交|迟交|晚交|已缴交|已交作业)/.test(state)
    const scored =
      submitted &&
      /^\d+(?:\.\d+)?(?:\s*分)?(?:\s*[/／]\s*\d+(?:\.\d+)?\s*分?)?$/.test(cells[1] || '')
    const label = [
      /已结束|已截止|已关闭|已过期/.test(info) ? '已结束' : '',
      /已批阅|已评分|已批改|已完成/.test(state) || scored
        ? '已完成'
        : submitted
          ? '已提交'
          : /未交|尚未交|未提交|未上交|未缴交|待提交|去提交/.test(state)
            ? '未提交'
            : '',
      /退回|打回|待修改|需要重交/.test(state) ? '退回' : '',
      /^(?:可补交|去补交|补交中)/.test(state) ? '可补交' : '',
      /进行中|未开始|已开始/.test(info) ? '进行中' : '',
    ]
      .filter(Boolean)
      .join(' ')
    const due = dueOf(first, info)
    add(course, title, due, label, list)
  }
  const blank = all(scope, '.font-homework-blank,.blank-message').some(visible)
  page.ready = titles.length ? page.rows.length === titles.length : blank
  if (!page.ready) page.issue = titles.length ? 'receipt' : columns.length ? 'title' : 'homework'
  return page
}

export const campusScript =
  '(' +
  readCampus.toString() +
  ')(document,' +
  campusPageURL.toString() +
  ',' +
  campusTerm.toString() +
  ')'

// This action runs only on the hidden enrolled-course or homework list.
// Navigation stays on the same list, including during client-side pagination.
function nextPage(pageOf) {
  if (
    !pageOf(location.href) ||
    !/^\/(?:user\/courses|course\/\d+\/homework)\/?$/.test(location.pathname) ||
    document.querySelector('input[type=password]')
  )
    return false
  const next = Array.from(
    document.querySelectorAll('.list-pager .next-page-button a.pager-button'),
  ).filter(
    (el) =>
      el.getClientRects().length && !el.closest('form,.disabled,[disabled],[aria-disabled="true"]'),
  )
  if (next.length !== 1) return false
  const link = next[0].getAttribute('href')
  if (
    link &&
    !['#', '#/', 'javascript:void(0)', 'javascript:void(0);', 'javascript:;'].includes(link)
  )
    return false
  next[0].click()
  return true
}
export const nextCode = '(' + nextPage.toString() + ')(' + campusPageURL.toString() + ')'
