const { ipcRenderer, contextBridge } = require('electron')
contextBridge.exposeInMainWorld('campusPortal', {
  go: (mode) => ipcRenderer.invoke('portal', mode),
  host: (fn) => ipcRenderer.on('host', (_, s) => fn(s)),
})
