export const vaultSites = ['成电教务', '学习通', '中国大学 MOOC', '雨课堂']

// Match login documents, not arbitrary pages under a provider's domain.
// This function is also embedded verbatim in the macOS browser.
export function loginSite(raw) {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return ''
    switch (u.hostname) {
      case 'idas.uestc.edu.cn': {
        const service = u.searchParams.getAll('service')
        return u.pathname === '/authserver/login' &&
          (!service.length ||
            (service.length === 1 && service[0] === 'https://eams.uestc.edu.cn/eams/login.action'))
          ? '成电教务'
          : ''
      }
      case 'passport2.chaoxing.com':
        return u.pathname === '/login' ? '学习通' : ''
      case 'www.yuketang.cn':
        return /^\/web\/?$/.test(u.pathname) ? '雨课堂' : ''
      case 'reg.icourse163.org':
        return /^\/webzj\/v\d+\.\d+\.\d+\/pub\/index_dl2_new\.html$/.test(u.pathname)
          ? '中国大学 MOOC'
          : ''
    }
  } catch {}
  return ''
}
