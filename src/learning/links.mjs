import { campusList, campusMooc } from './campus-links.mjs'

export const overview = 'https://www.icourse163.org/home.htm#/home/spocCourse'

// Called on the visible anchors of the student's own course overview.
export function courseCard(href) {
  if (!href || !URL.canParse(href)) return ''
  const url = new URL(href)
  if (url.origin !== 'https://www.icourse163.org' || url.username || url.password) return ''
  const ids = url.pathname.match(/^\/(spoc|mooc)\/learn\/([a-zA-Z0-9_]{2,30}-\d{1,16})(?:\/|$)/)
  const term = url.searchParams.get('tid')
  if (!ids || !/^\d{1,16}$/.test(term)) return ''
  const suffix =
    ids[1] === 'spoc' ? '?tid=' + term + '#/learn/testlist' : '/assessments?tid=' + term
  return url.origin + '/' + ids[1] + '/learn/' + ids[2] + suffix
}

// A campus SPOC and a public MOOC can project the same assignment.
// Keep the student's section when the public copy reports a newer status.
export function preferredList(site, previous, next) {
  if (!next) return previous
  if (
    site === '中国大学 MOOC' &&
    previous?.startsWith('https://www.icourse163.org/spoc/learn/') &&
    next.startsWith('https://www.icourse163.org/mooc/learn/')
  )
    return previous
  return next
}

// Keep a course list address, never a task launch, submission or sign-in URL.
// Rebuild links from academic identifiers instead of forwarding query strings.
export function courseList(site, href) {
  if (site === campusMooc) return campusList(href)
  if (typeof href !== 'string' || href.length > 4096 || !URL.canParse(href)) return ''
  const u = new URL(href)
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return ''
  if (site === '中国大学 MOOC' && u.hostname === 'www.icourse163.org') {
    const modern = /^\/mooc\/learn\/[a-zA-Z0-9_]{2,30}-\d{1,16}\/assessments\/?$/.test(u.pathname)
    const legacy =
      /^\/spoc\/learn\/[a-zA-Z0-9_]{2,30}-\d{1,16}\/?$/.test(u.pathname) &&
      /^#\/learn\/(?:examlist|testlist)$/.test(u.hash)
    const tid = u.searchParams.get('tid')
    if ((!modern && !legacy) || !/^\d{1,16}$/.test(tid) || (modern && u.hash)) return ''
    return u.origin + u.pathname + '?tid=' + tid + (legacy ? u.hash : '')
  }
  if (
    site === '学习通' &&
    u.hostname === 'mooc2-ans.chaoxing.com' &&
    u.pathname === '/mooc2-ans/mycourse/stu' &&
    !u.hash
  ) {
    const course = u.searchParams.get('courseid')
    const group = u.searchParams.get('clazzid')
    if (/^\d{1,16}$/.test(course) && /^\d{1,16}$/.test(group))
      return u.origin + u.pathname + '?courseid=' + course + '&clazzid=' + group
  }
  return ''
}
