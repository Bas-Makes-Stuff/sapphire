import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, Menu, Notification, Tray, clipboard, globalShortcut, screen, shell, dialog, session, systemPreferences } from 'electron';
import * as tester from './tester.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const mac = process.platform === 'darwin';
let win;
let box; // the small window of Quick ask
let tray;
let quitting = false; // really stopping, not just closing the window
let home;
let door; // the address that lets this window in
let setup; // what is remembered about this computer: { getSetup, saveSetup }

app.setName('Sapphire');
// Run from its source it has an id of its own, or Windows would show the installed Sapphire with Electron's name and icon.
if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? 'app.sapphire.desktop' : 'app.sapphire.source');

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) show(); });
  app.on('before-quit', () => { quitting = true; });
  app.whenReady().then(launch).catch((e) => { dialog.showErrorBox("Sapphire couldn't start", String(e?.message || e)); app.quit(); });
}

async function launch() {
  // The name, chats and encrypted keys live in the user's own app folder.
  process.env.SAPPHIRE_DATA ||= path.join(app.getPath('userData'), 'library');
  const { start } = await import('../server/index.js');
  const { installOnClose } = await import('../server/updates.js');
  setup = await import('../server/config.js');
  const { getSetup, saveSetup } = setup;
  const served = await start(0, { quick, tester, apps, notify, ...(app.isPackaged ? { install } : {}) });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); if (!installing && !shuttingDown) installOnClose(); });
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
  app.on('activate', show);
  if (mac) return; // closed windows stay in the Dock there
  tray = new Tray(path.join(here, '../public/sapphire.ico'));
  tray.setToolTip('Sapphire');
  trayMenu();
  tray.on('click', show);
  // Said once, so nobody wonders where Sapphire went.
  win.on('hide', () => {
    if (quitting || getSetup().trayTold) return;
    saveSetup({ trayTold: true });
    tray.displayBalloon({ title: 'Sapphire is still running', content: 'Click the gem next to the clock to open it. Right-click it to quit.' });
  });
}

/** Quit only works from here on Windows, because closing the window keeps Sapphire running. */
function trayMenu() {
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Sapphire', click: show }, ...(asking.on ? [{ label: 'Quick ask', accelerator: asking.works ? SHORTCUT : undefined, click: openBox }] : []),
    { type: 'separator' }, { label: 'Quit', click: () => app.quit() },
  ]));
}

/* ---------- Quick ask ---------- */

const SHORTCUT = 'CommandOrControl+Shift+Space';
const asking = { on: false, works: false };
/** What the server uses to switch Quick ask on and off, and to move between its box and the big window. */
const quick = {
  set(on) {
    if (on === asking.on) return;
    globalShortcut.unregister(SHORTCUT);
    asking.on = on;
    // Another program may have the same shortcut already.
    asking.works = on && globalShortcut.register(SHORTCUT, () => { if (box?.isVisible()) box.hide(); else openBox(); });
    if (!on) box?.hide();
    trayMenu();
  },
  state: () => ({ ...asking, keys: `${mac ? 'Command' : 'Ctrl'}+Shift+Space` }),
  hide: () => box?.hide(),
  open(chat) { box?.hide(); showChat(chat); },
};
function showChat(chat) {
  show();
  const go = () => win.webContents.executeJavaScript(`location.hash = 'chat=${Number(chat)}'`).catch(() => {});
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', go); else go();
}

