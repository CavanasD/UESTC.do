import { ipcRenderer } from 'electron'
import { loginSite } from './sites.mjs'
import { installFill } from './form.mjs'

if (process.sandboxed && process.contextIsolated) {
  const site = loginSite(location.href)
  if (site) installFill(site, loginSite, () => ipcRenderer.invoke('fill-login'))
}
