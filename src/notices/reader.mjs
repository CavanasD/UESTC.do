// The college publishes its lists as browser pages. Read only visible article
// links and dates, in a temporary partition separate from all account logins.
function visibleLinks() {
  const links = []
  for (const a of document.querySelectorAll('a[href*="/info/"]')) {
    if (!a.getClientRects().length || !a.innerText.trim() || a.href.length > 1024) continue
    const row = a.closest('li,tr') || a.parentElement
    links.push({
      href: a.href,
      title: (a.title || a.innerText).trim().slice(0, 200),
      text: row?.innerText?.trim().slice(0, 400) || '',
    })
    if (links.length >= 60) break
  }
  return links
}
export const listScript = '(' + visibleLinks.toString() + ')()'
