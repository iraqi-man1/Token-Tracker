import { app, BrowserWindow, dialog, Menu, nativeImage, session, Tray } from 'electron';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { DATA_DIR, ROOT } from '../src/config.ts';
import { adoptConfig, getMeta, openDb, type Db } from '../src/server/db.ts';
import { createApp } from '../src/server/server.ts';

const EVERY = 5 * 60_000;
const HIDDEN = '--hidden';
const icon = path.join(ROOT, 'build', 'icon.png');
let window: BrowserWindow | undefined;
let tray: Tray | undefined;
let quitting = false;

function show(url: string) {
  if (window) { if (window.isMinimized()) window.restore(); window.show(); window.focus(); return; }
  window = new BrowserWindow({
    width: 1320, height: 880, minWidth: 380, minHeight: 520, backgroundColor: '#10382e', title: 'TokenTrack', icon, autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false }, // the spell checker would download dictionaries
  });
  const { webContents } = window;
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  webContents.on('will-navigate', (e, to) => { if (new URL(to).origin !== url) e.preventDefault(); });
  window.on('close', e => { if (tray && !quitting) { e.preventDefault(); window?.hide(); } });
  window.on('closed', () => { window = undefined; });
  void window.loadURL(url);
}

function setBackground(on: boolean, url: string, sync: () => void) {
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on, args: [HIDDEN], path: process.env.PORTABLE_EXECUTABLE_FILE ?? process.execPath });
  if (!on) { tray?.destroy(); tray = undefined; return; }
  if (tray) return;
  tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 16, height: 16 }));
  tray.setToolTip('TokenTrack');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open TokenTrack', click: () => show(url) }, { label: 'Sync now', click: sync }, { type: 'separator' }, { label: 'Quit', click: () => app.quit() },
  ]));
  tray.on('click', () => show(url));
}

// The app only ever talks to itself. Chromium would otherwise fetch dictionaries and updates.
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND , EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('no-proxy-server');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-background-networking');

async function main() {
  await app.whenReady();
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setPermissionRequestHandler((_w, _p, answer) => answer(false));
  const db: Db = openDb(path.join(DATA_DIR, 'tokentrack.db'));
  adoptConfig(db);
  let url = '';
  const sync = () => { void runSync(); };
  const { server, runSync } = createApp({ db, dataDir: DATA_DIR, onBackground: on => setBackground(on, url, sync) });
  // Any free port: the browser version can keep running next to the app.
  await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  if (getMeta(db, 'background') === '1') setBackground(true, url, sync);
  if (!tray || !process.argv.includes(HIDDEN)) show(url);
  sync();
  setInterval(sync, EVERY);
  app.on('second-instance', () => show(url));
  app.on('activate', () => show(url));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => { if (!tray) app.quit(); });
  main().catch((e: NodeJS.ErrnoException) => {
    dialog.showErrorBox('TokenTrack could not start', `${e.message}\n\nYour data is in ${DATA_DIR}`);
    app.exit(1);
  });
}
