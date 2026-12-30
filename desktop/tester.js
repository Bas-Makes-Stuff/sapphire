/* Opens an app from Build in a window nobody sees, the way a careful person would: look at it, make it as narrow as a
   phone, press the buttons, and write down what goes wrong. The window has no access to Sapphire, forgets everything
   afterwards, and can't open windows, download files or use the microphone. */
import { BrowserWindow, session } from 'electron';

const ROOM = 999; // a separate world for our own scripts, so an app can't mislead them
const MOST = 24; // buttons to press
const WHOLE_MS = 30e3;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const within = (p, ms, why) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(why)), ms); })]).finally(() => clearTimeout(t)); };

const LOOK = `(() => {
  const words = document.body?.innerText.trim().length || 0;
  const drawn = Boolean(document.querySelector('canvas, svg, img, video, input, button, textarea, select'));
  const over = document.documentElement.scrollWidth - innerWidth;
  let widest = '';
  if (over > 4) {
    const far = [...document.body.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > innerWidth + 4 && getComputedStyle(e).position !== 'fixed');
    const e = far[0]; // the outermost one
    if (e) widest = e.tagName.toLowerCase() + (e.id ? '#' + e.id : e.classList[0] ? '.' + e.classList[0] : '');
  }
  return { words, drawn, over, widest, canvas: Boolean(document.querySelector('canvas')) };
})()`;
const FILL = `(() => {
  const put = { number: '3', range: '3', date: '2027-01-15', time: '12:30', month: '2027-01', email: 'test@example.com', url: 'https://example.com', tel: '0612345678', color: '#336699' };
  for (const e of document.querySelectorAll('input:not([type=checkbox], [type=radio], [type=file], [type=button], [type=submit], [type=reset], [type=hidden]), textarea')) {
    if (!e.offsetParent || e.disabled || e.readOnly || e.value) continue;
    const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value');
    own.set.call(e, put[e.type] || 'Test');
    for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true }));
  }
})()`;
const PRESS = (i) => `(() => {
  const list = [...document.querySelectorAll('button, [role=button], [role=tab], summary, input[type=checkbox], input[type=radio], input[type=submit]')].filter((e) => e.getClientRects().length && !e.disabled);
  const e = list[${i}];
  if (!e) return null;
  const name = (e.innerText || e.value || e.getAttribute('aria-label') || e.title || e.id || 'a button').trim().replace(/\\s+/g, ' ').slice(0, 40);
  if (/print|download|export|full.?screen|share|import|upload/i.test(name)) return '';
  e.click();
  return name;
})()`;

let room;
/** A session of its own: nothing on disk, and no permissions at all. */
function ownRoom() {
  if (room) return room;
  room = session.fromPartition('build-test', { cache: false });
  room.setPermissionRequestHandler((_w, _p, done) => done(false));
  room.setPermissionCheckHandler(() => false);
  room.on('will-download', (e) => e.preventDefault());
  // Pressing every button must never really send, order or post something.
  room.webRequest.onBeforeRequest((d, done) => done({ cancel: !['GET', 'HEAD', 'OPTIONS'].includes(d.method) }));
  return room;
}

function hidden() {
  const w = new BrowserWindow({
    show: false, frame: false, skipTaskbar: true, useContentSize: true, width: 1280, height: 800,
    webPreferences: { session: ownRoom(), offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, disableDialogs: true, backgroundThrottling: false },
  });
  w.webContents.setAudioMuted(true);
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  return w;
}

/** A small picture of an app, for My apps. */
export async function picture(url) {
  const w = hidden();
  try {
    await within(w.webContents.loadURL(url), 8000, 'slow').catch(() => {});
    await wait(800);
    const image = await within(w.webContents.capturePage(), 4000, 'no picture');
    return image.isEmpty() ? null : image.resize({ width: 640, quality: 'best' }).toJPEG(80);
  } finally { if (!w.isDestroyed()) w.destroy(); }
}

