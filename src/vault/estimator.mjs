import { ZxcvbnFactory } from '@zxcvbn-ts/core'
import { dictionary, adjacencyGraphs } from '@zxcvbn-ts/language-common'

export const estimator = new ZxcvbnFactory({
  dictionary: {
    ...dictionary,
    campus: ['uestc', 'uestc.do', '电子科技大学', '成电', '密码', 'password', 'qwerty', 'iloveyou'],
  },
  graphs: adjacencyGraphs,
})
