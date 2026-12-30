/* The answers Fusion got, next to the one it made of them. The user can keep any of them. */
import { h, icon, call, toast } from './ui.js';
import { markdown } from './md.js';
import { draftText } from './answer.js';
import { S, redraw } from './app.js';
import { loadContext } from './meter.js';

/** In Build the drafts are plans, so there is nothing to choose between. */
export const canCompare = (m) => S.chat.mode !== 'build' && !m.live && m.id && m.panel?.some((p) => p.text);
const hasFiles = (t) => /<file\s/.test(t);

async function keep(m, id) {
  try {
    const now = await call('PATCH', `chats/${S.chat.id}/messages/${m.id}`, { keep: id });
    delete m.fused;
    delete m.kept;
    Object.assign(m, now, { compare: false });
    redraw(m);
    loadContext();
  } catch (e) { toast(e.message); }
}
export const combinedAgain = (m) => h('button.btn.small.bare', { type: 'button', title: 'Put the combined answer back', onclick: () => keep(m, null) }, icon('merge'), 'Combined answer');

export function compareView(m) {
  const combined = m.fused ?? m.content;
  // Files belong to the answer that made them.
  const free = !hasFiles(combined);
  const column = (name, about, text, id) => {
    const on = (m.kept || null) === id;
    return h(`section${on ? '.on' : ''}`, { 'aria-label': name }, h('header', h('div', h('b', name), about && h('small', about)),
      on ? h('span.tag.plan', 'In the chat') : free && !hasFiles(text) ? h('button.btn.small', { type: 'button', onclick: () => keep(m, id) }, 'Keep this one') : null),
    h('div.md', { html: markdown(draftText(text), m.sources) }));
  };
  const writer = m.panel.find((p) => p.writer);
  return h('div.compare', { role: 'group', 'aria-label': 'All answers' }, column('Combined answer', writer && `Written by ${writer.name}`, combined, null), m.panel.filter((p) => p.text).map((p) => column(p.name, null, p.text, p.id)));
}
