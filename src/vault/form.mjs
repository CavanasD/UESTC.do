// Runs in an isolated content world. The login page gets no callable bridge.
// A trusted click on a visible empty login pair is the only fill gesture.
export function installFill(site, identify, request) {
  if (!site || (site === '中国大学 MOOC') !== (top !== window)) return
  const school = ['input#username[name=username]', 'input#password[type=password]']
  const selectors = {
    成电教务: school,
    成电慕课: school,
    学习通: ['input#phone', 'input#pwd[type=password]'],
    雨课堂: ['input[name=loginname]', 'input[type=password][name=password]'],
    '中国大学 MOOC': [
      'input[name=email]:not([type=password])',
      'input[type=password][name=email],input[type=password][name=password]',
    ],
  }
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    if (
      el.disabled ||
      el.readOnly ||
      r.width < 32 ||
      r.height < 12 ||
      r.left >= innerWidth ||
      r.top >= innerHeight ||
      r.right <= 0 ||
      r.bottom <= 0
    )
      return false
    for (let parent = el; parent; parent = parent.parentElement) {
      const css = getComputedStyle(parent)
      if (css.visibility !== 'visible' || Number(css.opacity) < 0.1 || css.pointerEvents === 'none')
        return false
    }
    return true
  }
  const find = (selector) => {
    const candidates = Array.from(document.querySelectorAll(selector)).filter(visible)
    return candidates.length === 1 ? candidates[0] : null
  }
  const locate = (target) => {
    if (
      document.visibilityState !== 'visible' ||
      !document.hasFocus() ||
      document.activeElement !== target ||
      identify(location.href) !== site
    )
      return null
    const [account, pass] = selectors[site].map(find)
    if (
      !account ||
      !pass ||
      (target !== account && target !== pass) ||
      !['text', 'email', 'tel'].includes(account.type) ||
      account.form !== pass.form ||
      pass.autocomplete === 'new-password' ||
      account.value ||
      pass.value
    )
      return null
    const form = pass.form
    if (form) {
      const url = new URL(form.action, location.href)
      if (
        url.origin !== location.origin ||
        url.username ||
        url.password ||
        form.target === '_blank'
      )
        return null
    }
    return [account, pass]
  }
  let pending = false
  document.addEventListener(
    'click',
    async (event) => {
      if (!event.isTrusted || pending || !(event.target instanceof HTMLInputElement)) return
      const fields = locate(event.target)
      if (!fields) return
      const start = location.href
      pending = true
      try {
        const data = await request()
        if (!data || start !== location.href) return
        const current = locate(event.target)
        if (!current || current.some((el, i) => el !== fields[i])) return
        const [account, pass] = current
        if (site === '中国大学 MOOC' && (account.type === 'tel') !== /^\+?\d+$/.test(data.username))
          return
        if (site === '雨课堂' && (account.type === 'email') !== data.username.includes('@')) return
        account.value = data.username
        pass.value = data.password
        for (const field of current) {
          field.dispatchEvent(new Event('input', { bubbles: true }))
          field.dispatchEvent(new Event('change', { bubbles: true }))
        }
      } catch {
      } finally {
        pending = false
      }
    },
    true,
  )
}
