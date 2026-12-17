'use strict';
/* Dispečer SK – program pre Windows (Electron).
   Hra sa načíta z najnovšej nainštalovanej aktualizácie (userData/game/<verzia>) alebo z hry pribalenej v inštalátore.
   Aktualizácie sú podpísané (ECDSA P-256) a overujú sa pred inštaláciou. Postup sa ukladá do súborov (userData/saves). */
const { app, BrowserWindow, Menu, shell, ipcMain, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const CFG = (() => { try { return require('./config.json'); } catch (e) { return { shell: '0.0.0', channel: 'github', updateRepo: '' }; } })();
const PUBKEY = fs.readFileSync(path.join(__dirname, 'update-key.pem'), 'utf8');
const BUNDLED_DIR = path.join(__dirname, '..', 'app', 'game');
const BUNDLED_VER = (() => { try { return JSON.parse(fs.readFileSync(path.join(BUNDLED_DIR, 'version.json'), 'utf8')).version; } catch (e) { return '0.0.0'; } })();
const UD = app.getPath('userData');
const GAME_DIR = path.join(UD, 'game');
const SAVE_DIR = path.join(UD, 'saves');
const STEAM = CFG.channel === 'steam';
// Steamworks: jedno pripojenie pri štarte (úspechy, overlay). Bez Steamu sa hra spustí normálne.
let steam = null, steamworks = null;
if (STEAM && CFG.steamAppId) {
  try { steamworks = require('steamworks.js'); steamworks.electronEnableSteamOverlay(); steam = steamworks.init(CFG.steamAppId); } catch (err) { steam = null; }
}

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
let pendingFile = process.argv.find(a => /\.dsk$/i.test(a)) || null;

/* ---------- verzie ---------- */
const { cmpVer, parsePackage: parseWithKey } = require('./update-core');
const parsePackage = buf => parseWithKey(buf, PUBKEY);
function activeGame() {
  if (!STEAM) {
    try {
      const cur = JSON.parse(fs.readFileSync(path.join(GAME_DIR, 'current.json'), 'utf8'));
      const dir = path.join(GAME_DIR, cur.version);
      if (cmpVer(cur.version, BUNDLED_VER) > 0 && cmpVer(CFG.shell, cur.minShell) >= 0 && fs.existsSync(path.join(dir, 'index.html'))) return { dir, version: cur.version, source: 'update' };
    } catch (e) { /* žiadna aktualizácia */ }
  }
  return { dir: BUNDLED_DIR, version: BUNDLED_VER, source: 'bundled' };
}

/* ---------- balík aktualizácie ---------- */
function installPackage(buf) {
  const { header: h, payload } = parsePackage(buf);
  if (STEAM) throw new Error('Verziu zo Steamu aktualizuje Steam.');
  if (cmpVer(CFG.shell, h.minShell) < 0) { const e = new Error(`Verzia ${h.version} potrebuje nový inštalátor programu (verzia ${h.minShell} alebo novšia).`); e.needsInstaller = true; throw e; }
  if (cmpVer(h.version, activeGame().version) <= 0) throw new Error(`Verzia ${h.version} už je nainštalovaná alebo je staršia.`);
  const target = path.join(GAME_DIR, h.version), tmp = target + '.tmp';
  fs.rmSync(tmp, { recursive: true, force: true });
  for (const [rel, b64] of Object.entries(payload.files)) {
    const norm = path.normalize(rel);
    if (path.isAbsolute(norm) || norm.startsWith('..') || norm.includes(':')) throw new Error('Neplatná cesta v balíku.');
    const p = path.join(tmp, norm);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, Buffer.from(b64, 'base64'));
  }
  if (!fs.existsSync(path.join(tmp, 'index.html'))) throw new Error('Balík neobsahuje hru.');
  fs.rmSync(target, { recursive: true, force: true });
  fs.renameSync(tmp, target);
  const prev = activeGame().version;
  fs.writeFileSync(path.join(GAME_DIR, 'current.json'), JSON.stringify({ version: h.version, minShell: h.minShell, previous: prev, installed: new Date().toISOString() }));
  // upratanie: nechaj aktuálnu a predchádzajúcu verziu
  for (const d of fs.readdirSync(GAME_DIR)) {
    if (d === 'current.json' || d === h.version || d === prev) continue;
    fs.rmSync(path.join(GAME_DIR, d), { recursive: true, force: true });
  }
  return { version: h.version, notes: payload.notes || [] };
}
async function fetchWithTimeout(url, ms) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try { return await fetch(url, { signal: ac.signal, headers: { 'User-Agent': 'DispecerSK/' + CFG.shell } }); } finally { clearTimeout(t); }
}
async function checkUpdate() {
  if (STEAM || !CFG.updateRepo) return { available: false, reason: 'channel' };
  const r = await fetchWithTimeout(`https://github.com/${CFG.updateRepo}/releases/latest/download/latest.json?t=${Date.now()}`, 12000);
  if (!r.ok) throw new Error('Server aktualizácií nie je dostupný (' + r.status + ').');
  const m = await r.json();
  const cur = activeGame().version;
  return { available: cmpVer(m.version, cur) > 0, needsInstaller: cmpVer(CFG.shell, m.minShell) < 0, current: cur, manifest: m, releaseUrl: `https://github.com/${CFG.updateRepo}/releases/latest` };
}
async function downloadUpdate(m, sender) {
  const url = `https://github.com/${CFG.updateRepo}/releases/download/v${m.version}/${encodeURIComponent(m.file)}`;
  const r = await fetchWithTimeout(url, 120000);
  if (!r.ok || !r.body) throw new Error('Aktualizáciu sa nepodarilo stiahnuť (' + r.status + ').');
  const total = +r.headers.get('content-length') || 0, chunks = []; let got = 0;
  const reader = r.body.getReader();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    chunks.push(Buffer.from(value)); got += value.length;
    if (sender && !sender.isDestroyed()) sender.send('dsk:update-progress', total ? got / total : 0);
  }
  return installPackage(Buffer.concat(chunks));
}

