/* Checklists and tables in the chat you can use. The newest one of each title counts,
   and an open checklist stays in sight above the message box. */
import { h, icon, call, menu, toast } from './ui.js';
import { S, dockNote, openChat, proseOf, redraw } from './app.js';
import { bare, fillTable } from './grid.js';
import { markdown } from './md.js';
import { addStep, dropStep, setStep, steps, swap } from './live.js';

const keyOf = (b) => b.title && `${b.kind} ${bare(b.title).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`;
const read = new WeakMap(); // the checklists and tables of a message, until its text changes
function blocksOf(m) {
  if (m.role !== 'assistant' || m.live || !m.content) return [];
  const hit = read.get(m);
  if (hit?.content === m.content) return hit.list;
  const list = [];
  markdown(proseOf(m), null, list);
  read.set(m, { content: m.content, list });
  return list;
}
/** The message further down that has a newer version of this list or table. */
function newer(m, b) {
  const key = keyOf(b);
  const all = S.chat.messages;
  return key && all.slice(all.indexOf(m) + 1).findLast((x) => blocksOf(x).some((y) => keyOf(y) === key));
}
/** Messages above with an older version of something in this one, so they have to be drawn again. */
export function outdated(m) {
  const keys = new Set(blocksOf(m).map(keyOf).filter(Boolean));
  const all = S.chat.messages;
  return all.slice(0, all.indexOf(m)).filter((x) => blocksOf(x).some((b) => keys.has(keyOf(b))));
}

const cardOf = (m, i) => document.querySelector(`.thread [data-card="${m.id}-${i}"]`);
function show(m, i) {
  const el = cardOf(m, i);
  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el?.animate([{ borderColor: 'var(--ink-a)' }, {}], { duration: 1600 });
}

let saving = Promise.resolve();
/** Changes a list or table in the text of the answer, here and in the saved chat. */
function edit(m, blocks, b, to) {
  if (to === b.raw) return;
  const nth = blocks.slice(0, blocks.indexOf(b)).filter((x) => x.raw === b.raw).length;
  const next = swap(m.content, b.raw, to, nth);
  if (next === null) { toast("Couldn't change that."); return; }
  const { id } = S.chat;
  m.content = next;
  redraw(m);
  dockNote();
  saving = saving.then(() => call('PATCH', `chats/${id}/messages/${m.id}`, { from: b.raw, to, nth })).catch((e) => {
    toast(e.message);
    // What was saved is what counts.
    if (S.chat?.id === id && !S.live.has(id)) return openChat(id, { stay: true });
  });
}

const amount = (all) => `${all.filter((s) => s.state === 'done').length} of ${all.length}`;
/** The box to type a new step in, or the button for it. */
function adder(m, b, i, change) {
  const field = () => cardOf(m, i)?.querySelector('input.add-step');
  if (m.adding !== i) return h('button.add-step', { type: 'button', onclick: () => { m.adding = i; redraw(m); field()?.focus(); } }, icon('plus'), 'Add a step');
  const stop = () => { m.adding = null; redraw(m); };
  return h('input.input.add-step', { placeholder: 'New step', 'aria-label': 'New step', maxlength: 300,
    onkeydown: (e) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') { stop(); return; }
      if (e.key !== 'Enter' || !e.target.value.trim()) return;
      e.preventDefault();
      change(addStep(b.raw, e.target.value));
      field()?.focus();
    },
    onblur: (e) => { const el = e.target; setTimeout(() => { if (el.isConnected && !el.value.trim() && document.activeElement !== el) stop(); }, 120); } });
}
function checklist(box, m, b, i, change) {
  const all = steps(b.raw);
  const usable = !m.live && m.id;
  box.querySelectorAll('li.task').forEach((li, n) => {
    const s = all[n];
    if (!s) return;
    li.classList.add(s.state);
    if (!usable) return;
    const flip = () => change(setStep(b.raw, n, s.state === 'done' ? 'todo' : 'done'));
    li.querySelector('.box').replaceWith(h('button.box', { type: 'button', role: 'checkbox', 'aria-checked': { todo: 'false', doing: 'mixed', done: 'true' }[s.state], 'aria-label': bare(s.text), 'data-key': `s${i}-${n}`, onclick: flip }, s.state === 'done' ? icon('check') : null));
    li.addEventListener('click', (e) => { if (e.target.closest('li') === li && !e.target.closest('button, a, code') && !getSelection().toString()) flip(); });
    const more = h('button.icon-btn.step-more', { type: 'button', 'aria-label': `Options for ${bare(s.text)}`, 'aria-haspopup': 'menu', onclick: (e) => menu(e.currentTarget, [
      s.state === 'doing' ? { icon: 'x', label: 'Not busy with this', run: () => change(setStep(b.raw, n, 'todo')) } : { icon: 'clock', label: 'Busy with this', run: () => change(setStep(b.raw, n, 'doing')) },
      all.length > 1 && { icon: 'trash', label: 'Remove step', danger: true, run: () => change(dropStep(b.raw, n)) },
    ]) }, icon('dots'));
    const inner = li.querySelector(':scope > ul, :scope > ol');
    if (inner) inner.before(more); else li.append(more);
  });
  const done = all.filter((s) => s.state === 'done').length;
  return [h('header', h('b', bare(b.title || 'Checklist')), h('small', done === all.length ? 'All done' : amount(all))),
    h('div.bar', h('i', { style: `width:${Math.round(done / all.length * 100)}%` })), box, usable && adder(m, b, i, change)];
}

