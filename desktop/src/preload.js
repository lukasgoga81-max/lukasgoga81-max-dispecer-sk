'use strict';
// Bezpečný most medzi hrou a programom: celá obrazovka, ukladanie, aktualizácie, úspechy. Nič viac.
const { contextBridge, ipcRenderer } = require('electron');
const info = ipcRenderer.sendSync('dsk:info');
let progressCb = null, beforeReloadCb = null;
ipcRenderer.on('dsk:update-progress', (e, p) => { if (progressCb) progressCb(p); });
ipcRenderer.on('dsk:before-reload', () => { if (beforeReloadCb) beforeReloadCb(); });
contextBridge.exposeInMainWorld('dsk', {
  info,
  toggleFullscreen: () => ipcRenderer.invoke('dsk:fullscreen-toggle'),
  isFullscreen: () => ipcRenderer.invoke('dsk:fullscreen-get'),
  quit: () => ipcRenderer.send('dsk:quit'),
  store: {
    get: k => ipcRenderer.sendSync('dsk:store-get', String(k)),
    set: (k, v) => ipcRenderer.sendSync('dsk:store-set', String(k), String(v)),
    del: k => ipcRenderer.sendSync('dsk:store-del', String(k))
  },
  update: {
    check: () => ipcRenderer.invoke('dsk:update-check'),
    install: (m, onProgress) => { progressCb = onProgress || null; return ipcRenderer.invoke('dsk:update-install', m); },
    openFile: () => ipcRenderer.invoke('dsk:update-file'),
    onBeforeReload: cb => { beforeReloadCb = cb; }
  },
  reload: () => ipcRenderer.send('dsk:reload'),
  openUrl: url => ipcRenderer.send('dsk:open-url', String(url)),
  achievement: id => ipcRenderer.send('dsk:achievement', String(id))
});
