export const campusMooc = '成电慕课'
export const campusOrigin = 'https://mooc2.uestc.edu.cn'
export const campusHome = campusOrigin + '/user/index#/'
export const campusCourses = campusOrigin + '/user/courses#/'

// Only these list routes may be revisited in the background. The SSO broker
// and individual activity views are never accepted as assignment links.
export function campusPageURL(raw, fromCourse = false) {
  if (typeof raw !== 'string' || raw.length > 4096 || !URL.canParse(raw)) return ''
  const url = new URL(raw)
  if (url.origin !== 'https://mooc2.uestc.edu.cn' || url.username || url.password) return ''
  // Direct links use #/?pageIndex=… while the in-site menu uses #?pageIndex=….
  // Store the list root so the next scan always starts on page one.
  if (url.hash && !/^#\/?(?:\?pageIndex=\d{1,5})?$/.test(url.hash)) return ''
  if (['/user/index', '/user/courses'].includes(url.pathname))
    return url.origin + url.pathname + '#/'
  const match = url.pathname.match(/^\/course\/([1-9]\d{0,15})\/(content|homework)\/?$/)
  if (!match || (match[2] === 'content' && !fromCourse)) return ''
  return url.origin + '/course/' + match[1] + '/homework#/'
}

export function campusList(raw, fromCourse = false) {
  const page = campusPageURL(raw, fromCourse)
  return page.includes('/course/') ? page : ''
}

export function campusAuth(raw) {
  if (!URL.canParse(raw)) return false
  const u = new URL(raw)
  if (u.username || u.password) return false
  if (u.origin === 'https://idas.uestc.edu.cn') return u.pathname.startsWith('/authserver/')
  return u.origin === campusOrigin + ':8643' && u.pathname.startsWith('/auth/realms/uestc/')
}

export function campusNavigation(raw) {
  if (!URL.canParse(raw)) return false
  const u = new URL(raw)
  return !u.username && !u.password && (u.origin === campusOrigin || campusAuth(raw))
}

// A section is identified by its academic year, semester and course number.
// In particular, the opening date of a January class cannot identify its term.
export function campusTerm(label) {
  if (typeof label !== 'string') return ''
  const match = label
    .normalize('NFKC')
    .replace(/\s/g, '')
    .match(/^(20\d\d)[-–—~至](20\d\d)(?:学年)?(?:第|-)?([123一二三])学期$/)
  if (!match || Number(match[2]) !== Number(match[1]) + 1) return ''
  return match[1] + '-' + (Number(match[3]) || ' 一二三'.indexOf(match[3]))
}
