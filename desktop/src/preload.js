'use strict';
// Bezpečný most pre hru: len celá obrazovka a ukončenie, nič viac.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('dsk', {
  toggleFullscreen: () => ipcRenderer.invoke('dsk:fullscreen-toggle'),
  isFullscreen: () => ipcRenderer.invoke('dsk:fullscreen-get'),
  quit: () => ipcRenderer.send('dsk:quit')
});
