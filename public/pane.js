/* The pane next to a chat: the app from Build, or a document, diagram, drawing, table, page or component.
   It shows the file itself, its code, and what changed between versions. */
import { h, icon, call, toast, ask, menu, copy, glide, spin } from './ui.js';
import { S, prefs, submit, paneMoved, drawComposer } from './app.js';
import { beingWritten } from './answer.js';
import { markdown, highlight } from './md.js';
import { sideBySide, words, count } from './diff.js';
import { saveToGithub } from './github.js';
import { sapph, sapphOrGem } from './sapph.js';
import { keepData, saved } from './keep.js';

const KIND = { md: 'Document', markdown: 'Document', mmd: 'Diagram', mermaid: 'Diagram', svg: 'Drawing', csv: 'Table', tsv: 'Table', html: 'Page', htm: 'Page', jsx: 'Component', tsx: 'Component' };
const extOf = (p) => p.split('.').pop().toLowerCase();
export const kindOf = (p) => KIND[extOf(p)];

let el = null; // the pane on screen
let past = { key: '', list: [] }; // the versions of the file that is open
let editing = null; // unsaved text
let table = { key: '', by: -1, down: false, find: '' };

export const resetPane = () => { Object.assign(S, { tab: 'preview', file: null, ver: null, from: null, pane: false, previewUrl: null, previewError: null, showTalk: true, point: null, pointing: false }); past = { key: '', list: [] }; editing = null; };
export function placePane() { el = h('section.space', { 'aria-label': 'Files' }); return el; }
export const dropPane = () => { el = null; };

const building = () => S.chat.mode === 'build';
/** The file the pane is about. In Build the app itself is in front until you pick a document. */
function fileNow() {
  const list = S.chat.files;
  return list.find((x) => x.path === S.file) || (building() && list.find((x) => x.path === 'index.html')) || list[0];
}
const isApp = (f) => building() && S.chat.files.some((x) => x.path === 'index.html') && !['Document', 'Diagram', 'Drawing', 'Table'].includes(kindOf(f.path));
const newest = () => past.list.at(-1);
const shownVersion = () => (S.ver && past.list.find((v) => v.n === S.ver)) || newest();
const isOld = () => Boolean(S.ver && newest() && S.ver !== newest().n);
/** The text on show: the newest, or the older version you picked. */
const textNow = (f) => (isOld() ? shownVersion().content : f.content);

async function loadVersions(force) {
  const f = S.chat.files.length && fileNow();
  if (!f) return;
  const chat = S.chat;
  const key = `${chat.id} ${f.path}`;
  if (past.key === key && !force) return;
  if (past.key !== key) past = { key, list: [] };
  try {
    const list = await call('GET', `chats/${chat.id}/versions?path=${encodeURIComponent(f.path)}`);
    if (S.chat === chat && past.key === key) { past.list = list; drawSpace(editing !== null || (S.tab === 'preview' && !S.ver)); }
  } catch (e) { toast(e.message); }
}

/** Shows a file. `n` is the version, or nothing for the newest. */
export function openFile(path, n, { quiet } = {}) {
  if (!S.chat.files.some((f) => f.path === path)) { toast('This file was removed.'); return; }
  editing = null;
  Object.assign(S, { file: path, ver: n || null, from: null, tab: !building() && !kindOf(path) && S.tab !== 'changes' ? 'code' : quiet && (building() || !S.file || kindOf(S.file)) ? S.tab : building() ? 'code' : 'preview', previewError: null, pane: true, showTalk: Boolean(quiet) });
  if (n && past.key === `${S.chat.id} ${path}` && n === newest()?.n) S.ver = null;
  paneMoved();
  refreshPreview(true);
}
function closePane() { editing = null; S.pane = false; S.showTalk = true; paneMoved(); }

