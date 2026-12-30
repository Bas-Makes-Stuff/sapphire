import { icon } from './icons.js';
import { sapph } from './sapph.js';

export { icon };

/** h('button.btn.main', { onclick }, 'Save') */
export function h(spec, props, ...kids) {
  const [name, ...cls] = spec.split('.');
  const [tag, id] = name.split('#');
  const el = document.createElement(tag || 'div');
  if (id) el.id = id;
  if (cls.length) el.className = cls.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((x) => x != null && x !== false));
  return el;
}

/* ---------- motion ---------- */

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// Parts of a live message are redrawn many times a second. Starting each loop at the shared
// clock keeps spinners turning smoothly instead of jumping back to the start.
const phase = (ms) => `animation-delay:-${Math.round(performance.now() % ms)}ms`;
export const spin = () => h('i.spin', { style: phase(800) });

const STAY = 1000; // how long a line can be read at least, before the next one takes its place
const TURN = 1500; // when there is more to tell about the same step, the lines take turns
const FADE = 520;
/** One line about what happens now, which fades over to the next. `state` keeps where it was, so it can be drawn again at any
    moment, and `again` is called when it is time for the next line. Without `lines` the last ones stay. */
export function nowLine(state, lines, again) {
  const t = performance.now();
  const key = lines?.join('\n');
  const n = state.now ??= { lines: lines || ['Reading your question'], at: 0, text: '', gone: '', from: 0 };
  const fresh = key !== undefined && key !== n.lines.join('\n');
  const due = () => (fresh && n.key !== key ? STAY : n.lines.length > 1 ? TURN : Infinity);
  if (!n.text || t - n.at >= due()) {
    if (fresh) Object.assign(n, { lines, key, turn: 0 }); else n.turn = n.text ? ((n.turn || 0) + 1) % n.lines.length : 0;
    const text = n.lines[n.turn];
    if (text !== n.text) Object.assign(n, { gone: n.text, text, from: t });
    n.at = t;
  }
  clearTimeout(n.timer);
  if (due() < Infinity) n.timer = setTimeout(again, Math.max(due() - (t - n.at), 0) + 20);
  const age = Math.min(t - n.from, 5000);
  const style = `animation-delay:-${Math.round(age)}ms`;
  return h('span.now', n.gone && age < FADE ? h('span.gone', { style, 'aria-hidden': 'true' }, n.gone) : null, h('span.come', { style, title: n.text }, n.text));
}
/** The breathing gem, with what happens now under it. */
export const thinking = (state, lines, again) => h('div.thinking', { role: 'status' }, h('img.gem-live', { src: '/icon-192.png', alt: '', style: phase(2400) }), h('div', h('span.busy', { style: phase(1800) }, 'Thinking'), nowLine(state, lines, again)));

const places = new Map();
/** Slides the highlight from where it was in this group to the chosen one, sideways or down. `jump` only remembers the place. */
export function glide(group, key, { on: chosen = '[aria-pressed=true]', jump } = {}) {
  queueMicrotask(() => {
    const on = group.isConnected && group.querySelector(chosen);
    if (!on) return;
    const now = { left: on.offsetLeft, top: on.offsetTop, right: on.offsetLeft + on.offsetWidth, bottom: on.offsetTop + on.offsetHeight };
    const was = places.get(key);
    places.set(key, now);
    if (!was || jump || still() || (was.left === now.left && was.top === now.top)) return;
    on.animate([{ inset: `${was.top - now.top}px ${now.right - was.right}px ${now.bottom - was.bottom}px ${was.left - now.left}px` }, { inset: '0px' }], { duration: 260, easing: 'cubic-bezier(.22, 1, .36, 1)', pseudoElement: '::before' });
  });
  return group;
}

const leave = (el, ms, done) => { el.classList.add('bye'); setTimeout(() => { el.remove(); done?.(); }, still() ? 0 : ms); };

/** A line at the bottom that goes away by itself. With a mood, Sapph comes along. */
export function toast(text, options = {}) {
  const { ms = 3200, mood } = typeof options === 'number' ? { ms: options } : options;
  const t = h('div.toast', mood && sapph(mood), h('span', text));
  const box = document.getElementById('toasts');
  box.append(t);
  // Reopening moves it above any open dialog.
  if (box.matches(':popover-open')) box.hidePopover();
  box.showPopover();
  setTimeout(() => leave(t, 200, () => { if (!box.childElementCount) box.hidePopover(); }), ms);
}

