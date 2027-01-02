import { setTimeout as delay } from 'node:timers/promises'
import { hiddenWeChatCode } from './school-status.mjs'

// The school renders mobile and desktop WeChat controls in the same page.
// Only the widget in the visible layout should start a login.
export function bindSchoolIdentity(partition, visibleID) {
  partition.webRequest.onBeforeRequest(
    { urls: ['https://idas.uestc.edu.cn/authserver/combinedLogin.do*'] },
    ({ frame, resourceType, webContentsId }, reply) => {
      if (resourceType !== 'subFrame') return reply({})
      if (webContentsId !== visibleID()) return reply({ cancel: true })
      if (!frame || frame.detached) return reply({})
      void Promise.race([frame.executeJavaScript(hiddenWeChatCode), delay(600, false)]).then(
        (hidden) => reply({ cancel: hidden === true }),
        () => reply({}),
      )
    },
  )
}