let held = null; // what an app kept while Sapphire was still testing it
/** Loads the files into the preview again. */
export async function refreshPreview(keepTab) {
  const c = S.chat;
  S.previewError = null;
  S.previewUrl = null;
  S.pointing = false;
  held = null;
  if (!c.files.length) { drawSpace(); return; }
  loadVersions(true);
  if (c.windowed && building()) { drawSpace(); return; } // it runs in one place at a time
  const f = fileNow();
  const app = isApp(f);
  if (app || kindOf(f.path) === 'Page') {
    try {
      await saved(c.id);
      const r = await call('POST', `chats/${c.id}/preview`, app && !(isOld() && f.path === 'index.html') ? {} : { path: f.path, version: S.ver || undefined });
      if (S.chat === c) S.previewUrl = r.url;
    } catch (e) { toast(e.message); }
  } else if (!kindOf(f.path) && keepTab !== true) S.tab = 'code';
  if (S.chat === c) drawSpace();
}

/* ---------- what a file looks like ---------- */

const theme = () => {
  const css = getComputedStyle(document.documentElement);
  return { dark: document.documentElement.dataset.theme !== 'light', accent: css.getPropertyValue('--pick').trim() || '#2b6be0' };
};
const waiting = new Map(); // frames of the viewers, with what to send them
/** A diagram or component in its own sandbox. */
function viewer(page, message, { onHeight, onError } = {}) {
  const frame = h('iframe', { src: `/viewer/${page}.html`, title: page === 'diagram' ? 'Diagram' : 'Component', sandbox: 'allow-scripts allow-forms allow-modals allow-pointer-lock', allow: '' });
  waiting.set(frame, { message, onHeight, onError });
  for (const f of waiting.keys()) if (f !== frame && f.wasShown && !f.isConnected) waiting.delete(f);
  return frame;
}
addEventListener('message', (e) => {
  if (!e.data?.sapphireViewer) return;
  for (const [frame, job] of waiting) {
    if (frame.contentWindow !== e.source) continue;
    frame.wasShown = true;
    if (e.data.ready) frame.contentWindow.postMessage(job.message, '*');
    if (Number.isFinite(e.data.height)) job.onHeight?.(Math.min(Math.max(e.data.height, 60), 1600), frame);
    if (typeof e.data.error === 'string') job.onError?.(e.data.error, frame);
  }
});
// An app or page reports its own mistakes, what it keeps in its storage, and what the user pointed at.
addEventListener('message', (e) => {
  const frame = el?.querySelector('.space-body > iframe');
  if (!frame || e.source !== frame.contentWindow || !e.data?.sapphirePreview) return;
  const { error, store, point } = e.data;
  if (typeof error === 'string') problem(error);
  if (store && typeof store === 'object' && building() && !isOld()) {
    // An app that is still being repaired could spoil the user's data, so that waits until it is done.
    if (S.live.get(S.chat.id)?.msg.draft) held = store; else keepStore(store);
  }
  if (point !== undefined && S.pointing) {
    S.pointing = false;
    if (typeof point?.at === 'string' && typeof point.html === 'string') { S.point = { at: point.at, text: String(point.text || ''), html: point.html }; S.showTalk = true; paneMoved(); drawComposer(); }
    drawSpace(true);
  }
});
function keepStore(store) { S.chat.kept = Object.keys(store).length > 0; keepData(S.chat.id, store); }
/** Adds the bar with "Fix it" without loading the preview again. */
function problem(text) {
  if (S.previewError || !el || isOld()) return;
  S.previewError = text.slice(0, 600);
  if (S.live.has(S.chat.id)) return; // Sapphire is still testing it
  el.querySelector('.space-top').after(fixBar());
}
function fixBar() {
  const f = fileNow();
  const app = isApp(f);
  return h('div.fixbar', { role: 'alert' }, sapph('puzzled'), h('span', { title: S.previewError }, `Problem in ${app ? 'the app' : f.path}: ${S.previewError}`),
    h('button.btn.small.main', { type: 'button', onclick: () => { const t = S.previewError; S.previewError = null; submit(false, app ? `The app shows this error when it runs, fix it:\n${t}` : `Fix this error in ${f.path}:\n${t}`, { web: false }); } }, 'Fix it'));
}

