export const palettes = {
  campus: '成电蓝',
  ginkgo: '银杏',
  pine: '松青',
  iris: '藤紫',
  rose: '蔷薇',
  graphite: '石墨',
}

export function validPalette(key) {
  return typeof key === 'string' && Object.hasOwn(palettes, key)
}
