import { ipcRenderer } from 'electron'
import { loginSite } from './sites.mjs'
import { schoolSignIn } from './idas.mjs'
import { installFill } from './form.mjs'

if (process.sandboxed && process.contextIsolated) {
  const site = loginSite(location.href)
  if (site)
    installFill(site, loginSite, (action) => ipcRenderer.invoke('fill-login', action), schoolSignIn)
}
