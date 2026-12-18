'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('deck', {
  get: () => ipcRenderer.invoke('deck:get'),
  refresh: () => ipcRenderer.invoke('deck:refresh'),
  order: (action, key) => ipcRenderer.invoke('deck:order', { action, key }),
  backtest: (setupId, symbol, from) => ipcRenderer.invoke('deck:backtest', { setupId, symbol, from }),
  saveSettings: patch => ipcRenderer.invoke('deck:settings', patch),
  resetPaper: () => ipcRenderer.invoke('deck:reset-paper'),
  onUpdate: fn => ipcRenderer.on('deck:update', (_e, v) => fn(v)),
});
