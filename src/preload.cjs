const { ipcRenderer, contextBridge } = require('electron')
let epoch
contextBridge.exposeInMainWorld('campus', {
  invoke: async (name, input) => {
    const data = await ipcRenderer.invoke('campus', name, input, epoch)
    if (name === 'state') epoch = data.epoch
    return data
  },
  on: (fn) => {
    const notify = (_e, ...args) => fn(...args)
    ipcRenderer.on('changed', notify)
    return () => ipcRenderer.removeListener('changed', notify)
  },
})