async function request(method, url, body, signal) {
  const file = body instanceof Blob;
  let res;
  try {
    res = await fetch(`/api/${url}`, { method, headers: body === undefined || file ? {} : { 'Content-Type': 'application/json' }, body: file || body === undefined ? body : JSON.stringify(body), signal });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new Error('Sapphire lost its connection. Restart the app.');
  }
  if (res.ok) return res;
  const j = await res.json().catch(() => ({}));
  throw Object.assign(new Error(j.error || 'Something went wrong.'), { status: res.status, need: j.need });
}
export const call = async (...a) => (await request(...a)).json().catch(() => ({}));
/** Asks for something that arrives in parts and hands each part to `on`, by its type. */
export async function stream(url, body, signal, on) {
  const reader = (await request('POST', url, body, signal)).body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    const parts = (rest + value).split('\n\n');
    rest = parts.pop();
    for (const p of parts) { const e = JSON.parse(p.slice(6)); on[e.type]?.(e.data); }
    on.any?.();
  }
}
/** An amount in dollars, short. */
export const money = (n) => (n > 0 && n < 0.01 ? 'under $0.01' : `$${n.toFixed(2)}`);
export const about = (n) => (n < 0.01 ? money(n) : `about ${money(n)}`);
const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);
/** Says that AIs may cost credit, and from which account. `paid` is a list of { name, from }. */
export function creditNote(paid) {
  const from = [...new Set(paid.map((x) => x.from))];
  return h('p.credit', { role: 'note' }, icon('info'), h('span', `Note: ${listed([...new Set(paid.map((x) => x.name))])} may use credit from your ${listed(from)} ${from.length > 1 ? 'accounts' : 'account'}.`));
}

let openPop = null;
export function closePop() {
  if (!openPop) return;
  const { el, anchor } = openPop;
  openPop = null;
  leave(el, 120);
  anchor.setAttribute('aria-expanded', 'false');
}
export function pop(anchor, el, { align = 'left' } = {}) {
  const same = openPop?.anchor === anchor;
  closePop();
  if (same) return;
  el.classList.add('pop');
  document.body.append(el);
  anchor.setAttribute('aria-expanded', 'true');
  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth;
  const height = el.offsetHeight;
  el.style.left = `${Math.max(8, Math.min(align === 'right' ? r.right - w : r.left, innerWidth - w - 8))}px`;
  const below = innerHeight - r.bottom - 14;
  const above = r.top - 14;
  el.style.setProperty('--from', height <= below || below > above ? 'top' : 'bottom');
  if (height <= below || below > above) { el.style.top = `${r.bottom + 6}px`; el.style.maxHeight = `${Math.min(480, below)}px`; } else { el.style.bottom = `${innerHeight - r.top + 6}px`; el.style.maxHeight = `${Math.min(480, above)}px`; }
  openPop = { el, anchor };
  (el.querySelector('input') || el.querySelector('[aria-checked=true]') || el.querySelector('button'))?.focus();
}
addEventListener('pointerdown', (e) => { if (openPop && !openPop.el.contains(e.target) && !openPop.anchor.contains(e.target)) closePop(); }, true);
addEventListener('blur', () => closePop());
addEventListener('resize', closePop);
addEventListener('keydown', (e) => {
  if (!openPop) return;
  if (e.key === 'Escape') { const a = openPop.anchor; closePop(); a.focus(); e.stopPropagation(); return; }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const items = [...openPop.el.querySelectorAll('button.item')];
  if (!items.length) return;
  const at = items.indexOf(document.activeElement);
  items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
  e.preventDefault();
}, true);

export function menu(anchor, items, opts) {
  pop(anchor, h('div', { role: 'menu' }, items.filter(Boolean).map((x) => h(`button.item${x.danger ? '.danger' : ''}`, { type: 'button', role: 'menuitem', onclick: () => { closePop(); x.run(); } }, x.icon && icon(x.icon), x.label))), opts);
}

/** Dialogs fade out before they leave the page. */
export const dropDialog = (d) => setTimeout(() => d.remove(), still() ? 0 : 220);

export function ask({ title, text, value, ok = 'OK', danger, single }) {
  return new Promise((resolve) => {
    const input = value !== undefined && h('input.input', { value, 'aria-label': title, maxlength: 120 });
    let result = null;
    const d = h('dialog.ask', h('form', { method: 'dialog', onsubmit: (e) => { e.preventDefault(); result = input ? input.value.trim() : true; d.close(); } },
      h('h2', title), text && h('p.hint', text), input,
      h('div.row', { style: 'justify-content:flex-end' }, single ? null : h('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel'), h(`button.btn${danger ? '.danger' : '.main'}`, { type: 'submit' }, ok))));
    d.addEventListener('close', () => { dropDialog(d); resolve(result); });
    document.body.append(d);
    d.showModal();
    if (input) input.select();
  });
}

export async function copy(text, done = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(done, 1600); } catch { toast("Couldn't copy that."); }
}
