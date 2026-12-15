'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// 页面只拿到这三个窗口动作，别的什么都不给
contextBridge.exposeInMainWorld('rrc', {
  minimize: () => ipcRenderer.send('win:min'),
  toggleMax: () => ipcRenderer.send('win:max'),
  close: () => ipcRenderer.send('win:close'),
  onMaximizeState: (cb) => ipcRenderer.on('win:state', (_e, max) => cb(Boolean(max))),
});
