export const sites = {
  学习通: ['https://i.chaoxing.com/', 'chaoxing.com', 'chaoxing.cn'],
  '中国大学 MOOC': ['https://www.icourse163.org/', 'icourse163.org'],
  雨课堂: ['https://www.yuketang.cn/web', 'yuketang.cn'],
}
export const learningSites = Object.keys(sites)

export const syncOrigin = 'http://127.0.0.1:35431'
export function siteOf(href) {
  try {
    const { protocol, hostname, port } = new URL(href)
    return (
      (protocol === 'https:' &&
        !port &&
        learningSites.find((n) =>
          sites[n]
            .slice(1)
            .some((domain) => hostname === domain || hostname.endsWith('.' + domain)),
        )) ||
      ''
    )
  } catch {
    return ''
  }
}
