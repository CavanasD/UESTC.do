// The school initializes the grade calendar and its project selection together.
// Let the page load its own list, and wait for both the form and the rows to change.
export function courseworkView(key, calendar, tables) {
  const path = '/eams/teach/grade/usual/usual-grade-std'
  const queue = [document]
  let entry,
    menu = false
  for (let i = 0; i < queue.length; i++) {
    const doc = queue[i]
    if (
      doc.location.origin !== 'https://eams.uestc.edu.cn' ||
      !doc.location.pathname.startsWith('/eams/') ||
      doc.querySelector('input[type=password]')
    )
      continue
    const form = doc.querySelector('form#usualIndexForm')
    const list = doc.getElementById('contentDiv')
    if (form && (form.getClientRects().length || list?.getClientRects().length)) {
      const url = new URL(form.action)
      if (url.origin !== doc.location.origin || url.pathname !== path + '!search.action') continue
      const state = calendar(doc, '', true)
      const grid = list?.querySelector('table')
      const id = form.querySelector('[name="semester.id"]')?.value
      if (!state?.key || !grid || state.pending || !/^\d{1,9}$/.test(id) || state.id !== id)
        return { pending: 'list' }
      if (state.key !== key) {
        if (!state.keys.includes(key)) return { missing: true }
        if (doc.__gradeSwitch === key) return { pending: 'change' }
        if (!calendar(doc, key, true)) return { pending: 'calendar' }
        // The semester bar changes its label immediately. This view also
        // requires the separate "切换学期" button to load the new list.
        const chooser = doc.querySelector('form#semesterForm')
        const button = chooser?.querySelector('input[type="submit"],button[type="submit"]')
        if (button && /^\s*切换(?:学期)?\s*$/.test(button.value || button.textContent)) {
          const action = new URL(chooser.action)
          const next = calendar(doc, '', true)
          if (
            action.origin !== doc.location.origin ||
            action.pathname !== path + '.action' ||
            chooser.method !== 'post' ||
            button.hasAttribute('formaction') ||
            button.form !== chooser ||
            button.disabled ||
            !button.getClientRects().length ||
            next?.key !== key ||
            !/^\d{1,9}$/.test(next.id) ||
            next.id === id
          )
            return { missing: true }
          button.click()
        }
        doc.__gradeSwitch = key
        return { pending: 'change' }
      }
      delete doc.__gradeSwitch
      return { id, tables: tables(list) }
    }
    for (const a of doc.querySelectorAll('a.childMenu[href]')) {
      if (a.origin !== doc.location.origin || a.pathname !== path + '.action') continue
      menu = true
      if (a.getClientRects().length && !a.closest('form,[download]')) entry = a
    }
    if (doc.querySelector('a[mytitle="课程管理"], #semesterGrade, #allSemesterScoreForm'))
      menu = true
    for (const frame of doc.querySelectorAll('iframe,frame')) {
      const child = frame.contentDocument
      if (child && child.location.origin === location.origin && queue.length < 24) queue.push(child)
    }
  }
  if (entry) {
    if (document.__gradeEntry !== entry) {
      document.__gradeEntry = entry
      entry.click()
    }
    return { pending: 'open' }
  }
  if (menu) return { pending: 'menu' }
  return null
}
