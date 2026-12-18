'use strict';
const { app, BrowserWindow, ipcMain, Notification, Tray, Menu, nativeImage, shell } = require('electron');
const path = require('path');
const { JsonStore } = require('../core/store');
const { createBroker } = require('../core/broker');
const { setups } = require('../core/setups');
const { Engine } = require('../core/engine');

const DEFAULT_SETTINGS = {
  broker: 'paper',
  autoTrade: true,            // paper orders in the last minutes before the close
  tradeWindowMinutes: 10,     // act when this many minutes or fewer remain in the session
  tradeDollars: 10000,        // paper dollars per position
  aPlusSizeMultiplier: 1,     // size A+ graded entries up (1 = same size)
  startingCash: 100000,
  notifications: true,
  runInBackground: true,      // closing the window keeps the app in the tray
  startWithWindows: false,
  setups: {},
};

let win, tray, engine, settings, quitting = false;
const ICON = path.join(__dirname, '..', '..', 'build', 'icon.png');

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => showWindow());
app.setAppUserModelId('com.edgedeck.app');

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 980, minHeight: 640,
    backgroundColor: '#0d1117', title: 'Edge Deck', icon: ICON, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, '..', 'ui', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) shell.openExternal(url); return { action: 'deny' }; });
  win.on('close', e => {
    if (!quitting && settings.data.runInBackground) { e.preventDefault(); win.hide(); }
  });
}

function showWindow() { if (!win) createWindow(); win.show(); win.focus(); }

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('Edge Deck (paper)');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Edge Deck', click: showWindow },
    { label: 'Refresh now', click: () => engine.refresh() },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', showWindow);
}

app.whenReady().then(() => {
  const dataDir = app.getPath('userData');
  settings = new JsonStore(path.join(dataDir, 'settings.json'), DEFAULT_SETTINGS);
  const broker = createBroker('paper', { dataDir, startingCash: settings.data.startingCash });
  engine = new Engine({ setups, broker, settings });

  engine.on('update', view => win && !win.isDestroyed() && win.webContents.send('deck:update', view));
  engine.on('alert', a => { if (settings.data.notifications && Notification.isSupported()) new Notification({ title: a.title, body: a.body, icon: ICON }).show(); });

  ipcMain.handle('deck:get', () => engine.view());
  ipcMain.handle('deck:refresh', async () => { await engine.refresh(); return engine.view(); });
  ipcMain.handle('deck:order', (_e, { action, key }) => { engine.manual(action, key); return engine.view(); });
  ipcMain.handle('deck:backtest', (_e, { setupId, symbol, from }) => engine.runBacktest(setupId, symbol, from));
  ipcMain.handle('deck:settings', async (_e, patch) => {
    Object.assign(settings.data, sanitize(patch));
    settings.save();
    if (process.platform === 'win32') app.setLoginItemSettings({ openAtLogin: !!settings.data.startWithWindows, args: ['--hidden'] });
    await engine.refresh();
    return engine.view();
  });
  ipcMain.handle('deck:reset-paper', () => { broker.reset(settings.data.startingCash); engine.note('Paper account reset'); return engine.view(); });

  createTray();
  if (!process.argv.includes('--hidden')) createWindow();
  engine.start();
});

app.on('before-quit', () => { quitting = true; engine && engine.stop(); });
app.on('window-all-closed', () => { if (!settings?.data.runInBackground) app.quit(); });

function sanitize(p) {
  const out = {};
  const num = (k, lo, hi) => { if (k in p) { const v = Number(p[k]); if (Number.isFinite(v)) out[k] = Math.min(hi, Math.max(lo, v)); } };
  const bool = k => { if (k in p) out[k] = !!p[k]; };
  num('tradeWindowMinutes', 2, 60); num('tradeDollars', 100, 1e7); num('aPlusSizeMultiplier', 0.5, 3); num('startingCash', 1000, 1e8);
  ['autoTrade', 'notifications', 'runInBackground', 'startWithWindows'].forEach(bool);
  if (p.setups && typeof p.setups === 'object') {
    out.setups = { ...settings.data.setups };
    for (const [id, c] of Object.entries(p.setups)) {
      if (!setups.some(s => s.id === id)) continue;
      const cur = { ...(out.setups[id] || {}) };
      if ('enabled' in c) cur.enabled = !!c.enabled;
      if ('autoTrade' in c) cur.autoTrade = !!c.autoTrade;
      if (Array.isArray(c.symbols)) cur.symbols = c.symbols.map(s => String(s).trim().toUpperCase()).filter(s => /^[A-Z0-9.^=-]{1,12}$/.test(s));
      out.setups[id] = cur;
    }
  }
  return out;
}
