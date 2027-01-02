// Only the foreground, isolated preload may request a single sign-in attempt.
// IDAS owns its form, password processing, challenges and session lifetime.
export async function schoolSignIn({ site, identify, request, find, locate, populate }) {
  const start = location.href
  const service = new URL(start).searchParams.get('service')
  if (!service || identify(start) !== site) return
  const cancel = new AbortController()
  const { signal } = cancel
  const stop = (event) => {
    if (event.isTrusted && !(event.type === 'input' && event.target?.id === 'rememberMe'))
      cancel.abort()
  }
  for (const type of ['pointerdown', 'keydown', 'input', 'pagehide'])
    window.addEventListener(type, stop, { signal, capture: true })
  const active = () =>
    !signal.aborted &&
    location.href === start &&
    document.hasFocus() &&
    document.visibilityState === 'visible'
  const ready = async (read) => {
    for (let i = 0; i < 120 && !signal.aborted && location.href === start; i++) {
      await new Promise((resolve) => setTimeout(resolve, 125))
      // Wait for the official login page to finish initializing its handlers.
      // WebKit also rejects an offer while the document is still loading.
      if (document.readyState !== 'complete' || !active()) continue
      const result = read()
      if (result) return result
    }
  }
  const control = (selector, label) => {
    const el = find(selector)
    if (
      !el ||
      el.innerText.trim() !== label ||
      !/^javascript:void\(0\);?$/.test(el.getAttribute('href') || '')
    )
      return null
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) ? el : null
  }
  const button = () => control('form#pwdFromId a#login_submit.login-btn', '登录')
  const valid = (form) => {
    if (
      !form ||
      form.id !== 'pwdFromId' ||
      form.method !== 'post' ||
      !['', '_self'].includes(form.target)
    )
      return false
    const action = new URL(form.action)
    return (
      identify(action.href) === site &&
      action.searchParams.get('service') === service &&
      !Array.from(form.querySelectorAll('.form-error, .item-error-tip, [role=alert]')).some(
        (el) => el.getClientRects().length && el.innerText.trim(),
      )
    )
  }
  const challenge = (form) =>
    Array.from(form.querySelectorAll('input:not([type=hidden])')).some(
      (el) => !['username', 'password', 'rememberMe'].includes(el.id) && el.getClientRects().length,
    ) || !!find('#captchaDiv, .slider-captcha, [role=dialog]')
  try {
    const entry = await ready(() => {
      const login = button()
      if (login && locate(null)) return { login }
      const tab = control('a#userNameLogin_a.c_way_item', '账号登录')
      if (tab) return { tab }
    })
    if (!entry || !(await request('offer')) || !active()) return
    if (entry.tab) {
      if (entry.tab !== control('a#userNameLogin_a.c_way_item', '账号登录')) return
      if (!entry.tab.classList.contains('active')) entry.tab.click()
    } else if (entry.login !== button()) return
    const fields = await ready(() => locate(null))
    if (!fields || !active()) return
    const form = fields[1].form
    const login = button()
    if (!valid(form) || !login || !form.contains(login) || fields[1].name !== 'passwordText') return
    const data = await request('automatic')
    if (!data || !active() || !valid(form) || button() !== login) return
    const current = locate(null)
    if (!current || current.some((el, i) => fields[i] !== el || el.form !== form)) return
    populate(current, data)
    if (!active() || !valid(form) || challenge(form)) return

    const remember = form.querySelector('input#rememberMe[name=rememberMe][type=checkbox]')
    if (
      remember &&
      !remember.checked &&
      !remember.disabled &&
      remember.getClientRects().length &&
      /7\s*天免登录/.test(remember.parentElement.innerText)
    )
      remember.click()
    if (
      active() &&
      valid(form) &&
      !challenge(form) &&
      button() === login &&
      current.every((el) => el.form === form && el.isConnected) &&
      current[0].value === data.username &&
      current[1].value === data.password
    )
      login.click()
  } finally {
    cancel.abort()
  }
}
