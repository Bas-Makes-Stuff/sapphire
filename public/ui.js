const PATHS = {
  left: 'm14 7-5 5 5 5', chev: 'm10 7 5 5-5 5', table: 'M4 5h16v14H4zM4 10h16M4 14.500h16M10 10v9', list: 'M10 6.500h10M10 12h10M10 17.500h10M4 6.500l1 1 2-2M4 12l1 1 2-2M4 17.500l1 1 2-2',
  github: 'M9.500 20v-3.200c-3 .8-3.900-1.300-4.500-2M14.500 20v-3.600c0-1-.3-1.600-.8-2 2.800-.3 5.300-1.300 5.300-5.200 0-1.200-.4-2.200-1.100-3 .1-.4.500-1.600-.1-2.700 0 0-1-.2-3.100 1.200a10.500 10.500 0 0 0-5.400 0C7.200 3.300 6.200 3.500 6.200 3.500c-.6 1.100-.2 2.300-.1 2.700-.7.8-1.100 1.800-1.100 3 0 3.900 2.500 4.900 5.300 5.200-.4.400-.7 1-.8 1.800',
  branch: 'M7 4v11M7 15a2.300 2.300 0 1 0 0 4.600A2.300 2.300 0 0 0 7 15ZM17 4.500a2.300 2.300 0 1 0 0 4.600 2.300 2.300 0 0 0 0-4.600ZM17 9.100c0 4-6 3.400-9.500 6.200',
  spark: 'M11 4.500 12.700 9.800 18 11.500 12.700 13.200 11 18.500 9.300 13.200 4 11.500 9.300 9.800 11 4.500ZM18.500 16v4M16.500 18h4', clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 8v4.500l3 2', right: 'M5 12h13M13 7l5 5-5 5',
  mic: 'M12 4a2.700 2.700 0 0 0-2.700 2.700v5a2.700 2.700 0 0 0 5.400 0v-5A2.700 2.700 0 0 0 12 4ZM6 11.500a6 6 0 0 0 12 0M12 17.500V21M9 21h6',
  memory: 'M7 4h10v16l-5-4-5 4V4Z', ghost: 'M6 20v-9a6 6 0 0 1 12 0v9l-2-1.700-2 1.700-2-1.700-2 1.700-2-1.700ZM10 11h.01M14 11h.01',
  pickaxe: 'M7.500 5.200C12.500 3.600 20.400 11.500 18.800 16.500 17.200 13.200 10.800 6.800 7.500 5.200ZM13.800 10.200 4.500 19.500',
  plus: 'M12 5v14M5 12h14', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM20 20l-4-4', side: 'M4 5h16v14H4zM9.5 5v14', image: 'M4 5h16v14H4zM8.5 10.2a1 1 0 1 0 0-.1M5 18l5-5 3 3 2.500-2.500L20 18',
  chat: 'M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-4.500 3.500V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z', research: 'M5 4h9l5 5v5M14 4v5h5M5 4v16h6M16 14.500a2.700 2.700 0 1 0 0 5.400 2.700 2.700 0 0 0 0-5.400ZM21 22l-2.800-2.800',
  build: 'm8.500 8-4.500 4 4.500 4M15.500 8l4.500 4-4.500 4M13.500 5l-3 14', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.800a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400ZM9 14.800a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400Z',
  globe: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM4 12h16M12 4c5 5 5 11 0 16M12 4c-5 5-5 11 0 16', clip: 'M19 11.500 12 18.500a4.300 4.300 0 0 1-6-6l7.500-7.500a2.900 2.900 0 0 1 4 4L10 16.500a1.400 1.400 0 0 1-2-2l6.500-6.500',
  up: 'M12 19V6M6 11.500 12 5.500l6 6', stop: 'M7 7h10v10H7z', down: 'm7 10 5 5 5-5', x: 'M6 6l12 12M18 6 6 18', check: 'm5 12.500 4.500 4.500L19 7.500', copy: 'M9 9h10v10H9zM5 15V5h10', redo: 'M19 12a7 7 0 1 1-2.200-5.100M19 4v4h-4',
  dots: 'M6 12h.01M12 12h.01M18 12h.01', pin: 'M9 4h6l-1 6 3 3H7l3-3-1-6ZM12 13v7', pen: 'M5 19l1-4L16 5l3 3L9 18l-4 1Z', trash: 'M5 7h14M10 7V4.500h4V7M7 7l1 12.500h8L17 7', save: 'M12 4v11M7.500 11 12 15.500 16.500 11M5 19.500h14',
  gauge: 'M5 17a8 8 0 1 1 14 0M12 14l4-4.500', bolt: 'M13 3 6 13.500h5L10.500 21 18 10.500h-5L13 3Z', eye: 'M3 12s3.500-6 9-6 9 6 9 6-3.500 6-9 6-9-6-9-6ZM12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5Z', out: 'M10 5H5v14h5M14 8l4 4-4 4M18 12H9', open: 'M13 5h6v6M19 5l-8 8M17 14v5H5V7h5',
  file: 'M7 4h7l4 4v12H7zM14 4v4h4', folder: 'M4 6.500a1 1 0 0 1 1-1h4.500l2 2.500H19a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z', key: 'M8 9.500a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM11 11l8-7M16 6.500l2.500 3', look: 'M12 4a8 8 0 0 0 0 16c2 0 1.500-1.700 1-2.500-.7-1.200.2-2.500 1.500-2.500H17a3 3 0 0 0 3-3c0-4.500-3.600-8-8-8ZM8 11h.01M11 8h.01M15 8.500h.01', user: 'M12 4.500a3.700 3.700 0 1 0 0 7.400 3.700 3.700 0 0 0 0-7.400ZM5 20c.7-3.600 3.500-5.500 7-5.500s6.300 1.900 7 5.500', mail: 'M4 6h16v12H4zM4.500 7l7.500 6 7.500-6', merge: 'M6 4v3c0 4 6 4 6 8v5M18 4v3c0 4-6 4-6 8M9 17l3 3 3-3',
};
export function icon(name, cls = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', `i ${cls}`);
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', PATHS[name] || '');
  if (name === 'dots' || name === 'look') s.style.strokeWidth = name === 'dots' ? 2.6 : '';
  s.append(p);
  return s;
}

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
export const phase = (ms) => `animation-delay:-${Math.round(performance.now() % ms)}ms`;
export const spin = () => h('i.spin', { style: phase(800) });

