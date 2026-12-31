const { ipcRenderer, contextBridge } = require('electron')
contextBridge.exposeInMainWorld('campus', {
  invoke: (name, input) => ipcRenderer.invoke('campus', name, input),
  on: (fn) => {
    const notify = (_e, ...args) => fn(...args)
    ipcRenderer.on('changed', notify)
    return () => ipcRenderer.removeListener('changed', notify)
  },
})
