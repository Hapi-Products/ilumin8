const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('audience', {
  close: () => ipcRenderer.send('audience-close'),
  snapshot: () => ipcRenderer.invoke('audience-snapshot'),
  on: (listener) => {
    const forward = (_event, data) => listener(data);
    ipcRenderer.on('audience-event', forward);
    return () => ipcRenderer.removeListener('audience-event', forward);
  }
});