const told = new Set(); // notifications on screen: without this they are cleaned up before they can be clicked
/** Says that a long answer is done, when the user is doing something else. */
function notify({ chat, title, text }) {
  if (win?.isFocused() || box?.isVisible() || !Notification.isSupported()) return;
  const n = new Notification({ title: text, body: title, icon: mac ? undefined : path.join(here, '../public/icon-192.png') });
  told.add(n);
  n.on('click', () => { told.delete(n); showChat(chat); });
  for (const over of ['close', 'failed']) n.on(over, () => told.delete(n));
  n.show();
}
/** Shows the box in the upper part of the screen the mouse is on. */
function openBox() {
  if (!home || !win) return;
  const { x, y, width, height } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const wide = Math.min(660, width - 40);
  const place = () => box.setPosition(Math.round(x + (width - wide) / 2), Math.round(y + height * 0.2));
  if (box) { place(); box.show(); return; }
  box = new BrowserWindow({
    width: wide, height: 76, show: false, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, title: 'Quick ask', backgroundColor: '#17171a',
    webPreferences: { ...SAFE, enablePreferredSizeMode: true },
  });
  box.setAlwaysOnTop(true, 'pop-up-menu');
  if (mac) box.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  // The window is as tall as what is in it.
  box.webContents.on('preferred-size-changed', (_e, size) => { if (size.height > 0) box.setContentSize(wide, Math.min(Math.max(size.height, 64), 620)); });
  box.on('close', (e) => { if (!quitting && !shuttingDown) { e.preventDefault(); box.hide(); } });
  box.on('closed', () => { box = null; });
  box.once('ready-to-show', () => { place(); box.show(); });
  stayInside(box);
  box.loadURL(`${home}/quick.html`);
}

/* ---------- apps from Build in a window of their own ---------- */

const running = new Map(); // chat -> its window
const apps = {
  isOpen: (id) => running.has(id),
  async open(id, name) {
    if (running.get(id)?.leaving) await apps.close(id);
    const old = running.get(id);
    if (old) { old.w.setTitle(name); if (old.w.isMinimized()) old.w.restore(); old.w.show(); old.w.focus(); return; }
    const w = new BrowserWindow({
      width: 1000, height: 760, minWidth: 340, minHeight: 320, show: false, title: name, autoHideMenuBar: true, icon: path.join(here, '../public', mac ? 'icon-512.png' : 'sapphire.ico'),
      webPreferences: { ...SAFE, backgroundThrottling: false },
    });
    const app = { w, leaving: false };
    running.set(id, app);
    w.on('page-title-updated', (e) => e.preventDefault());
    w.once('ready-to-show', () => { if (!app.leaving) w.show(); });
    // What was typed a moment ago is still on its way to the library, so the window goes out of sight first.
    w.on('close', (e) => {
      if (quitting || shuttingDown) return;
      e.preventDefault();
      if (app.leaving) return;
      app.leaving = true;
      w.hide();
      setTimeout(() => { if (!w.isDestroyed()) w.destroy(); }, 500);
    });
    w.on('closed', () => { running.delete(id); win?.webContents.executeJavaScript(`dispatchEvent(new CustomEvent('app-closed', { detail: ${Number(id)} }))`).catch(() => {}); });
    stayInside(w);
    w.loadURL(`${home}/run.html#${Number(id)}`);
  },
  close: (id) => new Promise((done) => { const app = running.get(id); if (!app) { done(); return; } app.w.once('closed', () => done()); app.w.close(); }),
  changed: (id) => { running.get(id)?.w.webContents.executeJavaScript("dispatchEvent(new Event('app-changed'))").catch(() => {}); },
};

let installing = false;
let shuttingDown = false; // Windows itself is closing: no time to install anything
/** Runs a checked Windows installer. It waits for Sapphire to close and keeps the folder it is in. */
function install(file, restart) {
  installing = true;
  const p = spawn(file, ['--updated', '/S', ...(restart ? ['--force-run'] : [])], { detached: true, stdio: 'ignore' });
  p.on('error', (e) => { installing = false; if (restart) dialog.showErrorBox("The update didn't start", e.message); });
  p.on('spawn', () => { p.unref(); if (restart) { comeBack(p.pid); app.quit(); } });
}
/** Waits outside Sapphire until the installer is done, and opens Sapphire if that didn't happen yet. */
function comeBack(installer) {
  const script = "Wait-Process -Id $env:SAPPHIRE_WAIT -Timeout 300 -ErrorAction SilentlyContinue; Start-Sleep 2; for ($i = 0; $i -lt 20 -and -not (Test-Path -LiteralPath $env:SAPPHIRE_EXE); $i++) { Start-Sleep 1 }; if (-not (Get-Process | Where-Object { $_.Path -eq $env:SAPPHIRE_EXE })) { Start-Process -FilePath $env:SAPPHIRE_EXE }";
  const system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  // Through "start", because PowerShell doesn't run at all when it is detached directly.
  const p = spawn(path.join(system, 'cmd.exe'), ['/d', '/c', 'start', '""', '/min', `"${path.join(system, 'WindowsPowerShell/v1.0/powershell.exe')}"`, '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', `"${script}"`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true, cwd: app.getPath('temp'), env: { ...process.env, SAPPHIRE_WAIT: String(installer), SAPPHIRE_EXE: process.execPath } });
  p.on('error', () => {}); // the installer opens Sapphire too
  p.unref();
}

