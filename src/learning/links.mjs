// Keep a course list address, never a task launch, submission or sign-in URL.
// Rebuild links from academic identifiers instead of forwarding query strings.
export function courseList(site, href) {
  if (typeof href !== 'string' || href.length > 4096 || !URL.canParse(href)) return ''
  const u = new URL(href)
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return ''
  if (site === '中国大学 MOOC' && u.hostname === 'www.icourse163.org') {
    const modern = /^\/mooc\/learn\/[a-zA-Z0-9_]{2,30}-\d{1,16}\/assessments\/?$/.test(u.pathname)
    const legacy =
      /^\/spoc\/learn\/[a-zA-Z0-9_]{2,30}-\d{1,16}\/?$/.test(u.pathname) &&
      /^#\/learn\/(?:examlist|quizlist|hwlist|quiz|homework)$/.test(u.hash)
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