const places = new Map();
/** Slides the highlight from the previously pressed button in this group to the new one. */
export function glide(group, key) {
  queueMicrotask(() => {
    const on = group.isConnected && group.querySelector('[aria-pressed=true]');
    if (!on) return;
    const now = { left: on.offsetLeft, right: on.offsetLeft + on.offsetWidth };
    const was = places.get(key);
    places.set(key, now);
    if (!was || was.left === now.left || still()) return;
    on.animate([{ left: `${was.left - now.left}px`, right: `${now.right - was.right}px` }, { left: '0px', right: '0px' }], { duration: 320, easing: 'cubic-bezier(.3, 1.15, .4, 1)', pseudoElement: '::before' });
  });
  return group;
}

const leave = (el, ms, done) => { el.classList.add('bye'); setTimeout(() => { el.remove(); done?.(); }, still() ? 0 : ms); };

export function toast(text, ms = 3200) {
  const t = h('div.toast', text);
  const box = document.getElementById('toasts');
  box.append(t);
  // Reopening moves it above any open dialog.
  if (box.matches(':popover-open')) box.hidePopover();
  box.showPopover();
  setTimeout(() => leave(t, 200, () => { if (!box.childElementCount) box.hidePopover(); }), ms);
}

export async function call(method, url, body, signal) {
  let res;
  try {
    res = await fetch(`/api/${url}`, { method, headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal });
  } catch { throw new Error('Sapphire lost its connection. Restart the app.'); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(j.error || 'Something went wrong.'), { status: res.status, need: j.need });
  return j;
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