/** The newest open checklist of this chat, for the line above the message box. */
export function trackNote() {
  const m = S.chat.messages.findLast((x) => blocksOf(x).some((b) => b.kind === 'list'));
  if (!m) return null;
  const list = blocksOf(m);
  const i = list.findLastIndex((b) => b.kind === 'list');
  const all = steps(list[i].raw);
  const next = all.find((s) => s.state === 'doing') || all.find((s) => s.state === 'todo');
  const card = cardOf(m, i);
  if (!next || !card) return null;
  const el = h('button.track', { type: 'button', title: 'Show the checklist', hidden: true, onclick: () => show(m, i) }, icon('list'), h('b', bare(list[i].title || 'Checklist')), h('span.count', amount(all)), h('span.next', `Next: ${bare(next.text)}`));
  // Only when the list itself is out of sight.
  const eye = new IntersectionObserver(([e]) => { if (card.isConnected && el.isConnected) el.hidden = e.isIntersecting; else eye.disconnect(); }, { threshold: 0.15 });
  requestAnimationFrame(() => eye.observe(card));
  return el;
}

/** Turns the checklists and tables in a drawn answer into cards. */
export function enliven(el, m, blocks) {
  blocks.forEach((b, i) => {
    const box = el.querySelector(`[data-live="${i}"]`);
    if (!box) return;
    // The line above it becomes its title.
    const above = box.previousElementSibling;
    if (b.title && above && bare(above.textContent).replace(/:$/, '') === bare(b.title).replace(/:$/, '')) above.remove();
    const spot = document.createComment('');
    box.replaceWith(spot);
    const later = !m.live && newer(m, b);
    if (later) {
      spot.replaceWith(h('button.older', { type: 'button', onclick: () => show(later, blocksOf(later).findIndex((x) => keyOf(x) === keyOf(b))) }, icon(b.kind === 'list' ? 'list' : 'table'), h('b', bare(b.title)), h('span', 'The newest version is further down')));
      return;
    }
    const change = (raw) => edit(m, blocks, b, raw);
    const find = (key) => cardOf(m, i)?.querySelector(`[data-key="${key}"]`);
    const kids = b.kind === 'list' ? checklist(box, m, b, i, change)
      : [m.live || !m.id ? b.title && h('header', h('b', bare(b.title))) : h('header', h('b', bare(b.title || 'Table')), fillTable(box, b, i, change, find)), box];
    spot.replaceWith(h(`section.card.${b.kind}-card`, { 'data-card': `${m.id}-${i}`, 'aria-label': bare(b.title || (b.kind === 'list' ? 'Checklist' : 'Table')) }, kids));
  });
}
