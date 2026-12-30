/* An app from Build in a window of its own. The app runs in the same sandbox as next to the chat. */
import { h, call } from './ui.js';
import { dress, themeOf } from './look.js';
import { keepData, saved } from './keep.js';

const id = Number(location.hash.slice(1));
const root = document.getElementById('run');
let frame;
let bar;

function say(text, label, run) {
  bar?.remove();
  bar = h('div.run-bar', { role: 'status' }, h('span', { title: text }, text), h('button.btn.small.main', { type: 'button', onclick: run }, label), h('button.btn.small', { type: 'button', onclick: () => { bar.remove(); bar = null; } }, 'Close'));
  root.prepend(bar);
}
const toBuild = () => call('POST', 'quick', { open: id }).catch(() => {});

async function start() {
  frame?.remove();
  bar?.remove();
  bar = null;
  await saved(id);
  try {
    const { url } = await call('POST', `chats/${id}/preview`, {});
    frame = h('iframe', { src: url, title: 'App', sandbox: 'allow-scripts allow-forms allow-modals allow-pointer-lock', allow: '' });
    frame.addEventListener('load', () => frame.focus());
    root.append(frame);
  } catch (e) { say(e.message, 'Try again', start); }
}

addEventListener('message', (e) => {
  if (!frame || e.source !== frame.contentWindow || !e.data?.sapphirePreview) return;
  const { store, error } = e.data;
  if (store && typeof store === 'object') keepData(id, store);
  if (typeof error === 'string' && !bar) say(`This app has a problem: ${error}`, 'Open in Build', toBuild);
});
// The app was changed in its chat. It goes on until the user is ready for the new one.
addEventListener('app-changed', () => say('There is a new version of this app.', 'Restart', start));

const { user } = await call('GET', 'state');
dress(user?.prefs || {});
document.documentElement.dataset.theme = themeOf(user?.prefs || {});
start();