/** Takes over files that are saved now, while the app that runs them keeps running. */
export function filesSaved() { if (held) keepStore(held); held = null; loadVersions(true); drawSpace(true); }

/** The code as it is being written, for as long as there is no app to look at. */
function writingView() {
  const now = beingWritten(S.live.get(S.chat.id).msg.content);
  if (!now) return h('div.blank.wait', sapphOrGem('happy'), h('p', 'Your app shows up here when the files are ready.'));
  const lines = now.text.split('\n');
  return h('div.writing', h('div.writing-top', spin(), h('b', now.path), h('span', `${lines.length} ${lines.length === 1 ? 'line' : 'lines'}`)), h('pre', h('code', { html: highlight(lines.slice(-90).join('\n'), extOf(now.path)) })));
}
export function drawWriting() {
  const body = el?.querySelector('.space-body');
  if (!body || !building() || S.chat.files.length || !S.live.has(S.chat.id)) return;
  body.replaceChildren(writingView());
  const code = body.querySelector('pre');
  if (code) code.scrollTop = code.scrollHeight;
}

/** Lets the user click a part of the app, to say something about it. */
function pointAt() {
  S.pointing = !S.pointing;
  el.querySelector('.space-body > iframe')?.contentWindow.postMessage({ sapphirePoint: S.pointing }, '*');
  if (S.pointing) toast('Click the part of the app you want to change.');
  drawSpace(true);
}
/** Every answer that changed the app, to go back to. */
function pastBuilds(anchor) {
  const c = S.chat;
  // After questions the idea itself says more than the answers to them.
  const askedFor = (i) => c.messages.slice(0, i).findLast((x, k) => x.role === 'user' && !c.messages[k - 1]?.questions)?.content || 'Build';
  const list = c.messages.flatMap((m, i) => (m.role === 'assistant' && m.files && m.id ? [{ m, asked: askedFor(i) }] : []));
  menu(anchor, list.toReversed().map(({ m, asked }) => ({ icon: 'clock', label: `${asked.length > 38 ? `${asked.slice(0, 37).trimEnd()}…` : asked}${m.created ? `, ${when(m.created)}` : ''}`, run: async () => {
    try {
      const files = await call('POST', `chats/${c.id}/back`, { message: m.id });
      if (S.chat !== c) return;
      c.files = files;
      Object.assign(S, { file: null, ver: null, from: null });
      toast('The app is back to how it was after that message. The newer versions are kept.', 4200);
      await refreshPreview(true);
    } catch (e) { toast(e.message); }
  } })), { align: 'right' });
}
/** Starts the app again. What it kept stays, unless the user wants it empty. */
function restart(anchor) {
  if (!building() || !S.chat.kept) { refreshPreview(true); return; }
  menu(anchor, [{ icon: 'redo', label: 'Restart', run: () => refreshPreview(true) }, { icon: 'trash', label: 'Clear its data and restart', run: clearData }], { align: 'right' });
}
async function clearData() {
  const c = S.chat;
  if (!(await ask({ title: 'Clear what is in this app?', text: 'Everything you entered in it will be gone for good. The app itself stays.', ok: 'Clear', danger: true }))) return;
  try {
    await stopApp(c);
    await call('DELETE', `apps/${c.id}/data`);
    c.kept = false;
  } catch (e) { toast(e.message); }
  if (S.chat === c) refreshPreview(true);
}
/** Takes the app off the screen and waits until what it kept is saved. */
async function stopApp(c) {
  await new Promise((r) => { setTimeout(r, 90); }); // the app tells what changed a moment later
  S.previewUrl = null;
  drawSpace();
  await saved(c.id);
}
/** Moves the app from here to a window of its own, or back. */
async function ownWindow() {
  const c = S.chat;
  try {
    await stopApp(c);
    c.windowed = true;
    if (S.chat === c) drawSpace();
    await call('POST', `apps/${c.id}/open`, {});
  } catch (e) { c.windowed = false; toast(e.message); if (S.chat === c) refreshPreview(true); }
}
const backHere = () => call('POST', `apps/${S.chat.id}/close`, {}).catch((e) => toast(e.message));
addEventListener('app-closed', (e) => {
  if (S.view !== 'chat' || S.chat.id !== e.detail) return;
  S.chat.windowed = false;
  // It may have been used there, so ask what it keeps now.
  call('GET', `chats/${e.detail}`).then((c) => { if (S.chat?.id === e.detail) S.chat.kept = c.kept; }).catch(() => {});
  refreshPreview(true);
});

