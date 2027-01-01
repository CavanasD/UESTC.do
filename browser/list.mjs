import { courseCard } from '../src/learning/links.mjs'
import { visibleLearning } from '../src/learning/reader.mjs'
import { siteOf } from '../src/learning/sites.mjs'

const site = siteOf(location.href)
let last = '',
  running = false,
  timer
async function deliver() {
  if (!site || document.hidden || running || !chrome.runtime?.id) return
  running = true
  try {
    const page = visibleLearning(document, site, courseCard)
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
    const signature = JSON.stringify(page)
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
if (site) {
  document.addEventListener('visibilitychange', queue)
  window.addEventListener('pageshow', queue)
  window.addEventListener('hashchange', queue)
  const changes = new MutationObserver(queue)
  changes.observe(document.body, { subtree: true, childList: true, characterData: true })
  setInterval(deliver, 30000)
  queue()
}