function show() {
  if (!win) { if (home) open(); return; }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

const SAFE = { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true };
/** What a right-click offers: help with spelling, and cut, copy and paste. */
function rightClick(w) {
  w.webContents.on('context-menu', (_e, p) => {
    const can = p.editFlags;
    const items = [
      ...p.dictionarySuggestions.slice(0, 5).map((label) => ({ label, click: () => w.webContents.replaceMisspelling(label) })),
      ...(p.misspelledWord ? [{ label: 'Add to dictionary', click: () => w.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: 'separator' }] : []),
      ...(p.isEditable ? [{ role: 'cut', enabled: can.canCut }, { role: 'copy', enabled: can.canCopy }, { role: 'paste', enabled: can.canPaste }, { type: 'separator' }, { role: 'selectAll' }] : p.selectionText.trim() ? [{ role: 'copy' }] : []),
      ...(/^https?:/.test(p.linkURL) && !p.linkURL.startsWith(home) ? [{ label: 'Copy link', click: () => clipboard.writeText(p.linkURL) }] : []),
      ...(p.mediaType === 'image' && p.hasImageContents ? [{ label: 'Copy picture', click: () => w.webContents.copyImageAt(p.x, p.y) }] : []),
    ];
    if (items.length) Menu.buildFromTemplate(items).popup({ window: w });
  });
}
/** Links open in the normal browser. A window of the app itself never leaves Sapphire. */
function stayInside(w) {
  rightClick(w);
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', (e, url) => { if (new URL(url).origin !== home) e.preventDefault(); });
}

/** Where the window was last time, as long as that is still on a screen. */
function lastPlace() {
  const was = setup.getSetup().window;
  const seen = was && screen.getAllDisplays().some(({ workArea: a }) => was.x + was.width > a.x + 120 && was.x < a.x + a.width - 120 && was.y >= a.y - 20 && was.y < a.y + a.height - 80);
  if (seen) return was;
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  return { width: Math.min(1320, width - 40), height: Math.min(860, height - 40) };
}
let placing;
/** Remembers it a moment after the last change. */
function keepPlace() {
  clearTimeout(placing);
  placing = setTimeout(() => { if (win && !win.isMinimized() && !win.isFullScreen() && win.isVisible()) setup.saveSetup({ window: { ...win.getNormalBounds(), max: win.isMaximized() } }); }, 600);
}

let fell = 0;
function open() {
  const { max, ...place } = lastPlace();
  win = new BrowserWindow({
    ...place, minWidth: 420, minHeight: 560, show: false, title: 'Sapphire',
    backgroundColor: '#0c0c0e', autoHideMenuBar: true, icon: path.join(here, '../public', mac ? 'icon-512.png' : 'sapphire.ico'),
    webPreferences: SAFE,
  });
  win.once('ready-to-show', () => { if (max) win.maximize(); win.show(); });
  for (const change of ['resize', 'move', 'maximize', 'unmaximize']) win.on(change, keepPlace);
  // When the page itself breaks down, it comes back once instead of staying white.
  win.webContents.on('render-process-gone', (_e, { reason }) => { if (quitting || reason === 'clean-exit' || Date.now() - fell < 2e4) return; fell = Date.now(); win?.loadURL(door); });
  win.on('closed', () => { win = null; });
  win.on('query-session-end', () => { shuttingDown = true; });
  win.on('session-end', () => { shuttingDown = true; });
  // Closing puts Sapphire away. An answer that is being written goes on.
  win.on('close', (e) => { if (!quitting && !shuttingDown) { e.preventDefault(); win.hide(); } });
  stayInside(win);
  win.loadURL(door);
}

app.on('window-all-closed', () => { if (!mac) app.quit(); });
