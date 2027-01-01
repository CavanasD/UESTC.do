const { ipcRenderer, contextBridge } = require('electron')
contextBridge.exposeInMainWorld('campusPortal', {
  go: (mode) => ipcRenderer.invoke('portal', mode),
  status: (fn) => ipcRenderer.on('status', (_, s) => fn(s)),
  host: (fn) => ipcRenderer.on('host', (_, s) => fn(s)),
})
