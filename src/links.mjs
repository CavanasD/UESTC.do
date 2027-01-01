export function allowed(url, domains) {
  try {
    const u = new URL(url)
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      domains.some((domain) => u.hostname === domain || u.hostname.endsWith('.' + domain))
    )
  } catch {
    return false
  }
}
export function college(url) {
  return allowed(url, ['uestc.edu.cn'])
}