/** Gives back what is wrong, pictures, and how many buttons were pressed. */
export async function look(url, signal) {
  const w = hidden();
  const wc = w.webContents;

  const problems = new Map(); // what went wrong -> when it first did
  let doing = 'when the app starts';
  let started = false;
  const add = (text) => { if (!problems.has(text)) problems.set(text, doing); };
  wc.on('console-message', (e) => {
    // No internet, or a message that was held back here, is no mistake of the app.
    if (e.level !== 'error' || /Failed to fetch|NetworkError|Load failed/.test(e.message)) return;
    const file = decodeURIComponent(String(e.sourceId || '').split('/').pop() || 'index.html');
    if (/^Uncaught /.test(e.message)) add(`${e.message.replace(/^Uncaught (\(in promise\) )?/, '').slice(0, 300)} (${file}, line ${e.lineNumber})`);
    // What an app writes down itself while it starts is worth knowing. Later it may be about the test text in its fields.
    else if (!started && !/net::ERR|Failed to load resource|Electron Security/i.test(e.message)) add(`${e.message.slice(0, 300)} (${file}, line ${e.lineNumber})`);
  });
  wc.on('render-process-gone', () => add('The app crashed'));
  const js = (code) => within(wc.executeJavaScriptInIsolatedWorld(ROOM, [{ code }]), 4000, 'frozen');
  const shots = [];
  const shoot = async (name) => {
    const image = await within(wc.capturePage(), 4000, 'no picture');
    if (!image.isEmpty()) shots.push({ name, url: `data:image/jpeg;base64,${image.toJPEG(72).toString('base64')}` });
  };
  const stop = () => { if (!w.isDestroyed()) w.destroy(); };
  signal?.addEventListener('abort', stop, { once: true });
  let pressed = 0;
  try {
    await within((async () => {
      await within(wc.loadURL(url), 12e3, 'slow').catch((e) => { if (e.message !== 'slow') throw e; });
      await wait(900);
      const wide = await js(LOOK);
      if (!wide.words && !wide.drawn) add('The page stays empty');
      if (wide.over > 4) add(`On a wide screen the page can be scrolled sideways${wide.widest ? `, because ${wide.widest} is too wide` : ''}`);
      await shoot('wide');
      w.setContentSize(390, 844);
      await wait(350);
      const phone = await js(LOOK);
      if (phone.over > 4) add(`On a phone 390 pixels wide the page can be scrolled sideways by ${phone.over} pixels${phone.widest ? `, because ${phone.widest} is too wide` : ''}`);
      await shoot('phone');
      w.setContentSize(1280, 800);
      await wait(250);
      started = true;
      doing = 'after filling in the fields';
      await js(FILL);
      await wait(80);
      for (let i = 0; i < MOST; i++) {
        doing = 'after pressing a button';
        const before = new Set(problems.keys());
        const name = await js(PRESS(i));
        if (name === null) break;
        if (!name) continue;
        pressed++;
        await wait(60);
        for (const p of problems.keys()) if (!before.has(p)) problems.set(p, `after pressing "${name}"`);
      }
      if (wide.canvas) {
        // Most likely a game: play for a moment.
        doing = 'while playing with the keyboard';
        for (const keyCode of ['Enter', 'Space', 'Up', 'Right', 'Down', 'Left']) { for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode }); await wait(120); }
        await wait(400);
        await shoot('playing');
      }
      await wait(150);
      await js('1');
    })(), WHOLE_MS, 'late');
  } catch (e) {
    if (signal?.aborted) throw signal.reason;
    if (e.message === 'frozen') add('The app freezes, so nothing on it reacts. Look for a loop that never ends');
    else if (e.message !== 'late' && !problems.size) throw e;
  } finally {
    signal?.removeEventListener('abort', stop);
    stop();
  }
  return { problems: [...problems].map(([text, at]) => (/^(On a|The (app|page)) /.test(text) ? `${text}.` : `Error ${at}: ${text}`)), shots, pressed };
}
