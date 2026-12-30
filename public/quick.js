/* Quick ask: the small box that opens over other programs. What is asked here is a normal chat in Sapphire. */
import { h, icon, call, stream, copy, creditNote } from './ui.js';
import { splitBuild, toCopy } from './answer.js';
import { dress, themeOf } from './look.js';
import { markdown } from './md.js';
import { moodOf, sapphOrGem } from './sapph.js';

const root = document.getElementById('quick');
let prefs = {};
let chat = null; // the chat of this box, once something was asked
let live = null; // the answer that is being written
let answer = null;

const input = h('textarea', { rows: 1, placeholder: 'Ask anything', 'aria-label': 'Ask anything', maxlength: 20000 });
const send = h('button.send', { type: 'button', onclick: () => (live ? live.abort() : ask()) });
const face = h('div.quick-face');
const out = h('div.quick-out', { hidden: true, 'aria-live': 'polite' });
const hide = () => call('POST', 'quick', { hide: true }).catch(() => {});
const fit = () => { input.style.height = 'auto'; input.style.height = `${input.scrollHeight}px`; };

function draw() {
  send.replaceChildren(icon(live ? 'stop' : 'up'));
  send.setAttribute('aria-label', live ? 'Stop' : 'Ask');
  send.disabled = !live && !input.value.trim();
  face.replaceChildren(sapphOrGem(!answer?.error ? answer && !live ? 'happy' : 'calm' : moodOf(answer.error)));
  out.hidden = !answer;
  if (!answer) return;
  const { prose, files } = splitBuild(answer.text);
  const words = prose || (files.length ? 'I made a file. Open it in Sapphire to see it.' : '');
  const near = out.scrollHeight - out.scrollTop - out.clientHeight < 60;
  const top = out.scrollTop;
  out.replaceChildren(...[
    h('p.quick-asked', answer.asked),
    answer.paid && creditNote(answer.paid),
    words ? h('div.md', { html: markdown(words, answer.sources) }) : live ? h('div.thinking', h('img.gem-live', { src: '/icon-192.png', alt: '' }), h('span.busy', answer.stage || 'Thinking')) : null,
    answer.error && h('div.problem', h('span', answer.error)),
    !live && h('div.quick-foot', h('small', answer.by), words && answer.text ? h('button.btn.small', { type: 'button', onclick: () => copy(toCopy(answer.text)) }, icon('copy'), 'Copy') : null,
      chat && h('button.btn.small', { type: 'button', onclick: () => call('POST', 'quick', { open: chat }).catch(() => {}) }, icon('open'), 'Open in Sapphire')),
  ].filter(Boolean));
  out.scrollTop = near && live ? out.scrollHeight : top;
}

async function ask() {
  const text = input.value.trim();
  if (!text || live) return;
  const mine = answer = { asked: text, text: '' };
  const stop = live = new AbortController();
  input.value = '';
  input.placeholder = 'Ask something else about it';
  fit();
  draw();
  let wait;
  const soon = () => { wait ??= setTimeout(() => { wait = null; if (answer === mine) draw(); }, 80); };
  try {
    await stream('ask', { chatId: chat ?? undefined, mode: 'chat', model: prefs.model || 'fusion', effort: prefs.effort === 'auto' ? undefined : prefs.effort, web: false, text }, stop.signal, {
      chat: (d) => { chat = d.id; }, stage: (d) => { mine.stage = d.done ? null : d.label; }, text: (d) => { mine.text += d; }, sources: (d) => { mine.sources = d; }, paid: (d) => { mine.paid = d; },
      done: (d) => { Object.assign(mine, { text: d.content ?? mine.text, by: d.model, error: d.error, over: true }); }, any: soon,
    });
    if (!mine.over) mine.error = 'The connection broke before the answer was finished.';
  } catch (e) { if (!stop.signal.aborted) mine.error = e.message; }
  clearTimeout(wait);
  live = null;
  draw();
  input.focus();
}

/** A clean box every time it opens, unless an answer is still on its way. */
async function fresh() {
  const user = (await call('GET', 'state').catch(() => null))?.user;
  prefs = user?.prefs || {};
  dress(prefs);
  document.documentElement.dataset.theme = themeOf(prefs);
  if (!live) { chat = null; answer = null; input.value = ''; input.placeholder = 'Ask anything'; fit(); }
  draw();
  input.focus();
}

input.addEventListener('input', () => { fit(); send.disabled = !live && !input.value.trim(); });
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(); } });
addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); hide(); } });
addEventListener('blur', () => { if (!answer && !input.value) hide(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) fresh(); });
addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-copy-code]');
  if (b) copy(b.closest('.code').querySelector('pre').textContent);
  // Links to places in Sapphire only work in the big window.
  if (e.target.closest?.('[data-go]') && chat) call('POST', 'quick', { open: chat }).catch(() => {});
});
root.append(h('div.quick-line', face, input, send), out);
fresh();
