import { campusHome, campusMooc, campusPageURL } from './campus-links.mjs'

export const sites = {
  学习通: ['https://i.chaoxing.com/', 'chaoxing.com', 'chaoxing.cn'],
  '中国大学 MOOC': ['https://www.icourse163.org/', 'icourse163.org'],
  雨课堂: ['https://www.yuketang.cn/web', 'yuketang.cn'],
  [campusMooc]: [campusHome, 'mooc2.uestc.edu.cn'],
}
export const learningSites = Object.keys(sites)

export const syncOrigin = 'http://127.0.0.1:35431'
export function siteOf(href) {
  try {
    const { protocol, hostname, port, username, password } = new URL(href)
    if (username || password) return ''
    return (
      (protocol === 'https:' &&
        !port &&
        learningSites.find((n) =>
          n === campusMooc
            ? !!campusPageURL(href)
            : sites[n]
                .slice(1)
                .some((domain) => hostname === domain || hostname.endsWith('.' + domain)),
        )) ||
      ''
    )
  } catch {
    return ''
  }
}
