import { ZxcvbnFactory } from '@zxcvbn-ts/core'
import { dictionary, adjacencyGraphs } from '@zxcvbn-ts/language-common'

const strength = new ZxcvbnFactory({
  dictionary: {
    ...dictionary,
    campus: ['uestc', 'uestc.do', '电子科技大学', '成电', '密码', 'password', 'qwerty', 'iloveyou'],
  },
  graphs: adjacencyGraphs,
})

export function strongMaster(input) {
  if (typeof input !== 'string' || input.length > 512) return false
  const value = input.normalize('NFKC').trim()
  const chars = Array.from(value)
  if (chars.length < 16 || chars.length > 128 || new Set(chars).size < 8 || /\p{C}/u.test(value))
    return false
  return strength.check(value).score === 4
}
