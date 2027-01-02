export const minimumLength = 10

// Share the rating between the local form and the vault. Only create and
// change operations apply the current policy, never unlock or site passwords.
export async function rateMaster(input) {
  const weak = (message) => ({ level: 1, message })
  if (typeof input !== 'string' || input.length > 512) return weak('主密码格式无效')
  const value = input.normalize('NFKC').trim()
  const chars = Array.from(value)
  if (chars.length < minimumLength) return weak(`还需 ${minimumLength - chars.length} 个字符`)
  if (chars.length > 128) return weak('最多 128 个字符')
  if (/\p{C}/u.test(value)) return weak('请移除不可见字符')
  if (new Set(chars).size < 6) return weak('请减少重复字符')
  const { estimator } = await import('./estimator.mjs')
  const { score } = estimator.check(value)
  if (score < 3) return weak('换组词或加长密码')
  return { level: score === 4 ? 3 : 2, message: '' }
}
