const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('minhaTV', {
  canais: ipcRenderer.sendSync('canais'),
  tocando: url => ipcRenderer.send('tocando', url),
});
