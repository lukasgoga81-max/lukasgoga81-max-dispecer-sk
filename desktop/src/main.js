'use strict';
const { app, BrowserWindow, Menu, shell, ipcMain } = require('electron');
const path = require('node:path');

// Jedna bežiaca kópia hry, aby sa dva okná nebili o ten istý uložený postup.
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 380,
    minHeight: 560,
    title: 'Dispečer SK',
    backgroundColor: '#0b111b',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    fullscreen: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  win.loadFile(path.join(__dirname, '..', 'app', 'game', 'index.html'), {});
  win.once('ready-to-show', () => win.show());

  // Odkazy von sa otvoria v prehliadači, hra nikam inam nenaviguje.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
    }
  });
  // F11 prepína celú obrazovku, Alt+Enter tiež (ako v hrách)
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (input.alt && input.key === 'Enter')) {
      event.preventDefault();
      win.setFullScreen(!win.isFullScreen());
    }
  });
  win.on('closed', () => { win = null; });
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

ipcMain.handle('dsk:fullscreen-toggle', () => { if (!win) return false; win.setFullScreen(!win.isFullScreen()); return !win.isFullScreen(); });
ipcMain.handle('dsk:fullscreen-get', () => !!(win && win.isFullScreen()));
ipcMain.on('dsk:quit', () => { if (win) win.close(); });

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
});

app.on('window-all-closed', () => app.quit());
