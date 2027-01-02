export const schoolSites = ['成电教务', '成电慕课']
export const vaultSites = [...schoolSites, '学习通', '中国大学 MOOC', '雨课堂']

// Match login documents, not arbitrary pages under a provider's domain.
// This function is also embedded verbatim in the macOS browser.
export function loginSite(raw) {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return ''
    switch (u.hostname) {
      case 'idas.uestc.edu.cn': {
        if (u.pathname !== '/authserver/login') return ''
        const service = u.searchParams.getAll('service')
        if (!service.length) return '成电教务'
        if (service.length !== 1) return ''
        if (service[0] === 'https://eams.uestc.edu.cn/eams/login.action') return '成电教务'
        const broker = new URL(service[0])
        return broker.origin === 'https://mooc2.uestc.edu.cn:8643' &&
          !broker.username &&
          !broker.password &&
          (!broker.hash || broker.hash === '#/') &&
          broker.pathname === '/auth/realms/uestc/broker/cas-client/endpoint'
          ? '成电慕课'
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
