const { ipcRenderer, contextBridge } = require('electron')
let epoch
contextBridge.exposeInMainWorld('campus', {
  invoke: async (name, input) => {
    const data = await ipcRenderer.invoke('campus', name, input, epoch)
    if (name === 'state') epoch = data.epoch
    return data
  },
  vault: (operation, input) => ipcRenderer.invoke('vault', operation, input, epoch),
  onLock: (fn) => {
    const locked = (_event, id) => {
      if (epoch === id) fn()
    }
    ipcRenderer.on('vault-locked', locked)
    return () => ipcRenderer.removeListener('vault-locked', locked)
  },
  on: (fn) => {
    const notify = (_e, ...args) => fn(...args)
    ipcRenderer.on('changed', notify)
    return () => ipcRenderer.removeListener('changed', notify)
  },
})