/** A document, with the diagrams inside it drawn. */
function documentView(text) {
  const doc = h('div.md', { html: markdown(text) });
  for (const c of doc.querySelectorAll('.code')) {
    if (c.querySelector('.code-top span').textContent !== 'mermaid') continue;
    const frame = viewer('diagram', { source: c.querySelector('pre').textContent, inline: true, ...theme() }, { onHeight: (n, f) => { f.style.height = `${n}px`; }, onError: (_t, f) => { if (f.isConnected) f.replaceWith(c); } });
    frame.className = 'inline-diagram';
    c.replaceWith(frame);
  }
  return h('div.paper', doc);
}

/** Rows of a table file. Understands quotes, and commas, semicolons or tabs in between. */
export function readTable(text, ext = 'csv') {
  const t = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const first = t.split('\n', 1)[0].replace(/"[^"]*"/g, '');
  const by = ext === 'tsv' ? '\t' : [',', ';', '\t'].map((c) => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (c !== '"') cell += c; else if (t[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; } else if (c === by) { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim())).map((r) => r.map((c) => c.trim()));
}
const MOST = 500;
const number = (c) => { const n = c.replace(/[\s%€$£]/g, ''); return /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(n) ? Number(n.replace(/,/g, '')) : /^-?\d+([.,]\d+)?$/.test(n) ? Number(n.replace(',', '.')) : NaN; };
function tableView(text, f) {
  const [head = [], ...rows] = readTable(text, extOf(f.path));
  const key = `${S.chat.id} ${f.path}`;
  if (table.key !== key) table = { key, by: -1, down: false, find: '' };
  const cols = head.map((_, i) => { const has = rows.map((r) => r[i] || '').filter(Boolean); return has.length > 0 && has.every((c) => !Number.isNaN(number(c))); });
  const body = h('tbody');
  const note = h('p.hint');
  const top = h('tr');
  const draw = () => {
    const q = table.find.toLowerCase();
    const list = rows.filter((r) => !q || r.some((c) => c.toLowerCase().includes(q)));
    if (table.by >= 0) {
      const i = table.by;
      list.sort((a, b) => (cols[i] ? (number(a[i] || '') || 0) - (number(b[i] || '') || 0) : (a[i] || '').localeCompare(b[i] || '', undefined, { numeric: true })) * (table.down ? -1 : 1));
    }
    top.replaceChildren(...head.map((c, i) => h('th', { 'aria-sort': table.by === i ? (table.down ? 'descending' : 'ascending') : null, class: cols[i] ? 'num' : null }, h('button', { type: 'button', title: 'Sort', onclick: () => { if (table.by !== i) { table.by = i; table.down = false; } else if (!table.down) table.down = true; else table.by = -1; draw(); } }, c || `Column ${i + 1}`))));
    body.replaceChildren(...list.slice(0, MOST).map((r) => h('tr', head.map((_, i) => h(`td${cols[i] ? '.num' : ''}`, r[i] || '')))));
    note.textContent = `${list.length} ${list.length === 1 ? 'row' : 'rows'}${q ? ` of ${rows.length}` : ''}${list.length > MOST ? `, the first ${MOST} are shown` : ''}`;
  };
  draw();
  return h('div.sheet', h('div.sheet-top', h('input.input', { type: 'search', placeholder: 'Search in this table', 'aria-label': 'Search in this table', value: table.find, oninput: (e) => { table.find = e.target.value; draw(); } }), note), h('div.grid-scroll', h('table', h('thead', top), body)));
}
function drawingView(text) {
  const svg = /<svg[^>]*\sxmlns=/.test(text) ? text : text.replace(/<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
  return h('div.drawing', h('img', { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`, alt: 'Drawing', onerror: () => problem('The drawing has a mistake in its code, so it cannot be shown.') }));
}

function previewOf(f) {
  const text = textNow(f);
  const kind = kindOf(f.path);
  if (isApp(f) && S.chat.windowed) return h('div.blank.wait', sapphOrGem('happy'), h('p', 'This app is open in its own window.'), h('button.btn.small', { type: 'button', onclick: backHere }, 'Show it here'));
  if (isApp(f) || kind === 'Page') return S.previewUrl ? h('iframe', { src: S.previewUrl, title: 'Preview', sandbox: 'allow-scripts allow-forms allow-modals allow-pointer-lock', allow: '' }) : h('div.blank', spin());
  if (kind === 'Document') return documentView(text);
  if (kind === 'Table') return tableView(text, f);
  if (kind === 'Drawing') return drawingView(text);
  if (kind === 'Diagram') return viewer('diagram', { source: text, ...theme() }, { onError: problem });
  if (kind === 'Component') return viewer('component', { source: text, name: f.path }, { onError: problem });
  return h('div.blank', icon('file'), h('p', building() ? 'This is a script, so there is no preview. Open Code to read it, or download it to run it.' : 'There is no preview for this kind of file. Open Code to read it.'));
}

/* ---------- code, editing and changes ---------- */

function codeOf(f) {
  if (editing !== null) {
    const ta = h('textarea.edit', { spellcheck: 'false', 'aria-label': `Edit ${f.path}`, value: editing, oninput: () => { editing = ta.value; } });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); editing = ta.value; } else if (e.key === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(f); } else if (e.key === 'Escape') { e.stopPropagation(); editing = null; drawSpace(); }
    });
    return ta;
  }
  return h('pre', h('code', { html: highlight(textNow(f), extOf(f.path)) }));
}
async function save(f) {
  const text = editing;
  const c = S.chat;
  if (text === f.content) { editing = null; drawSpace(); return; }
  try {
    await call('PUT', `chats/${c.id}/files`, { path: f.path, content: text });
    if (S.chat !== c) return;
    f.content = text;
    editing = null;
    S.ver = null;
    toast('Saved as a new version', 1800);
    await refreshPreview(true);
  } catch (e) { toast(e.message); }
}
async function restore(f) {
  const v = shownVersion();
  const c = S.chat;
  try {
    await call('PUT', `chats/${c.id}/files`, { path: f.path, content: v.content });
    if (S.chat !== c) return;
    f.content = v.content;
    S.ver = null;
    toast(`Version ${v.n} is back, as a new version`, 2200);
    await refreshPreview(true);
  } catch (e) { toast(e.message); }
}

const NEAR = 3; // unchanged lines around a change
function changesOf(f) {
  const list = past.list;
  const to = shownVersion();
  if (list.length < 2 || to === list[0]) return h('div.blank', icon('clock'), h('p', list.length < 2 ? 'There is one version so far. Ask for a change or edit the code, and you can compare them here.' : 'This is the first version, so there is nothing before it.'));
  const before = list.filter((v) => v.n < to.n);
  const from = before.find((v) => v.n === S.from) || before.at(-1);
  const rows = sideBySide(from.content, to.content);
  const n = count(rows);
  const cell = (side, other, part, sign) => (side ? [h(`td.no${sign ? `.${sign}` : ''}`, String(side[0])), h(`td${sign ? `.${sign}` : ''}`, part ? part.map(([t, c]) => (c && other ? h('mark', t) : t)) : side[1])] : [h('td.no.none'), h('td.none')]);
  const line = (r) => {
    if (r.kind === 'same') return h('tr', cell(r.a), cell(r.b));
    const [x, y] = r.a && r.b ? words(r.a[1], r.b[1]) : [];
    return h('tr', cell(r.a, r.b, x, 'del'), cell(r.b, r.a, y, 'add'));
  };
  const near = rows.map(() => false);
  rows.forEach((r, i) => { if (r.kind !== 'same') for (let k = Math.max(0, i - NEAR); k <= Math.min(rows.length - 1, i + NEAR); k++) near[k] = true; });
  const body = h('tbody');
  for (let i = 0; i < rows.length;) {
    if (near[i]) { body.append(line(rows[i++])); continue; }
    let end = i;
    while (end < rows.length && !near[end]) end++;
    const hidden = rows.slice(i, end);
    if (hidden.length < 4) hidden.forEach((r) => body.append(line(r)));
    else { const fold = h('tr.fold', h('td', { colspan: 4 }, h('button', { type: 'button', onclick: () => fold.replaceWith(...hidden.map(line)) }, `${hidden.length} unchanged lines`))); body.append(fold); }
    i = end;
  }
  const pick = h('select.input.short', { 'aria-label': 'Compare with', onchange: () => { S.from = Number(pick.value); drawSpace(); } }, before.toReversed().map((v) => h('option', { value: v.n, selected: v === from }, `Version ${v.n}, ${byOf(v)}`)));
  return h('div.changes', h('div.changes-top', pick, icon('right'), h('span', `Version ${to.n}, ${byOf(to)}`), h('span.grow'), h('span.plus', `+${n.added}`), h('span.minus', `−${n.removed}`)),
    h('div.grid-scroll', n.added + n.removed ? h('table.diff', h('colgroup', h('col.no'), h('col'), h('col.no'), h('col')), body) : h('p.hint', 'These two versions are the same.')));
}
const byOf = (v) => (v.by === 'you' ? 'you' : v.by || 'before 1.5');
const when = (t) => { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };

/* ---------- the pane itself ---------- */

function download(f) {
  const a = h('a', { href: URL.createObjectURL(new Blob([textNow(f)], { type: 'application/octet-stream' })), download: f.path.split('/').pop() });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const pickVersion = (n) => { S.ver = n === newest()?.n ? null : n; S.from = null; editing = null; S.previewError = null; refreshPreview(true); };

/** `keep` leaves what is on show alone, so an app that runs isn't started again. */
export function drawSpace(keep) {
  if (!el) return;
  const c = S.chat;
  const live = S.live.has(c.id);
  const f = c.files.length ? fileNow() : null;
  const tab = (id, label) => h('button', { type: 'button', 'aria-pressed': String(S.tab === id), onclick: () => { if (S.tab === id) return; editing = null; S.tab = id; drawSpace(); } }, label);
  const btn = (ic, label, run, off, on) => h('button.icon-btn', { type: 'button', title: label, 'aria-label': label, disabled: off, 'aria-pressed': on === undefined ? null : String(on), onclick: run }, icon(ic));
  const away = building() && c.windowed;
  const runs = f && building() && !away && isApp(f) && S.tab === 'preview';
  const framed = f && !away && S.tab === 'preview' && (isApp(f) || ['Page', 'Component'].includes(kindOf(f.path)));
  const top = h('div.space-top',
    !building() && f && (c.files.length > 1
      ? h('button.pill.name', { type: 'button', 'aria-haspopup': 'menu', title: f.path, onclick: (e) => menu(e.currentTarget, c.files.map((x) => ({ label: x.path, icon: x === f ? 'check' : 'file', run: () => openFile(x.path, null, { quiet: S.showTalk }) }))) }, h('span', f.path), icon('down'))
      : h('b.name', { title: f.path }, f.path)),
    f && glide(h('div.tabs', tab('preview', 'Preview'), tab('code', 'Code'), tab('changes', 'Changes')), 'space'), h('span.grow'),
    f && past.list.length > 1 && (!isApp(f) || S.tab !== 'preview') ? h('button.pill', { type: 'button', 'aria-haspopup': 'menu', title: 'Older versions', onclick: (e) => menu(e.currentTarget, past.list.toReversed().filter((v) => !v.gone).map((v) => ({ label: `Version ${v.n}, ${byOf(v)}, ${when(v.created)}`, icon: v === shownVersion() ? 'check' : 'clock', run: () => pickVersion(v.n) })), { align: 'right' }) }, h('span', `Version ${shownVersion().n}`), icon('down')) : null,
    f && S.tab === 'code' && editing === null && !isOld() ? btn('pen', 'Edit', () => { editing = f.content; drawSpace(); el.querySelector('.edit').focus(); }, live) : null,
    f && S.tab === 'code' && editing === null ? btn('copy', 'Copy', () => copy(textNow(f))) : null,
    editing !== null ? [h('button.btn.small', { type: 'button', onclick: () => { editing = null; drawSpace(); } }, 'Cancel'), h('button.btn.small.main', { type: 'button', onclick: () => save(f) }, 'Save')] : null,
    runs ? [btn('point', S.pointing ? 'Click the part you want to change, or press here to stop' : 'Point at something to change', pointAt, live, S.pointing), btn('phone', S.phone ? 'Show it at full width' : 'Show it as on a phone', () => { S.phone = !S.phone; drawSpace(true); }, false, S.phone)] : null,
    runs && S.info.apps && !isOld() ? btn('open', 'Open it in its own window', ownWindow, live) : null,
    framed ? btn('redo', building() ? 'Restart the app' : 'Restart', (e) => restart(e.currentTarget)) : null,
    building() && f && editing === null && c.messages.filter((m) => m.files && m.id).length > 1 ? btn('clock', 'Go back to an earlier build', (e) => pastBuilds(e.currentTarget), live) : null,
    f && editing === null ? btn('github', 'Save to GitHub', saveToGithub, live) : null,
    building() ? (c.files.length && !live ? h('a.btn.small', { href: `/api/chats/${c.id}/zip`, download: '', title: 'Download' }, icon('save'), h('span', 'Download')) : null) : f && btn('save', 'Download', () => download(f)),
    building() ? null : btn('x', 'Close', closePane));

  const bars = [];
  if (f && isOld() && !(isApp(f) && S.tab === 'preview' && f.path !== 'index.html')) bars.push(h('div.oldbar', h('span', `Version ${S.ver} of ${newest().n}, by ${byOf(shownVersion())}`), h('button.btn.small', { type: 'button', disabled: live, onclick: () => restore(f) }, 'Restore'), h('button.btn.small', { type: 'button', onclick: () => pickVersion(newest().n) }, 'Newest')));
  if (f && S.previewError && !isOld() && !live) bars.push(fixBar());
  const size = runs && S.phone ? 'phone' : null;
  if (keep === true && el.querySelector('.space-body')) {
    if (size) el.querySelector('.space-body').dataset.size = size; else delete el.querySelector('.space-body').dataset.size;
    el.querySelectorAll('.oldbar, .fixbar').forEach((x) => x.remove());
    el.querySelector('.space-top').replaceWith(top, ...bars);
    return;
  }

  let body;
  if (!f && live && building()) body = writingView();
  else if (!f) body = h('div.blank.wait', sapphOrGem('calm'), h('p', building() ? (c.messages.at(-1)?.questions ? 'Answer in the chat, and I start building.' : 'Nothing built yet. Tell me in the chat what you want to make.') : 'This file was removed.'));
  else if (S.tab === 'preview') body = previewOf(f);
  else {
    const main = S.tab === 'code' ? codeOf(f) : changesOf(f);
    body = building() ? h('div.codeview', h('div.tree', c.files.map((x) => h('button', { type: 'button', title: x.path, 'aria-current': String(x === f), onclick: () => { if (x === f) return; editing = null; Object.assign(S, { file: x.path, ver: null, from: null }); drawSpace(); refreshPreview(true); } }, x.path))), main) : main;
  }
  el.replaceChildren(top, ...bars, h('div.space-body', { 'data-size': size }, body));
  if (f) loadVersions();
}
/** Redraws what depends on dark or light. */
export const paneTheme = () => { if (el && S.chat && prefs()) drawSpace(); };
