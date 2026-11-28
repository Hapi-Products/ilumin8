const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ilumin8', {
  call: (method, data) => ipcRenderer.invoke('operator', method, data),
  on: (listener) => {
    const forward = (_event, data) => listener(data);
    ipcRenderer.on('workspace-event', forward);
    return () => ipcRenderer.removeListener('workspace-event', forward);
  }
});
