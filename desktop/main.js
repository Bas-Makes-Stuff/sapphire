import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, Menu, nativeImage, shell, dialog, session, systemPreferences } from 'electron';

const here = path.dirname(fileURLToPath(import.meta.url));
const mac = process.platform === 'darwin';
let win;
let home;
let door; // the address that lets this window in

app.setName('Sapphire');
if (process.platform === 'win32') app.setAppUserModelId('app.sapphire.desktop');

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(launch).catch((e) => { dialog.showErrorBox("Sapphire couldn't start", String(e?.message || e)); app.quit(); });
}

/** A picture that fits in a square of `most` pixels, for picture AIs that only take small ones. */
function shrink(bytes, most) {
  const img = nativeImage.createFromBuffer(bytes);
  const { width, height } = img.getSize();
  if (!width || Math.max(width, height) <= most) return null;
  return img.resize({ ...(width >= height ? { width: most } : { height: most }), quality: 'best' }).toJPEG(92);
}

async function launch() {
  // The name, chats and encrypted keys live in the user's own app folder.
  process.env.SAPPHIRE_DATA ||= path.join(app.getPath('userData'), 'library');
  const { start } = await import('../server/index.js');
  const { installOnClose } = await import('../server/updates.js');
  const served = await start(0, { shrink, ...(app.isPackaged ? { install } : {}) });
  app.on('will-quit', () => { if (!installing && !shuttingDown) installOnClose(); });
  home = served.url;
  door = served.open;

  // The app needs the clipboard for its copy buttons, and to pick up a key the user just copied while connecting an AI.
  const allowed = (wc, permission) => ['clipboard-sanitized-write', 'clipboard-read'].includes(permission) && wc?.getURL().startsWith(home);
  // The microphone is for dictation: only for Sapphire's own page, never for an app shown in the preview, and never the camera.
  const own = (wc, d) => d?.isMainFrame && wc?.getURL().startsWith(home) && (d.requestingUrl || home).startsWith(home);
  session.defaultSession.setPermissionRequestHandler((wc, permission, done, d) => {
    if (permission !== 'media') { done(allowed(wc, permission)); return; }
    if (!own(wc, d) || d.mediaTypes?.length !== 1 || d.mediaTypes[0] !== 'audio') { done(false); return; }
    if (mac) systemPreferences.askForMediaAccess('microphone').then(done, () => done(false)); else done(true);
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission, _origin, d) => (permission === 'media' ? Boolean(own(wc, d)) && d.mediaType !== 'video' : allowed(wc, permission)));

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Window', submenu: [{ role: 'minimize' }, ...(mac ? [{ role: 'zoom' }, { role: 'front' }] : [])] },
  ]));
  open();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) open(); });
}

let installing = false;
let shuttingDown = false; // Windows itself is closing: no time to install anything
/** Runs a checked Windows installer. It waits for Sapphire to close and keeps the folder it is in. */
function install(file, restart) {
  installing = true;
  const p = spawn(file, ['--updated', '/S', ...(restart ? ['--force-run'] : [])], { detached: true, stdio: 'ignore' });
  p.on('error', (e) => { installing = false; if (restart) dialog.showErrorBox("The update didn't start", e.message); });
  p.on('spawn', () => { p.unref(); if (restart) app.quit(); });
}

function open() {
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 420, minHeight: 560, show: false, title: 'Sapphire',
    backgroundColor: '#0e0919', autoHideMenuBar: true, icon: path.join(here, '../public', mac ? 'icon-512.png' : 'sapphire.ico'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });
  win.on('session-end', () => { shuttingDown = true; });
  // Links open in the normal browser. The app window itself never leaves Sapphire.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (new URL(url).origin !== home) e.preventDefault(); });
  win.loadURL(door);
}

app.on('window-all-closed', () => { if (!mac) app.quit(); });