/* ---------- ukladanie do súborov ---------- */
const keyFile = k => { if (!/^[a-z0-9._-]{1,80}$/i.test(k)) throw new Error('bad key'); return path.join(SAVE_DIR, k + '.json'); };
function storeGet(k) { try { return fs.readFileSync(keyFile(k), 'utf8'); } catch (e) { try { return fs.readFileSync(keyFile(k) + '.bak', 'utf8'); } catch (e2) { return null; } } }
function storeSet(k, v) {
  fs.mkdirSync(SAVE_DIR, { recursive: true });
  const f = keyFile(k), tmp = f + '.tmp';
  fs.writeFileSync(tmp, v);
  if (fs.existsSync(f)) { try { fs.copyFileSync(f, f + '.bak'); } catch (e) {} }
  fs.renameSync(tmp, f);
  return true;
}
function storeDel(k) { for (const f of [keyFile(k), keyFile(k) + '.bak']) fs.rmSync(f, { force: true }); return true; }

/* ---------- okno ---------- */
function loadGame() {
  const g = activeGame();
  win.loadFile(path.join(g.dir, 'index.html'));
}
function createWindow() {
  win = new BrowserWindow({
    width: 1366, height: 860, minWidth: 380, minHeight: 560,
    title: 'European Industry Simulator', backgroundColor: '#0b1020',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true, fullscreen: true, show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, preload: path.join(__dirname, 'preload.js') }
  });
  loadGame();
  win.once('ready-to-show', () => { win.show(); if (pendingFile) { const f = pendingFile; pendingFile = null; installFromFile(f); } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (event, url) => { if (!url.startsWith('file://')) { event.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (input.alt && input.key === 'Enter')) { event.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
  });
  win.on('closed', () => { win = null; });
}
async function installFromFile(file) {
  try {
    const buf = fs.readFileSync(file);
    const { header } = parsePackage(buf);
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Nainštalovať', 'Zrušiť'], defaultId: 0, cancelId: 1, title: 'Aktualizácia European Industry Simulator', message: `Nainštalovať aktualizáciu na verziu ${header.version}?`, detail: `Teraz máte verziu ${activeGame().version}. Postup sa zachová.` });
    if (r.response !== 0) return { cancelled: true };
    if (win) win.webContents.send('dsk:before-reload');
    await new Promise(res => setTimeout(res, 400));
    const res = installPackage(buf);
    loadGame();
    return res;
  } catch (e) {
    dialog.showMessageBox(win, { type: 'error', title: 'Aktualizácia', message: 'Aktualizáciu sa nepodarilo nainštalovať.', detail: e.message });
    return { error: e.message };
  }
}

/* ---------- IPC ---------- */
ipcMain.on('dsk:info', e => { const g = activeGame(); e.returnValue = { platform: 'desktop', channel: CFG.channel, shell: CFG.shell, game: g.version, source: g.source, steam: !!steam, steamName: steam ? (() => { try { return steam.localplayer.getName(); } catch (err) { return ''; } })() : '' }; });
ipcMain.on('dsk:store-get', (e, k) => { try { e.returnValue = storeGet(k); } catch (err) { e.returnValue = null; } });
ipcMain.on('dsk:store-set', (e, k, v) => { try { e.returnValue = storeSet(k, v); } catch (err) { e.returnValue = false; } });
ipcMain.on('dsk:store-del', (e, k) => { try { e.returnValue = storeDel(k); } catch (err) { e.returnValue = false; } });
ipcMain.handle('dsk:fullscreen-toggle', () => { if (win) win.setFullScreen(!win.isFullScreen()); return true; });
ipcMain.handle('dsk:fullscreen-get', () => !!(win && win.isFullScreen()));
ipcMain.on('dsk:quit', () => { if (win) win.close(); });
ipcMain.handle('dsk:update-check', async () => { try { return await checkUpdate(); } catch (e) { return { error: e.message }; } });
ipcMain.handle('dsk:update-install', async (e, m) => { try { return await downloadUpdate(m, e.sender); } catch (err) { return { error: err.message, needsInstaller: !!err.needsInstaller }; } });
ipcMain.handle('dsk:update-file', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Otvoriť aktualizáciu', filters: [{ name: 'Aktualizácia European Industry Simulator', extensions: ['dsk'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return { cancelled: true };
  return installFromFile(r.filePaths[0]);
});
ipcMain.on('dsk:reload', () => { if (win) loadGame(); });
ipcMain.on('dsk:open-url', (e, url) => { if (/^https:\/\/github\.com\//.test(url)) shell.openExternal(url); });
ipcMain.on('dsk:achievement', (e, id) => {
  // Steam: úspech sa odomkne cez Steamworks, ak je k dispozícii (pozri docs/STEAM_SK.md).
  if (!STEAM) return;
  try { if (steam) steam.achievement.activate(String(id)); } catch (err) { /* Steamworks nie je pripojený */ }
});

app.on('second-instance', (e, argv) => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  const f = argv.find(a => /\.dsk$/i.test(a));
  if (f && win) installFromFile(f);
});
if (process.platform === 'win32') app.setAppUserModelId('sk.dispecer.desktop');
app.whenReady().then(() => { Menu.setApplicationMenu(null); createWindow(); });
app.on('window-all-closed', () => app.quit());
