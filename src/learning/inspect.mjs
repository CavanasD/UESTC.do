import { courseCard } from './links.mjs'
import { visibleLearning } from './reader.mjs'

// Serialized into the app's isolated world. A list can have an empty new section
// and a separate, collapsed legacy section. Never follow links to an attempt.
export async function inspectLearning(doc, site, read, card, opened = new WeakSet()) {
  const page = read(doc, site, card)
  const { href, origin, pathname, hash } = doc.location
  if (
    site !== '中国大学 MOOC' ||
    page.login ||
    origin !== 'https://www.icourse163.org' ||
    !/^\/spoc\/learn\/[a-zA-Z0-9_]{2,30}-\d{1,16}\/?$/.test(pathname) ||
    !/^#\/learn\/(examlist|testlist)$/.test(hash)
  )
    return page
  const visible = (node) =>
    !!node?.getClientRects().length &&
    node.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) !== false
  const reveal = async (node, ready) => {
    if (
      !visible(node) ||
      ready() ||
      opened.has(node) ||
      doc.location.href !== href ||
      node.closest('a,button,form,[role=button],[role=link]') ||
      node.querySelector('a,button,input')
    )
      return
    opened.add(node)
    node.click()
    for (let n = 0; n < 12 && !ready() && doc.location.href === href; n++)
      await new Promise((resolve) => setTimeout(resolve, 80))
  }
  for (const tip of doc.querySelectorAll('.u-moocbl > .j-tips')) {
    const source = tip.parentElement.nextElementSibling
    if (
      tip.innerText.trim() !== '源课程内容' ||
      !source?.matches('.u-learn-exam-list-page,.u-learn-quiz-list-page,.u-learn-quizHw-list-page')
    )
      continue
    await reveal(tip, () => visible(source))
  }
  const details = []
  const cards = doc.querySelectorAll('.u-quizHwListItem.eaxmListItem,.u-examListItem')
  for (const el of Array.from(cards).slice(0, 60)) {
    if (doc.location.href !== href) return null
    if (!visible(el)) continue
    const header = el.querySelector(':scope > .j-titleBox')
    const title = header?.querySelector(':scope > h4.j-name')
    const ready = () => visible(el.querySelector('.j-detail .infoItem,.j-detail .j-status'))
    if (visible(header?.querySelector('.j-up')) && !el.classList.contains('down') && title)
      await reveal(title, ready)
    // Some accordions close the previous disclosure on opening the next one.
    if (ready()) details.push(...read(doc, site, card, el).rows)
  }
  if (doc.location.href !== href) return null
  const result = read(doc, site, card)
  const seen = new Set(result.rows.map((r) => JSON.stringify(r)))
  for (const row of details) if (!seen.has(JSON.stringify(row))) result.rows.push(row)
  return result
}

export function inspectionScript(site) {
  return (
    '(' +
    inspectLearning.toString() +
    ')(document,' +
    JSON.stringify(site) +
    ',' +
    visibleLearning.toString() +
    ',' +
    courseCard.toString() +
    ',(globalThis.campusOpened ??= new WeakSet()))'
  )
}
