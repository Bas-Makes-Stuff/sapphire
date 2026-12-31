/* How much of a chat still goes along with a question, how much it took so far, and making it smaller. */
import { h, icon, call, about, toast, pop, closePop, spin } from './ui.js';
import { S, openChat, dockNote, drawThread, drawTop } from './app.js';
import { openSettings } from './settings.js';
import { markdown } from './md.js';

export const short = (n) => (n < 1000 ? String(Math.round(n)) : n < 1e4 ? `${(n / 1000).toFixed(1)}k` : n < 1e6 ? `${Math.round(n / 1000)}k` : `${(n / 1e6).toFixed(1)}M`);
const now = () => (S.ctx?.id === S.chat?.id ? S.ctx : null);
const part = (c) => Math.min(1, c.size / c.room);
let working = null;

export async function loadContext() {
  const c = S.chat;
  if (S.view !== 'chat' || c.id == null) return;
  try { const r = await call('GET', `chats/${c.id}/context`); if (S.chat === c) { S.ctx = { id: c.id, ...r }; drawTop(); dockNote(); if (r.tidying) waitTidy(c); } } catch { /* the meter is not worth an error */ }
}

/** The start of the chat is being summed up in the background. Shows where that ends once it is there. */
async function waitTidy(c) {
  const r = await call('GET', `chats/${c.id}/compact`).catch(() => null);
  if (!r || S.chat !== c || S.live.has(c.id)) return;
  if (r.summary_to !== c.summary_to) { Object.assign(c, r); drawThread(); }
  loadContext();
}

/** The ring at the top right. */
export function meterButton() {
  const c = now();
  if (!c?.parts) return null;
  const full = part(c);
  const label = `${Math.round(full * 100)}% of the room for messages is used`;
  return h(`button.meter${c.dropped ? '.over' : full > 0.8 ? '.near' : ''}`, { type: 'button', title: label, 'aria-label': label, 'aria-haspopup': 'dialog', onclick: (e) => pop(e.currentTarget, details(c), { align: 'right' }) }, h('i', { style: `--part:${full}` }), h('span', `${Math.round(full * 100)}%`));
}

const NAMES = { rules: 'Rules every AI gets', messages: 'Messages', summary: 'Summary of the start', files: 'Files in this chat', docs: 'Files you added', knowledge: 'From the project files', project: 'Project instructions and chats', memory: 'Memory and preferences' };
function details(c) {
  const total = Object.values(c.parts).reduce((a, b) => a + b, 0);
  const rows = Object.entries(NAMES).filter(([k]) => c.parts[k] > 0).sort((a, b) => c.parts[b[0]] - c.parts[a[0]]);
  const spent = (x) => [`${short(x.sent)} sent`, `${short(x.got)} received`, x.cost > 0 && about(x.cost)].filter(Boolean).join(', ');
  const saver = c.room < 60000;
  return h('div.meter-box', { role: 'dialog', 'aria-label': 'Room in this chat' },
    h('div.meter-head', h('b', 'Messages that go along'), h('span', `${short(Math.min(c.size, c.room) / 4)} of ${short(c.room / 4)} tokens`)), h('div.meter-bar', h('i', { style: `width:${part(c) * 100}%` })),
    c.dropped ? h('p.hint', `${c.dropped} older ${c.dropped === 1 ? 'message does' : 'messages do'} not fit, so the AIs don't see ${c.dropped === 1 ? 'it' : 'them'}.`) : null,
    h('dl', h('div.sum', h('dt', 'One question to one AI'), h('dd', `about ${short(total)}`)), rows.map(([k, label]) => h('div', h('dt', label), h('dd', short(c.parts[k]))))),
    h('dl', h('div', h('dt', 'This chat so far'), h('dd', spent(c))), c.project ? h('div', h('dt', `This project, ${c.project.chats} ${c.project.chats === 1 ? 'chat' : 'chats'}`), h('dd', spent(c.project))) : null),
    c.can ? h('button.btn.small.main', { type: 'button', disabled: Boolean(working) || S.live.has(c.id), onclick: () => { closePop(); compactNow(); } }, 'Compact earlier messages') : null,
    h('p.hint', c.can ? 'An AI sums up the start of the chat, and from then on only the summary goes along. You keep every message.' : 'When this chat gets long, a free AI sums up its start, so nothing is forgotten.'),
    h('p.hint', 'All counts are estimates.', saver ? [' ', h('button.link', { type: 'button', onclick: () => { closePop(); openSettings('models'); } }, 'Set Usage to Full'), ' for four times the room.'] : null));
}

/** Above the message box, only when messages are being left out. */
export function roomNote() {
  if (working !== null && working === S.chat?.id) return h('p.room-note', spin(), 'Summing up the start of this chat');
  const c = now();
  if (!c?.dropped || !c.can || c.tidying || S.live.has(S.chat.id)) return null;
  return h('p.room-note', icon('gauge'), h('span', "The start of this chat no longer fits, so the AIs don't see it."), h('button.btn.small', { type: 'button', onclick: compactNow }, 'Compact'));
}

async function compactNow() {
  const id = S.chat.id;
  if (working) return;
  working = id;
  dockNote();
  try {
    const r = await call('POST', `chats/${id}/compact`, { model: S.model });
    toast(`${r.messages} messages are now about ${short(r.after)} tokens instead of ${short(r.before)}.`, 4500);
  } catch (e) { toast(e.message, 5000); }
  working = null;
  if (S.view === 'chat' && S.chat.id === id) await openChat(id, { stay: true }); else dockNote();
}

/** The line in the chat up to where the messages are summed up. */
export function cutLine() {
  return h('details.cut', h('summary', h('span', 'Everything above goes along as a summary')),
    h('div', h('div.md', { html: markdown(S.chat.summary) }), h('button.btn.small', { type: 'button', onclick: async () => { const { id } = S.chat; try { await call('DELETE', `chats/${id}/compact`); if (S.chat?.id === id) await openChat(id, { stay: true }); } catch (e) { toast(e.message); } } }, 'Send the messages in full again')));
}
