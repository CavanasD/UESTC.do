import { courseCard } from '../src/learning/links.mjs'
import { visibleLearning } from '../src/learning/reader.mjs'
import { inspectLearning } from '../src/learning/inspect.mjs'
import { siteOf } from '../src/learning/sites.mjs'
import { campusPageURL, campusMooc, campusTerm } from '../src/learning/campus-links.mjs'
import { readCampus } from '../src/learning/campus-reader.mjs'

import { computingLists } from '../src/notices/catalog.mjs'
import { visibleLinks } from '../src/notices/reader.mjs'

const publicList = window.top === window && computingLists.includes(location.href)
const site = siteOf(location.href)
const opened = new WeakSet()
let last = '',
  running = false,
  timer
async function deliver() {
  if ((!site && !publicList) || document.hidden || running || !chrome.runtime?.id) return
  running = true
  try {
    if (publicList) {
      const links = visibleLinks()
      if (!links.length) return
      const signature = JSON.stringify(links)
      if (signature === last) return
      const ack = await chrome.runtime.sendMessage({ type: 'notices', links })
      if (ack?.ok) last = signature
      return
    }
    const start = location.href
    const legacy =
      site === '中国大学 MOOC' &&
      window.top === window &&
      /^#\/learn\/(examlist|testlist)$/.test(location.hash)
    if (legacy && !(await chrome.runtime.sendMessage({ type: 'paired' }))?.ok) return
    const page =
      site === campusMooc
        ? readCampus(document, campusPageURL, campusTerm)
        : legacy
          ? await inspectLearning(document, site, visibleLearning, courseCard, opened)
          : visibleLearning(document, site, courseCard)
    if (!page || start !== location.href) return
    if (page.login) {
      if (
        last !== 'login' &&
        (window.top === window || (site === '学习通' && window.name.startsWith('frame_content-')))
      ) {
        const ack = await chrome.runtime.sendMessage({ type: 'login' })
        if (ack?.ok) last = 'login'
      }
      return
    }
    if (!page.courses.length && !page.rows.length) {
      last = ''
      return
    }
    const signature = start + JSON.stringify(page)
    if (signature === last) return
    const ack = await chrome.runtime.sendMessage({ type: 'page', page })
    if (ack?.ok) last = signature
  } catch {
  } finally {
    running = false
  }
}
const queue = () => {
  clearTimeout(timer)
  timer = setTimeout(deliver, 900)
}
if (site || publicList) {
  document.addEventListener('visibilitychange', queue)
  window.addEventListener('pageshow', queue)
  window.addEventListener('hashchange', queue)
  const changes = new MutationObserver(queue)
  changes.observe(document.body, { subtree: true, childList: true, characterData: true })
  if (site) setInterval(deliver, 30000)
  queue()
}
