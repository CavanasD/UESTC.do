// Only navigation labels are checked on IDAS. No input value or profile data leaves the page.
function pageStatus() {
  if (
    location.origin === 'https://eams.uestc.edu.cn' &&
    [document.title, document.querySelector('h1,h2')?.textContent || ''].some((text) =>
      /可信浏览器验证|正在验证浏览器/.test(text),
    )
  )
    return 'verification'
  if (
    Array.from(document.querySelectorAll('input[type=password]')).some(
      (e) => e.getClientRects().length,
    )
  )
    return 'login'
  if (location.origin === 'https://idas.uestc.edu.cn') {
    const labels = new Set(['数字身份', '账号安全', '认证记录', '偏好设置', '最近访问应用'])
    const seen = new Set()
    let failed = false
    for (const item of document.querySelectorAll('a,span,li,h1,h2,h3,h4,p,button,div')) {
      if (item.childElementCount || !item.getClientRects().length) continue
      const label = item.textContent.trim()
      if (labels.has(label)) seen.add(label)
      if (label === '绑定失败' || label === '授权失败') failed = true
    }
    if (failed && /授权失败[，,]\s*请返回认证登录页重试/.test(document.body?.innerText || ''))
      return 'retryLogin'
    return seen.has('数字身份') && seen.size >= 3 ? 'dashboard' : 'login'
  }
  if (location.origin !== 'https://eams.uestc.edu.cn' || !/^\/eams(?:\/|$)/.test(location.pathname))
    return 'unknown'
  if (
    !/(?:login|logout|authserver)/i.test(location.pathname) &&
    document.querySelector('.welcome_bar,a.subMenu[mytitle],a.childMenu[mytitle]')
  )
    return 'ready'
  // IDAS may have already established access when EAMS renders a duplicate
  // login notice. Returning to the home page must still pass the ready check.
  const notice = (document.title + '\n' + (document.body?.innerText || '').slice(0, 1500)).replace(
    /\s/g,
    '',
  )
  if (
    /(?:重复登[录陆]|(?:用户|账号|帐号|您|你)已(?:经)?(?:在(?:其他|其它|别处|另一个)(?:地方|浏览器|设备|地点|终端)?)?登[录陆]|已(?:经)?登[录陆]过)/.test(
      notice,
    )
  )
    return 'duplicate'
  return 'unknown'
}
export const statusCode = '(' + pageStatus.toString() + ')()'

// IDAS can replace the login form in place long after the initial navigation.
// Restrict the observer to this document and renew it on a quiet page. The
// caller owns the window lifetime and checks the navigation generation again.
function waitForDashboard(read) {
  const state = read()
  if (state !== 'login' || location.origin !== 'https://idas.uestc.edu.cn') return state
  return new Promise((resolve) => {
    let timer
    const observer = new MutationObserver(() => {
      if (timer) return
      timer = setTimeout(() => {
        timer = null
        const status = read()
        if (status === 'dashboard' || status === 'retryLogin') finish(status)
      }, 120)
    })
    const end = setTimeout(() => finish(read()), 30000)
    function cancel() {
      finish('unknown')
    }
    function finish(status) {
      observer.disconnect()
      clearTimeout(timer)
      clearTimeout(end)
      window.removeEventListener('pagehide', cancel)
      resolve(status)
    }
    window.addEventListener('pagehide', cancel)
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden'],
    })
  })
}
export const identityCode = '(' + waitForDashboard.toString() + ')(' + pageStatus.toString() + ')'

// IDAS creates a second WeChat widget in its hidden layout. Only start
// authentication for the one that is on screen. Unknown frames pass through.
function hiddenWeChatFrame() {
  try {
    const box = window.frameElement
    return !!(
      box?.matches('.wx_box > iframe') &&
      box.ownerDocument.location.origin === 'https://idas.uestc.edu.cn' &&
      box.ownerDocument.location.pathname === '/authserver/login' &&
      (!box.getClientRects().length || box.getBoundingClientRect().width === 0)
    )
  } catch {
    return false
  }
}
export const hiddenWeChatCode = '(' + hiddenWeChatFrame.toString() + ')()'
