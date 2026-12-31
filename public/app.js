import { h, icon, call, stream, toast, menu, ask, copy, spin, still, glide, about, creditNote, nowLine, thinking } from './ui.js';
import { draftText, splitBuild, toCopy } from './answer.js';
import { dress, onSystemTheme, themeOf } from './look.js';
import { markdown } from './md.js';
import { welcome } from './welcome.js';
import { openSettings, saving } from './settings.js';
import { connect, paidRow, problemRow } from './connect.js';
import { canCompare, combinedAgain, compareView } from './compare.js';
import { sapphOrGem } from './sapph.js';
import { endTip, tip } from './tips.js';
import { startTour } from './tour.js';
import { updateSpot } from './update.js';
import { dictate, voiceBar, dictating, cancelVoice } from './voice.js';
import { drawSpace, drawWriting, dropPane, filesSaved, kindOf, openFile, paneTheme, placePane, refreshPreview, resetPane } from './pane.js';
import { cutLine, loadContext, meterButton, roomNote, short } from './meter.js';
import { knowledgeBox, showPassage } from './knowledge.js';
import { pickModel, serviceOf } from './picker.js';
import { enliven, outdated, trackNote } from './cards.js';
import { progress } from './live.js';
import { openRepo, proposalCard } from './github.js';
import { appsView } from './apps.js';
import { questionCard } from './questions.js';
import { readLabel, showSource } from './sources.js';
import { readFile } from './read.js';
import { openCommand } from './command.js';
import { quoting } from './quote.js';

const app = document.getElementById('app');
export const S = {
  user: null, info: {}, models: [], providers: [], chats: [], query: '',
  view: 'home', mode: 'chat', chat: null, draft: '', pics: [], docs: [], quote: null, edit: null, live: new Map(),
  model: 'fusion', effort: 'auto', web: false, voice: null,
  tab: 'preview', file: null, previewUrl: null, previewError: null, showTalk: true,
  projects: [], project: null, tabs: [], known: new Map(), drafts: new Map(), temp: false, temps: new Map(),
  ctx: null, pane: false, ver: null, from: null,
  point: null, pointing: false, phone: false, // for the app in Build: the part the user pointed at, and its size
  apps: [], // what was built, for My apps
};
export const prefs = () => S.user?.prefs || {};

export function applyLook(p = prefs()) {
  const d = document.documentElement.dataset;
  const was = d.theme;
  const next = themeOf(p);
  // Switching between dark and light fades the whole window over.
  if (d.theme !== next && document.documentElement.classList.contains('morph') && !still()) {
    document.documentElement.classList.add('fading');
    const t = document.startViewTransition(() => { d.theme = next; });
    t.ready.catch(() => {});
    t.finished.finally(() => document.documentElement.classList.remove('fading'));
  } else d.theme = next;
  if (was && was !== next) setTimeout(paneTheme, 60);
  dress(p);
}
onSystemTheme(() => { if (S.user) applyLook(); });

let saves = 0;
export async function savePrefs(patch) {
  const mine = ++saves;
  Object.assign(S.user.prefs, patch);
  applyLook();
  try { const p = await call('PATCH', 'prefs', patch); if (mine === saves) S.user.prefs = p; } catch (e) { toast(e.message); }
}

export async function loadModels() {
  const r = await call('GET', 'models');
  S.models = r.models;
  S.providers = r.providers;
  S.voice = r.voice;
  if (!['fusion', 'auto'].includes(S.model) && !S.models.some((x) => x.id === S.model && x.ready)) S.model = 'fusion';
}
let listing = 0;
const loadChats = async () => { const mine = ++listing; const list = await call('GET', `chats${S.query ? `?q=${encodeURIComponent(S.query)}` : ''}`); if (mine !== listing) return; gotChats(list); drawChats(); drawTop(); };
function gotChats(list) {
  S.chats = list;
  if (!S.query) S.known = new Map();
  for (const c of list) S.known.set(c.id, c);
  // Temporary chats are in no list, only in their tab.
  for (const c of S.temps.values()) S.known.set(c.id, c);
}
const loadProjects = async () => { S.projects = await call('GET', 'projects'); };
/** The link to My apps is there as soon as there is an app. */
async function loadApps() { S.apps = await call('GET', 'apps'); drawAppsLink(); }
export const reloadProjects = async () => { await loadProjects(); drawChats(); };
export const projectNow = () => S.projects.find((p) => p.id === (S.view === 'chat' ? S.chat.project_id : S.view === 'project' ? S.project : null));

async function boot() {
  const st = await call('GET', 'state');
  S.info = st;
  if (st.user) await enter(st.user); else app.replaceChildren(welcome(begin));
  openFromAddress();
  // From here on, a new color fades in instead of jumping.
  setTimeout(() => document.documentElement.classList.add('morph'), 100);
}

export async function enter(user) {
  S.user = user;
  const p = prefs();
  Object.assign(S, { model: p.model || 'fusion', effort: p.effort || 'auto', web: p.research === true, mode: p.startMode || 'chat', view: 'home', chat: null, project: null, draft: '', pics: [], docs: [], quote: null, edit: null, query: '' });
  applyLook();
  await Promise.all([loadModels(), call('GET', 'chats').then(gotChats), loadProjects(), loadApps(), call('GET', 'state').then((x) => { S.info = x; })]);
  // The tabs that were open last time come back.
  S.tabs = (p.tabs || []).filter((id) => S.known.has(id));
  drawShell();
}

/** After the welcome setup, Sapph shows the way around. */
const begin = async (user) => { await enter(user); startTour(); };

/** Runs the welcome setup again. Chats and keys stay. */
export function runSetup() {
  document.querySelectorAll('dialog').forEach((d) => d.close());
  app.replaceChildren(welcome(begin, S.user));
}

/* ---------- shell ---------- */

let chatsEl; let mainEl; let shellEl; let appsLink;
const MODES = { chat: ['chat', 'Chat'], research: ['research', 'Deep research'], build: ['build', 'Build'] };

export function drawShell() {
  chatsEl = h('div.chats');
  mainEl = h('main.stage');
  appsLink = h('button.nav', { type: 'button', hidden: true, onclick: openApps }, icon('grid'), 'My apps');
  const search = h('input', { type: 'search', placeholder: 'Search chats', 'aria-label': 'Search chats', id: 'find', value: S.query });
  let t;
  search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { S.query = search.value.trim(); loadChats().catch((e) => toast(e.message)); }, 180); });
  const me = h('button', { type: 'button', title: 'Settings', onclick: () => openSettings() }, h('span.avatar', [...S.user.name][0].toUpperCase()), h('b', S.user.name), icon('gear'));
  shellEl = h('div.shell',
    h('aside.side', { 'aria-label': 'Sidebar' },
      h('div.side-top', h('div.brand', h('img', { src: '/icon-192.png', alt: '' }), 'Sapphire'), h('button.icon-btn', { type: 'button', 'aria-label': 'Hide sidebar', title: 'Hide sidebar', onclick: toggleSide }, icon('side'))),
      h('nav', { 'aria-label': 'Main' },
        h('button.nav.new', { type: 'button', title: S.info.platform === 'darwin' ? '⌘N' : 'Ctrl+N', onclick: () => goHome() }, h('span.plus', icon('plus')), 'New chat'), appsLink),
      h('div.side-search', icon('search'), search), chatsEl, h('div.me', updateSpot(), me)),
    mainEl);
  if (prefs().collapsed || innerWidth < 861) shellEl.classList.add('closed');
  app.replaceChildren(shellEl);
  drawChats();
  drawMain();
}
function drawAppsLink() {
  if (!appsLink) return;
  appsLink.hidden = !S.apps.length;
  appsLink.classList.toggle('on', S.view === 'apps');
  if (S.view === 'apps') appsLink.setAttribute('aria-current', 'page'); else appsLink.removeAttribute('aria-current');
}
export function openApps() {
  leave();
  S.temp = false;
  Object.assign(S, { view: 'apps', chat: null, project: null });
  closeOnSmall();
  drawChats();
  drawMain();
  redrawApps();
}
const redrawApps = async () => { const had = JSON.stringify(S.apps); try { await loadApps(); } catch (e) { toast(e.message); } if (S.view === 'apps' && JSON.stringify(S.apps) !== had) drawMain(); };
function toggleSide() {
  shellEl.classList.toggle('closed');
  drawTop();
  if (innerWidth > 860) savePrefs({ collapsed: shellEl.classList.contains('closed') });
}
// A window made narrow puts the sidebar away, a wide one brings it back.
matchMedia('(max-width: 860px)').addEventListener('change', (e) => { if (!shellEl?.isConnected) return; shellEl.classList.toggle('closed', e.matches || Boolean(prefs().collapsed)); drawTop(); });
const closeOnSmall = () => { if (innerWidth < 861) shellEl.classList.add('closed'); };

function groupOf(c) {
  if (c.pinned) return 'Pinned';
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const ago = (day - c.updated) / 864e5;
  return ago <= 0 ? 'Today' : ago <= 1 ? 'Yesterday' : ago <= 7 ? 'Last 7 days' : ago <= 30 ? 'Last 30 days' : 'Older';
}
/** Moves a row away before it is removed. */
const slideOut = (el) => new Promise((r) => { if (still() || !el?.isConnected) { r(); return; } el.classList.add('gone'); setTimeout(r, 180); });
/** Everything you can do with a chat, for its row in the sidebar or on a project page. */
function chatMenu(c, anchor, row) {
  menu(anchor, [
    { icon: 'pin', label: c.pinned ? 'Unpin' : 'Pin', run: () => change(() => call('PATCH', `chats/${c.id}`, { pinned: !c.pinned })) },
    { icon: 'pen', label: 'Rename', run: async () => { const title = await ask({ title: 'Rename chat', value: c.title, ok: 'Rename' }); if (title) { if (S.chat?.id === c.id) S.chat.title = title; await change(() => call('PATCH', `chats/${c.id}`, { title })); } } },
    { icon: 'folder', label: 'Move to project', run: () => menu(anchor, [
      ...S.projects.filter((p) => p.id !== c.project_id).map((p) => ({ icon: 'folder', label: p.name, run: () => moveChat(c, p.id) })),
      c.project_id && { icon: 'x', label: 'Take out of project', run: () => moveChat(c, null) },
      { icon: 'plus', label: 'New project', run: async () => { const id = await makeProject(); if (id) moveChat(c, id); } },
    ]) },
    { icon: 'trash', label: 'Delete', danger: true, run: async () => {
      if (!(await ask({ title: 'Delete this chat?', text: `"${c.title}" and anything built in it will be gone for good.`, ok: 'Delete', danger: true }))) return;
      await slideOut(row);
      await change(() => removeChat(c.id));
    } },
  ]);
}
/** Deletes a chat with everything in it. */
export async function removeChat(id) {
  S.live.get(id)?.stop.abort();
  S.live.delete(id);
  await call('DELETE', `chats/${id}`);
  dropTab(id);
  if (S.chat?.id === id) goHome();
  loadChats().catch(() => {});
  loadApps().catch(() => {});
}
const moveChat = async (c, project) => { if (S.chat?.id === c.id) S.chat.project_id = project; await change(() => call('PATCH', `chats/${c.id}`, { project })); };

let rowsSeen; // chats that were already in the list, so only new ones move in
function chatRow(c) {
  const on = S.view === 'chat' && S.chat?.id === c.id;
  const row = h(`div.chat-row${on ? '.on' : ''}${rowsSeen && !rowsSeen.has(c.id) ? '.in' : ''}`,
    h('button.open', { type: 'button', title: c.title, 'aria-current': on ? 'page' : null, onclick: () => { closeOnSmall(); openChat(c.id); } }, S.live.has(c.id) ? h('i.dot', { title: 'Working' }) : null, h('span', c.title)),
    h('button.icon-btn.more', { type: 'button', 'aria-label': `Options for ${c.title}`, 'aria-haspopup': 'menu', onclick: (e) => chatMenu(c, e.currentTarget, row) }, icon('dots')));
  return row;
}
let rowsMost = 100; // drawing thousands of them would make the sidebar slow
function drawChats() {
  if (!chatsEl) return;
  drawAppsLink();
  const kids = [];
  if (!S.query) {
    kids.push(h('div.list-top', h('h3', 'Projects'), h('button.icon-btn', { type: 'button', title: 'New project', 'aria-label': 'New project', 'aria-haspopup': 'menu', onclick: (e) => menu(e.currentTarget, [{ icon: 'folder', label: 'Empty project', run: async () => { const id = await makeProject(); if (id) openProject(id); } }, { icon: 'github', label: 'From a GitHub repository', run: openRepo }]) }, icon('plus'))));
    for (const p of S.projects) {
      const on = projectNow()?.id === p.id;
      kids.push(h(`div.chat-row${on ? '.on' : ''}`, h('button.open', { type: 'button', title: p.name, 'aria-current': on ? 'page' : null, onclick: () => { closeOnSmall(); openProject(p.id); } }, icon(p.repo ? 'github' : 'folder'), h('span', p.name)),
        h('button.icon-btn.more', { type: 'button', 'aria-label': `Options for ${p.name}`, 'aria-haspopup': 'menu', onclick: (e) => projectMenu(p, e.currentTarget) }, icon('dots'))));
    }
  }
  // Chats in a project live on its page. Searching finds them all.
  const list = S.query ? S.chats : S.chats.filter((c) => !c.project_id);
  let g;
  for (const c of list.slice(0, rowsMost)) {
    const now = groupOf(c);
    if (now !== g) kids.push(h('h3', g = now));
    kids.push(chatRow(c));
  }
  if (list.length > rowsMost) kids.push(h('button.btn.small.bare.older', { type: 'button', onclick: () => { rowsMost += 200; drawChats(); } }, `Show older chats (${list.length - rowsMost})`));
  if (!list.length) kids.push(h('p.empty-list', S.query ? `Nothing found for "${S.query}".` : 'Your chats show up here.'));
  if (!S.query) rowsSeen = new Set(S.chats.map((c) => c.id));
  chatsEl.replaceChildren(...kids);
}
const change = async (fn) => { try { await fn(); await loadChats(); if (S.view === 'project') drawMain(); } catch (e) { toast(e.message); } };

/* ---------- projects ---------- */

async function makeProject() {
  const name = await ask({ title: 'New project', text: 'Keeps chats about one thing together, with their own instructions.', value: '', ok: 'Create' });
  if (!name) return null;
  try { const { id } = await call('POST', 'projects', { name }); await loadProjects(); drawChats(); return id; } catch (e) { toast(e.message); return null; }
}
function projectMenu(p, anchor) {
  const after = async () => { await loadProjects(); drawChats(); drawTop(); if (S.view === 'project') drawMain(); };
  menu(anchor, [
    { icon: 'pen', label: 'Rename', run: async () => { const name = await ask({ title: 'Rename project', value: p.name, ok: 'Rename' }); if (name) try { await call('PATCH', `projects/${p.id}`, { name }); await after(); } catch (e) { toast(e.message); } } },
    { icon: 'trash', label: 'Delete', danger: true, run: async () => {
      if (!(await ask({ title: `Delete ${p.name}?`, text: 'Its chats stay. Its instructions, files and notes are gone for good.', ok: 'Delete', danger: true }))) return;
      try {
        await call('DELETE', `projects/${p.id}`);
        if (S.chat?.project_id === p.id) S.chat.project_id = null;
        if (S.view === 'project' && S.project === p.id) goHome();
        await loadProjects();
        await loadChats();
      } catch (e) { toast(e.message); }
    } },
  ]);
}
export function openProject(id) {
  leave();
  S.temp = false;
  Object.assign(S, { view: 'project', project: id, chat: null });
  arrive();
  drawChats();
  drawMain();
}
function projectView() {
  const p = projectNow();
  const list = [...S.known.values()].filter((c) => c.project_id === p.id).sort((a, b) => b.updated - a.updated);
  const save = async (patch) => { await call('PATCH', `projects/${p.id}`, patch); Object.assign(p, patch); };
  const sw = h('button.switch', { type: 'button', role: 'switch', 'aria-label': 'Remember other chats', 'aria-checked': String(p.remember), onclick: () => { const v = !p.remember; sw.setAttribute('aria-checked', String(v)); save({ remember: v }).catch((e) => { sw.setAttribute('aria-checked', String(!v)); toast(e.message); }); } });
  const spent = h('p.hint');
  call('GET', `projects/${p.id}/use`).then((u) => { if (u.sent) spent.textContent = `About ${short(u.sent)} tokens sent and ${short(u.got)} received in ${u.chats} ${u.chats === 1 ? 'chat' : 'chats'}${u.cost > 0 ? `, ${about(u.cost)}` : ''}.`; }).catch(() => {});
  return h('div.project', h('div.project-in',
    h('header', icon(p.repo ? 'github' : 'folder'), h('h1', p.name), p.repo ? h('a.btn.small', { href: `https://github.com/${p.repo}`, target: '_blank', rel: 'noreferrer', title: 'Open on GitHub' }, icon('open'), p.repo) : null, h('button.icon-btn', { type: 'button', 'aria-label': 'Project options', 'aria-haspopup': 'menu', onclick: (e) => projectMenu(p, e.currentTarget) }, icon('dots'))),
    tip('project'), modeBar(), composerEl,
    h('div.project-cols',
      h('section', h('h2', 'Chats'), list.length ? h('div.rows.plain', list.map(chatRow)) : h('p.hint', 'Start one above, or move a chat here from the sidebar.'), spent, knowledgeBox(p)),
      h('section', h('h2', 'Project settings'), saving('Instructions', p.instructions, (v) => save({ instructions: v }), { placeholder: 'What every AI should know in this project', max: 8000, tall: true }),
        h('div.opt', h('div', h('b', 'Remember other chats'), h('small', 'The AIs can use what was said in this project before.')), sw)))));
}

/* ---------- tabs ---------- */

const saveTabs = () => savePrefs({ tabs: S.tabs.slice() });
function addTab(id) {
  if (S.tabs.includes(id)) return;
  S.tabs.push(id);
  if (S.tabs.length > 12) S.tabs.shift();
  S.newTab = id;
  saveTabs();
}
function dropTab(id) {
  if (!S.tabs.includes(id)) return;
  S.tabs = S.tabs.filter((x) => x !== id);
  saveTabs();
}
function closeTab(id) {
  const at = S.tabs.indexOf(id);
  const here = S.view === 'chat' && S.chat.id === id;
  if (S.temps.delete(id)) {
    S.live.get(id)?.stop.abort();
    S.known.delete(id);
    call('DELETE', `chats/${id}`).catch((e) => toast(e.message));
  }
  dropTab(id);
  if (!here) drawTop();
  else if (S.tabs.length) openChat(S.tabs[Math.min(at, S.tabs.length - 1)]);
  else goHome();
}
function tabStrip() {
  const extra = S.view !== 'chat' ? { home: 'New chat', project: projectNow()?.name, apps: 'My apps' }[S.view] : S.chat.id == null ? S.chat.title : null;
  if (!S.tabs.length && S.view !== 'chat') return h('div.tabstrip');
  const strip = h('div.tabstrip', { role: 'group', 'aria-label': 'Open chats' },
    S.tabs.map((id) => {
      const c = S.chat?.id === id ? S.chat : S.known.get(id);
      const on = S.view === 'chat' && S.chat.id === id;
      return h(`div.tab${on ? '.on' : ''}${S.newTab === id ? '.in' : ''}`, { onauxclick: (e) => { if (e.button === 1) closeTab(id); } },
        h('button.tab-open', { type: 'button', title: c?.title, 'aria-current': on ? 'page' : null, onclick: () => { if (!on) openChat(id); } }, S.live.has(id) ? h('i.dot', { title: 'Working' }) : null, h('span', c?.title || 'Chat')),
        h('button.tab-x', { type: 'button', 'aria-label': `Close ${c?.title || 'chat'}`, title: 'Close tab', onclick: () => closeTab(id) }, icon('x')));
    }),
    extra ? h('div.tab.on', h('span.tab-open', h('span', extra))) : null,
    S.view === 'home' ? null : h('button.icon-btn', { type: 'button', 'aria-label': 'New tab', title: 'New tab', onclick: () => goHome() }, icon('plus')));
  S.newTab = null;
  glide(strip, 'tabs', { on: '.tab.on' });
  // Only the strip itself may scroll: scrollIntoView would also push the whole page sideways in a small window.
  requestAnimationFrame(() => { const on = strip.querySelector('.tab.on'); if (on) strip.scrollLeft = on.offsetLeft + on.offsetWidth - strip.clientWidth + 44; });
  return strip;
}

/* Every page keeps its own unsent text, so switching tabs loses nothing. */
const place = () => (S.view === 'chat' ? `chat ${S.chat.id}` : S.view === 'project' ? `project ${S.project}` : S.view);
let going = 0; // counts the pages that were asked for, so a slow one never replaces a later one
const leave = () => {
  going++;
  cancelVoice();
  endTip();
  S.drafts.set(place(), { draft: S.draft, pics: S.pics, docs: S.docs, quote: S.quote, edit: S.edit });
};
const arrive = () => {
  const d = S.drafts.get(place());
  Object.assign(S, { draft: d?.draft || '', pics: d?.pics || [], docs: d?.docs || [], quote: d?.quote || null, edit: d?.edit || null });
};

export function goHome(mode) {
  leave();
  if (S.view !== 'home') S.temp = false;
  if (mode) S.mode = mode;
  Object.assign(S, { view: 'home', chat: null, project: null });
  arrive();
  closeOnSmall();
  drawChats();
  drawMain();
}

/** `stay` loads the open chat again and leaves the pane as it is. */
export async function openChat(id, { stay } = {}) {
  const mine = ++going;
  try {
    const c = await call('GET', `chats/${id}`);
    if (mine !== going) return;
    leave();
    Object.assign(S, { chat: c, view: 'chat', mode: c.mode, project: null });
    if (!stay) resetPane();
    arrive();
    addTab(id);
    const live = S.live.get(id);
    if (live?.redo) while (c.messages.at(-1)?.role === 'assistant') c.messages.pop();
    if (live) { c.messages.push(live.msg); if (live.msg.draft) c.files = live.msg.draft; }
    drawChats();
    drawMain();
    if (c.files.length && (c.mode === 'build' || S.pane)) refreshPreview(stay);
    loadContext();
  } catch (e) { toast(e.message); }
}

/* ---------- main area ---------- */

let topEl; let bodyEl; let threadEl; let scrollEl; let composerEl; let noteEl; let shown;

function drawMain() {
  const was = composerEl?.isConnected && composerEl.getBoundingClientRect();
  topEl = h('div.top');
  // Only a real change of page moves in, not a redraw of the same one.
  const page = S.view === 'home' ? `home ${S.mode}` : place();
  const moved = page !== shown;
  bodyEl = h(`div.body${!moved ? '' : page.startsWith('home ') && shown?.startsWith('home ') ? '.shift' : '.arrive'}`);
  shown = page;
  mainEl.replaceChildren(topEl, bodyEl);
  drawTop();
  threadEl = scrollEl = noteEl = null;
  dropPane();
  composerEl = h('div.composer');
  if (S.view === 'home') bodyEl.replaceChildren(h('div.talk', homeView()));
  else if (S.view === 'project') bodyEl.replaceChildren(h('div.talk', projectView()));
  else if (S.view === 'apps') bodyEl.replaceChildren(h('div.talk', appsView(S.apps, redrawApps)));
  else {
    threadEl = h('div.thread', { 'aria-live': 'off' });
    scrollEl = h('div.scroll', threadEl);
    bodyEl.replaceChildren(h('div.talk', scrollEl, h('div.dock', noteEl = h('div'), composerEl)));
    drawThread();
    if (S.chat.mode === 'build' || S.pane) { bodyEl.classList.add('split'); bodyEl.classList.toggle('show-talk', S.showTalk); bodyEl.append(placePane()); drawSpace(); }
    dockNote();
  }
  drawComposer();
  if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight; // now that the message box has its height
  if (moved) travel(was);
}
/** Opens or closes the pane next to a chat without drawing the chat again. */
export function paneMoved() {
  if (S.view !== 'chat' || !bodyEl) return;
  const there = bodyEl.querySelector('.space:not(.bye)');
  const want = S.chat.mode === 'build' || S.pane;
  if (want && !there) { const el = placePane(); el.classList.add('in'); bodyEl.append(el); drawSpace(); } else if (!want && there) { there.classList.add('bye'); setTimeout(() => there.remove(), still() ? 0 : 280); dropPane(); }
  bodyEl.classList.toggle('split', want);
  bodyEl.classList.toggle('show-talk', S.showTalk);
  drawTop();
}
/** The line above the message box, when there is something to say. */
export function dockNote() { if (noteEl && S.view === 'chat') noteEl.replaceChildren(...[trackNote(), roomNote()].filter(Boolean)); }
/** Moves the message box from where it was on the last page to its new place. */
function travel(was) {
  if (still() || !composerEl.isConnected) return;
  const now = composerEl.getBoundingClientRect();
  const from = was ? { transform: `translate(${Math.abs(was.width - now.width) < 2 ? was.left - now.left : 0}px, ${was.top - now.top}px)` } : { transform: 'translateY(10px)', opacity: 0 };
  composerEl.animate([from, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.22, 1, .36, 1)' });
}

export function drawTop() {
  if (!topEl) return;
  const closed = shellEl.classList.contains('closed');
  const kids = [];
  if (closed) kids.push(h('button.icon-btn', { type: 'button', 'aria-label': 'Show sidebar', title: 'Show sidebar', onclick: toggleSide }, icon('side')), h('button.icon-btn', { type: 'button', 'aria-label': 'New chat', title: 'New chat', onclick: () => goHome() }, icon('plus')));
  kids.push(tabStrip());
  if (S.view === 'home') kids.push(h('button.btn.small.temp', { type: 'button', 'aria-pressed': String(S.temp), title: 'A chat that uses no memory and is gone when you close it', onclick: () => { S.temp = !S.temp; keepDraft(); drawMain(); } }, icon('ghost'), h('span', 'Temporary')));
  if (S.view === 'chat' && S.chat.temporary) kids.push(h('span.tag', 'Temporary'));
  if (S.view === 'chat') {
    const p = projectNow();
    if (p) kids.push(h('button.btn.small.bare', { type: 'button', title: 'Open the project', onclick: () => openProject(p.id) }, icon('folder'), h('span', p.name)));
    const m = meterButton();
    if (m) kids.push(m);
    if (S.chat.mode === 'build' || S.pane) kids.push(h('button.btn.small.only-small', { type: 'button', onclick: () => { S.showTalk = !S.showTalk; bodyEl.classList.toggle('show-talk', S.showTalk); drawTop(); } }, S.showTalk ? (S.chat.mode === 'build' ? 'Show app' : 'Show file') : 'Show chat'));
  }
  topEl.replaceChildren(...kids);
}
const modeBar = () => glide(h('div.modes', { role: 'group', 'aria-label': 'Mode' }, ['chat', 'research', 'build'].map((id) =>
  h('button', { type: 'button', 'data-tour': id === 'build' && id, 'aria-pressed': String(S.mode === id), onclick: () => { if (S.view === 'home') { goHome(id); return; } S.mode = id; drawMain(); } }, icon(MODES[id][0]), MODES[id][1]))), 'modes');
const keepDraft = () => { const t = composerEl?.querySelector('textarea'); if (t) S.draft = t.value; };

const HOME = {
  chat: { text: 'Several AIs work on it. You get one best answer.', ideas: ['Plan a weekend in Rome as a checklist', 'Compare three phones in a table', 'What can Sapphire do?'] },
  research: { text: 'Reads the live web, writes a report and checks it against its sources.', ideas: ['Compare heat pumps and gas boilers', 'What is known about creatine?', 'How do solid-state batteries work?'] },
  build: { text: 'Describe an app. Sapphire builds it, tests it and fixes it before you get it.', ideas: ['A habit tracker with streaks', 'A snake game with levels', 'A script that sorts my downloads'] },
};

function homeView() {
  const hour = new Date().getHours();
  const hi = hour < 6 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const m = HOME[S.mode];
  return h('div.home',
    h('div.hello', sapphOrGem(), h('h1', S.temp ? 'Temporary chat' : `${hi}, ${S.user.name.split(' ')[0]}`), h('p', S.temp ? 'Uses no memory and learns nothing. It is gone when you close its tab or Sapphire.' : m.text)),
    modeBar(), composerEl,
    h('div.ideas', m.ideas.map((t) => h('button', { type: 'button', onclick: () => { S.draft = t; drawComposer(); composerEl.querySelector('textarea').focus(); } }, t))),
    // Only for people who never chose: everyone new gets this question in the welcome setup.
    prefs().open === undefined ? h('p.nudge', 'New: Nemotron answers for free, without an account.', h('button.link', { type: 'button', onclick: () => connect('kilo') }, 'Turn on')) : tip(S.temp ? 'temporary' : S.mode) || addMore());
}

/** Offers the big names until one is connected or the user has seen enough of it. */
function addMore() {
  if (S.temp || prefs().tip === false || S.providers.some((p) => ['chatgpt', 'google', 'openrouter', 'openai'].includes(p.id) && p.connected)) return null;
  const add = (id, label) => h('button.link', { type: 'button', onclick: () => connect(id) }, label);
  return h('p.nudge', 'Add your own:', add('chatgpt', 'ChatGPT'), add('google', 'Gemini'), add('openrouter', 'OpenRouter'),
    h('button.icon-btn', { type: 'button', 'aria-label': 'Hide this tip', title: 'Hide', onclick: () => { savePrefs({ tip: false }); drawMain(); } }, icon('x')));
}

/* ---------- composer ---------- */

export const EFFORTS = { auto: 'Auto', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
const modelNow = () => S.models.find((x) => x.id === S.model);
export const effortsNow = () => (['fusion', 'auto'].includes(S.model) ? ['low', 'medium', 'high'] : modelNow()?.efforts || []);
const usesChatGPT = (mode) => S.model.startsWith('chatgpt:') || (S.model === 'fusion' && mode === 'build' && prefs().plans !== false && !prefs().panel?.length && S.models.some((x) => x.provider === 'chatgpt'));
/** An AI the user also has through a plan. In Build the plan goes first, so the paid one is only a backup. */
const onPlan = (x) => prefs().plans !== false && S.models.some((y) => y.plan && y.ready && !(y.waitUntil > Date.now()) && y.family === x.family);
/** The paid AIs that will answer from this message box, as far as that is sure before asking. */
function costly(mode) {
  const paid = S.models.filter((x) => x.ready && !x.spent && !x.free && !x.plan && !x.local);
  if (S.model !== 'fusion') return paid.filter((x) => x.id === S.model);
  if (prefs().panel?.length) return paid.filter((x) => prefs().panel.includes(x.id));
  return mode === 'build' && prefs().paid ? paid.filter((x) => !onPlan(x)).map((x) => ({ ...x, name: 'Build' })) : [];
}
/** The best paid builders, while the user never said whether Build may use them. */
function builders(mode) {
  if (mode !== 'build' || S.view === 'chat' || S.model !== 'fusion' || prefs().paid !== undefined || prefs().panel?.length) return [];
  const paid = S.models.filter((x) => x.ready && !x.spent && !x.free && !x.plan && !x.local && !onPlan(x)).sort((a, b) => b.build - a.build);
  return paid.filter((x, i) => paid.findIndex((y) => y.family === x.family) === i).slice(0, 2);
}
const mayPay = (paid) => async () => { await savePrefs({ paid }); drawComposer(); };
const KINDS = { button: 'Button', a: 'Link', input: 'Field', textarea: 'Field', select: 'Field', img: 'Picture', svg: 'Picture', canvas: 'Drawing', h1: 'Heading', h2: 'Heading', h3: 'Heading', p: 'Text', li: 'Item', ul: 'List', table: 'Table', nav: 'Menu' };
/** What the user pointed at in the app, in words. */
const pointed = (p) => { const tag = /^\w+/.exec(p.at.split(' > ').at(-1))?.[0]; return `${KINDS[tag] || 'Part'}${p.text ? ` "${p.text}"` : ` ${p.at.split(' > ').at(-1)}`}`; };
/** What a chat is known by in the list of running answers. A new one has no number yet. */
const keyOf = (chat) => chat.id ?? chat;
const busyChat = () => S.view === 'chat' && S.live.get(keyOf(S.chat));

export function drawComposer() {
  if (!composerEl) return;
  const old = composerEl.querySelector('textarea');
  const hadFocus = old && document.activeElement === old;
  if (S.effort !== 'auto' && !effortsNow().includes(S.effort)) S.effort = 'auto';
  const live = busyChat();
  const ta = h('textarea', { rows: 1, 'aria-label': 'Message', placeholder: S.view === 'chat' ? (S.point ? 'What should change about this?' : S.chat.mode !== 'build' ? 'Reply' : S.chat.files.length ? 'Ask for a change' : 'Say more about your idea') : { chat: 'Ask anything', research: 'What should Sapphire research?', build: 'What do you want to build?' }[S.mode], value: S.draft });
  const fit = () => { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight}px`; };
  const send = h('button.send', { type: 'button', 'aria-label': live ? 'Stop' : 'Send', title: live ? 'Stop' : 'Send', onclick: () => (live ? live.stop.abort() : submit()) }, icon(live ? 'stop' : 'up'));
  const sync = () => { send.disabled = !live && ((!ta.value.trim() && !S.pics.length && !S.docs.length) || S.docs.some((d) => d.reading)); };
  ta.addEventListener('input', () => { S.draft = ta.value; fit(); sync(); });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && S.edit) { e.preventDefault(); stopEdit(); return; }
    if (e.key !== 'Enter' || e.isComposing) return;
    const plain = prefs().enterSends !== false;
    if (plain ? !e.shiftKey : e.ctrlKey || e.metaKey) { e.preventDefault(); if (!live && !send.disabled) submit(); }
  });
  ta.addEventListener('paste', (e) => { const f = [...e.clipboardData.files]; if (f.length && !e.clipboardData.getData('text/plain')) { e.preventDefault(); addFiles(f); } });
  const pick = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => addFiles([...pick.files]) });
  const fused = S.model === 'fusion';
  const mode = S.view === 'chat' ? S.chat.mode : S.mode;
  const dear = costly(mode);
  const best = builders(mode);
  composerEl.classList.toggle('listening', dictating());
  composerEl.replaceChildren(...[
    S.edit && S.view === 'chat' && h('div.pointed', icon('pen'), h('span', 'Changing your message'), h('button.icon-btn', { type: 'button', title: 'Leave it as it was (Esc)', 'aria-label': 'Leave it as it was', onclick: stopEdit }, icon('x'))),
    S.quote && S.view === 'chat' && h('div.pointed', icon('quote'), h('span', S.quote.replace(/\s+/g, ' ')), h('button.icon-btn', { type: 'button', title: 'Leave it out', 'aria-label': 'Leave it out', onclick: () => { S.quote = null; drawComposer(); } }, icon('x'))),
    (S.pics.length || S.docs.length) && h('div.thumbs', S.docs.map(docChip), S.pics.map((p, i) => h('div.thumb', h('img', { src: p, alt: 'Attached picture' }), h('button', { type: 'button', 'aria-label': 'Remove picture', onclick: () => { S.pics.splice(i, 1); drawComposer(); } }, icon('x'))))),
    S.point && S.view === 'chat' && h('div.pointed', icon('point'), h('span', pointed(S.point)), h('button.icon-btn', { type: 'button', title: 'Leave it out', 'aria-label': 'Leave it out', onclick: () => { S.point = null; drawComposer(); } }, icon('x'))),
    ta,
    voiceBar() || h('div.tools', pick,
      h('button.icon-btn', { type: 'button', 'aria-label': 'Add files or pictures', title: 'Add files or pictures', onclick: () => pick.click() }, icon('clip')),
      mode === 'research' ? null : h('button.pill', { type: 'button', 'data-tour': 'research', 'aria-pressed': String(S.web), title: S.web ? 'Research is on: it looks things up online first' : 'Look things up online before answering', onclick: () => { S.web = !S.web; drawComposer(); } }, icon('pickaxe'), h('span', 'Research')),
      h('span.grow'),
      h('button.pill', { type: 'button', 'data-tour': 'model', 'aria-haspopup': 'dialog', title: 'Choose a model and effort', onclick: (e) => pickModel(e.currentTarget) }, fused ? h('img', { src: '/icon-192.png', alt: '' }) : S.model === 'auto' ? icon('bolt') : null, h('span', fused ? 'Fusion' : S.model === 'auto' ? 'Best free' : modelNow()?.name || 'Choose a model'), S.effort === 'auto' ? null : h('em', EFFORTS[S.effort]), icon('down')),
      micButton(), send),
    best.length && h('div.credit.ask-paid', { role: 'note' }, icon('info'), h('span', `Build is at its best with ${best.map((x) => x.name).join(' and ')}. They use credit from your ${[...new Set(best.map(serviceOf))].join(' and ')} account.`), h('button.btn.small.main', { type: 'button', onclick: mayPay(true) }, 'Use them'), h('button.btn.small', { type: 'button', onclick: mayPay(false) }, 'Stay free')),
    dear.length && creditNote(dear.map((x) => ({ name: x.name, from: serviceOf(x) }))),
    usesChatGPT(mode) && h('p.plan-line', 'Using ChatGPT plan', h('a', { href: 'https://chatgpt.com/settings/usage', target: '_blank', rel: 'noreferrer' }, 'Manage usage'))].filter(Boolean));
  composerEl.ondragover = (e) => { e.preventDefault(); composerEl.classList.add('drop'); };
  composerEl.ondragleave = () => composerEl.classList.remove('drop');
  composerEl.ondrop = (e) => { e.preventDefault(); composerEl.classList.remove('drop'); addFiles([...e.dataTransfer.files]); };
  fit();
  sync();
  if (hadFocus || (!live && !document.querySelector('dialog[open]') && !openPicker())) { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); }
}

const micButton = () => h('button.icon-btn', { type: 'button', 'aria-label': 'Dictate', title: S.info.platform === 'darwin' ? 'Dictate (⌘D)' : 'Dictate (Ctrl+D)', onclick: speak }, icon('mic'));
/** Listens, and adds what was said to the message box it started in, also when another page is open by then. */
function speak() {
  const from = place();
  const join = (old, text) => (old.trim() ? `${old.trimEnd()} ${text}` : text);
  dictate({
    insert: (text) => {
      if (place() === from) { S.draft = join(S.draft, text); return; }
      const d = S.drafts.get(from) || { draft: '', pics: [], docs: [] };
      S.drafts.set(from, { ...d, draft: join(d.draft, text) });
      toast('Your dictation is in the message box where you started.', 5000);
    },
    redraw: drawComposer,
  });
}

const MOST = 1568; // pixels on the longest side, which is all the AIs look at
/** A photo as a smaller JPEG. */
async function shrinkPicture(f) {
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, MOST / Math.max(bmp.width, bmp.height));
    const c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.88);
  } catch { toast(`Couldn't open ${f.name}.`); return null; }
}
const [MOST_PICS, MOST_DOCS] = [4, 8];
/** Pictures go along as they are. Of every other file the words are read here first. */
async function addFiles(files) {
  const { pics, docs } = S; // the boxes these belong to, also when another chat is open by the time they are read
  const show = () => { if (S.docs === docs) { keepDraft(); drawComposer(); } };
  const wrong = [];
  let tooMany = false;
  const put = (list, x, most) => { if (list.length < most) list.push(x); else tooMany = true; };
  const jobs = [];
  for (const f of files) {
    if (/^image\/(png|jpeg|webp|gif|bmp|avif)$/.test(f.type)) { jobs.push(async () => { const url = await shrinkPicture(f); if (url) put(pics, url, MOST_PICS); }); continue; }
    const was = docs.findIndex((d) => d.name === f.name);
    if (was < 0 && docs.length >= MOST_DOCS) { tooMany = true; continue; }
    const doc = { name: f.name, size: 0, reading: true };
    if (was < 0) docs.push(doc); else docs[was] = doc; // the same file again is a newer one
    jobs.push(async () => {
      try {
        const { text, pictures } = await readFile(f);
        if (text) Object.assign(doc, { text, size: text.length, reading: false });
        else {
          // Scanned: the AIs look at the first pages.
          docs.splice(docs.indexOf(doc), 1);
          for (const p of pictures) put(pics, p, MOST_PICS);
          toast(`${f.name} is a scan, so its first pages go along as pictures.`, 5000);
        }
      } catch (e) { const at = docs.indexOf(doc); if (at >= 0) docs.splice(at, 1); wrong.push(e.message); }
    });
  }
  show();
  for (const job of jobs) { await job(); show(); }
  if (tooMany) wrong.push(`At most ${MOST_PICS} pictures and ${MOST_DOCS} files go with one message.`);
  if (wrong.length) toast(wrong.slice(0, 3).join(' '), 7000);
}
const docChip = (d) => h('div.doc', d.reading ? spin() : icon('file'), h('span', { title: d.name }, d.name), h('button', { type: 'button', 'aria-label': `Remove ${d.name}`, onclick: () => { S.docs.splice(S.docs.indexOf(d), 1); drawComposer(); } }, icon('x')));

/** Puts a message that was sent back in the box. What was being typed comes back when this is stopped. */
function startEdit(m) {
  if (busyChat()) return;
  keepDraft();
  const before = S.edit?.before || { draft: S.draft, pics: S.pics, docs: S.docs, quote: S.quote };
  Object.assign(S, { edit: { id: m.id, before }, draft: m.content, pics: [...(m.images || [])], docs: (m.docs || []).map((d) => ({ ...d })), quote: null, point: m.point || null });
  drawComposer();
  composerEl.querySelector('textarea').focus();
}
function stopEdit() {
  const { before } = S.edit;
  Object.assign(S, before, { edit: null, point: null });
  drawComposer();
}

const openPicker = () => document.querySelector('.picker:not(.bye)');
/* ---------- asking ---------- */

export function submit(redo = false, textOverride, { web = S.web, sure } = {}) {
  const typed = textOverride === undefined && !redo;
  let text = (textOverride ?? S.draft).trim();
  if (typed && S.quote && S.view === 'chat') text = `${S.quote.replace(/^/gm, '> ')}\n\n${text}`.trim();
  const docs = typed ? S.docs : [];
  if (!redo && !text && !S.pics.length && !docs.length) return;
  if (docs.some((d) => d.reading) || busyChat()) return;
  // Nothing on yet: ask now, then send what was typed.
  if (!S.models.some((x) => x.ready)) { connect('kilo', { then: () => { drawComposer(); submit(redo, textOverride, { web }); } }); return; }
  const edit = typed && S.view === 'chat' && S.edit;
  const from = edit ? S.chat.messages.findIndex((m) => m.id === edit.id) : -1;
  if (from >= 0 && !sure && S.chat.messages.length > from + 2) {
    ask({ title: 'Go on from here?', text: 'What was said after this message is replaced by the new answer.', ok: 'Send' }).then((ok) => { if (ok) submit(redo, textOverride, { web, sure: true }); });
    return;
  }
  const mode = S.view === 'chat' ? S.chat.mode : S.mode;
  const projectId = S.view === 'project' ? S.project : null;
  const temporary = S.view === 'home' && S.temp;
  S.drafts.delete(place());
  const body = { chatId: S.chat?.id, projectId: projectId || undefined, temporary: temporary || undefined, mode, model: S.model, effort: S.effort === 'auto' ? undefined : S.effort, web, redo,
    ...(redo ? {} : { text, images: S.pics, docs: docs.map(({ name, text: t }) => ({ name, text: t })), point: S.point || undefined, edit: from >= 0 ? edit.id : undefined }) };
  if (S.view !== 'chat') { Object.assign(S, { view: 'chat', project: null, chat: { id: null, title: text.slice(0, 52).replace(/^\p{Ll}/u, (c) => c.toUpperCase()) || docs[0]?.name || 'Picture', mode, project_id: projectId, temporary, messages: [], files: [] } }); resetPane(); }
  const chat = S.chat;
  const live = { chat, redo, stop: new AbortController(), files: redo || from >= 0 };
  if (redo) { live.old = []; while (chat.messages.at(-1)?.role === 'assistant') live.old.unshift(chat.messages.pop()); } else {
    if (from >= 0) { chat.messages.splice(from); if (chat.summary_to >= edit.id) chat.summary_to = 0; }
    chat.messages.push(live.mine = { role: 'user', content: text || (docs.length ? `What is in ${docs.length === 1 ? 'this file' : 'these files'}?` : S.pics.length === 1 ? 'Look at this picture.' : 'Look at these pictures.'), images: S.pics, docs: docs.map(({ name, size }) => ({ name, size })), point: S.point, fresh: true });
  }
  const msg = live.msg = { role: 'assistant', content: '', live: true, steps: [], fresh: true };
  chat.messages.push(msg);
  if (typed) Object.assign(S, edit?.before || { draft: '' }, { edit: null, quote: null });
  if (typed && !edit) S.docs = [];
  if (!edit) S.pics = [];
  S.point = null;
  S.live.set(keyOf(chat), live);
  drawMain();
  run(live, body);
}

/** Puts the answer back that was there before "Answer again", because nothing new came. */
async function putBack(live) {
  const { msg, chat, old } = live;
  Object.assign(old.at(-1), { error: msg.error || msg.back?.error, need: msg.need || msg.back?.need, fresh: false });
  chat.messages.splice(chat.messages.indexOf(msg), 1, ...old);
  if (S.view !== 'chat' || S.chat?.id !== chat.id) return;
  if (S.chat !== chat) { await openChat(chat.id, { stay: true }); return; }
  drawThread();
  keepDraft();
  drawComposer();
}

async function run(live, body) {
  const { msg, chat } = live;
  const redraw = throttle(() => { if (S.chat === chat || S.chat?.id === chat.id) updateLive(msg); }, 70);
  const on = {
    chat: (d) => {
      S.live.delete(keyOf(chat));
      Object.assign(chat, { id: d.id, title: d.title });
      if (live.mine) live.mine.id = d.asked;
      S.live.set(d.id, live);
      if (d.temporary) { S.temps.set(d.id, { id: d.id, title: d.title, mode: d.mode, project_id: null, updated: Date.now(), temporary: 1 }); S.known.set(d.id, S.temps.get(d.id)); }
      addTab(d.id);
      if (S.chat === chat) { shown = `chat ${d.id}`; drawTop(); }
      loadChats().catch(() => {});
    },
    stage: (d) => { const at = msg.steps.findIndex((s) => s.id === d.id); if (at >= 0) msg.steps[at] = d; else msg.steps.push(d); },
    sources: (d) => { msg.sources = d; }, paid: (d) => { msg.paid = d; }, panel: (d) => { msg.panel = d; }, model: (d) => { msg.model = d.name; },
    panelist: (d) => { msg.panel = msg.panel.map((x) => (x.id === d.id ? { ...x, ...d } : x)); },
    text: (d) => { msg.content += d; }, think: (d) => { msg.think = (msg.think || '') + d; },
    whole: (d) => { msg.content = d; }, check: (d) => { msg.check = d; }, questions: (d) => { msg.questions = d; },
    // The app as it is now. It can be used while Sapphire goes on testing it.
    draft: (d) => { msg.draft = d; if (S.view !== 'chat' || S.chat.id !== chat.id) return; S.chat.files = d; Object.assign(S, { ver: null, from: null }); refreshPreview(true); },
    done: (d) => { if (d.back) { msg.back = d; msg.live = false; } else Object.assign(msg, d, { live: false, created: Date.now() }); },
    any: redraw,
  };
  try {
    await stream('ask', body, live.stop.signal, on);
    if (msg.live) msg.error = 'The connection broke before the answer was finished.';
  } catch (e) {
    if (live.stop.signal.aborted) msg.stopped = true; else { msg.error = e.message; msg.need = e.need; }
  }
  msg.live = false;
  S.live.delete(keyOf(chat));
  if (live.old?.some((m) => m.content) && !msg.content) { await putBack(live); return; }
  if (chat.id == null) { if (S.chat === chat && msg.error) { toast(msg.error, 5000); S.drafts.set('home', { draft: body.text || '', pics: body.images || [], docs: (body.docs || []).map((d) => ({ ...d, size: d.text?.length || 0 })) }); goHome(chat.mode); if (chat.temporary) { S.temp = true; drawMain(); } } else if (S.chat === chat) drawMain(); return; }
  // What was learned from this message comes a moment later, from the background.
  if (msg.id && !chat.temporary && prefs().memory !== false) call('GET', `memory/new/${msg.id}`).then((list) => { if (!list.length) return; msg.learned = list; if (S.view === 'chat' && S.chat?.id === chat.id) updateLive(msg); }).catch(() => {});
  if (S.view === 'chat' && S.chat?.id === chat.id) {
    updateLive(msg, 'end');
    if (msg.id) for (const old of outdated(msg)) updateLive(old, true);
    dockNote();
    const made = chat.mode === 'build' || msg.files || /<file\s/.test(msg.content) || (live.files && S.chat.files.length);
    if (made || msg.stopped) {
      // The library waits with this until a stopped answer is saved, once it noticed that it was.
      if (msg.stopped) await new Promise((r) => { setTimeout(r, 80); });
      const now = await call('GET', `chats/${chat.id}`).catch(() => null);
      const saved = msg.stopped && now?.messages.at(-1);
      if (saved?.role === 'assistant' && saved.stopped) { Object.assign(msg, saved); if (S.chat?.id === chat.id) updateLive(msg, true); }
      const files = made && now?.files;
      if (files && S.chat?.id === chat.id) {
        S.chat.files = files;
        const same = msg.draft?.length === files.length && files.every((f) => msg.draft.some((d) => d.path === f.path && d.content === f.content));
        delete msg.draft;
        S.ver = S.from = null;
        if (same) filesSaved(); else S.previewError = null;
        const first = msg.files?.find((p) => files.some((f) => f.path === p));
        if (same); else if (chat.mode === 'build' || !first) await refreshPreview(); else openFile(first, null, { quiet: true });
      }
    }
    keepDraft();
    drawComposer();
    loadContext();
  } else if (!msg.stopped) toast(msg.error ? `"${chat.title}" ran into a problem.` : msg.questions ? `"${chat.title}" has a question for you.` : `"${chat.title}" is ready.`, { mood: msg.error ? 'puzzled' : 'happy' });
  loadModels().then(() => { if (S.view === 'home') drawComposer(); }).catch(() => {});
  loadChats().catch(() => {});
  if (msg.files) loadApps().catch(() => {});
}

/** Runs `fn` at most every `ms`, and less often when it takes long itself, so a very long answer never slows typing. */
function throttle(fn, ms) {
  let t = null;
  let took = 0;
  return () => { t ??= setTimeout(() => { t = null; const from = performance.now(); fn(); took = performance.now() - from; }, Math.max(ms, took * 5)); };
}

/* ---------- messages ---------- */

export function drawThread() {
  const { messages, summary_to: cut } = S.chat;
  threadEl.replaceChildren(...messages.flatMap((m, i) => [m.role === 'user' ? userMsg(m) : aiMsg(m), cut && m.id <= cut && !(messages[i + 1]?.id <= cut) ? cutLine() : null].filter(Boolean)));
}
/** Fades in a part of a new message once, and carries on where it was when the message is redrawn. */
function rise(m, key, el, delay = 0) {
  if (!m.fresh) return el;
  const age = performance.now() - ((m.born ??= {})[key] ??= performance.now() + delay);
  if (age < 420) { el.classList.add('in'); el.style.animationDelay = `${-Math.round(age)}ms`; }
  return el;
}
/** A message that starts with a piece of an answer, as "Ask about this" sends it. */
const quoted = (t) => { const q = /^((?:> .*\n)+)\n?/.exec(`${t}\n`)?.[1]; return q ? [h('blockquote', q.replace(/^> /gm, '').trim()), t.slice(q.length).trim()] : t; };
const userMsg = (m) => rise(m, 'all', h('div.msg.user', m.docs?.length ? h('div.thumbs', m.docs.map((d) => h('div.doc', icon('file'), h('span', { title: d.name }, d.name)))) : null, m.images?.length ? h('div.pics', m.images.map((s) => h('img', { src: s, alt: 'Attached picture' }))) : null, m.point ? h('div.pointed', icon('point'), h('span', pointed(m.point))) : null, h('div.bubble', quoted(m.content)),
  h('div.foot', h('button.icon-btn', { type: 'button', title: 'Change your message', 'aria-label': 'Change your message', onclick: () => { if (m.id) startEdit(m); } }, icon('pen')), h('button.icon-btn', { type: 'button', title: 'Copy', 'aria-label': 'Copy your message', onclick: () => copy(m.content) }, icon('copy')))));

/** Renews a message around its thought process and the row of what was done, which stay in place: a new box would flicker and
    lose its scroll, selection and clicks. */
function keepParts(old, el) {
  const kept = new Map(); // the new part, and the old one that stays instead
  const [did, didNew] = [old, el].map((x) => x.querySelector(':scope > .did'));
  if (did && didNew && did.innerHTML === didNew.innerHTML) kept.set(didNew, did);
  const [think, thinkNew] = [old, el].map((x) => x.querySelector(':scope > details.think'));
  if (think && thinkNew) {
    const [now, then] = [think, thinkNew].map((x) => x.lastChild.firstChild);
    if (then.data.startsWith(now.data)) now.appendData(then.data.slice(now.length)); else now.data = then.data;
    kept.set(thinkNew, think);
  }
  if (!kept.size) return false;
  const stay = new Set(kept.values());
  for (const x of [...old.childNodes]) if (!stay.has(x)) x.remove();
  let at = old.firstChild;
  for (const x of [...el.childNodes]) if (kept.has(x)) at = kept.get(x).nextSibling; else old.insertBefore(x, at);
  return true;
}

function updateLive(msg, final) {
  const at = S.chat.messages.indexOf(msg);
  const old = threadEl?.querySelectorAll(':scope > .msg')[at];
  if (!old) return;
  const near = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight < 90;
  const drafts = new Map([...old.querySelectorAll('.draft')].map((d) => [d.dataset.id, d.scrollTop]));
  const focus = old.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  let el = aiMsg(msg);
  if (keepParts(old, el)) el = old; else old.replaceWith(el);
  for (const d of el.querySelectorAll('.draft')) d.scrollTop = drafts.get(d.dataset.id) || 0;
  if (focus) el.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus();
  if (near && (!final || final === 'end')) scrollEl.scrollTop = scrollEl.scrollHeight;
  if (msg.live) drawWriting();
}

export const redraw = (m) => updateLive(m, true);
/** The words of an answer, without its files and notes to the app. */
export const proseOf = (m) => splitBuild(m.content).prose;

/** A picture in a chat from before 2.0, which could still make them. */
function oldPicture(p) {
  const fig = h('figure.made', h('img', { src: p.url, alt: p.prompt, onerror: () => fig.replaceChildren(h('p.hint', 'This picture was deleted.')) }), h('figcaption', h('a.btn.small', { href: p.url, download: `sapphire-${p.id}.${p.ext}` }, icon('save'), 'Save')));
  return fig;
}

const some = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
/** What came out of testing an app, with the details behind it. */
function checkRow(m) {
  const { tested, fixed, left, polished, halted } = m.check;
  if (!tested && !fixed.length && !left.length) return null;
  const did = [tested ? 'Opened and tested it' : 'Checked the files', fixed.length && `fixed ${some(fixed.length, 'problem')}`, polished && 'improved the look'].filter(Boolean).join(', ');
  const text = left.length ? `${did}. ${some(left.length, 'problem')} left` : fixed.length || polished ? did : halted ? `${did}, but the last check stopped early` : `${did}, no problems found`;
  const part = (title, list) => (list?.length ? [h('b', title), h('ul', list.map((x) => h('li', x)))] : null);
  const last = S.chat.messages.at(-1) === m && !S.live.has(S.chat.id);
  return h(`div.checked${left.length ? '.bad' : ''}`, fixed.length || left.length || polished
    ? h('details', { open: m.openCheck, ontoggle: (e) => { m.openCheck = e.currentTarget.open; } }, h('summary', icon(left.length ? 'info' : 'check'), h('span', text)), h('div', part('Still wrong', left), part('Fixed', fixed), part('Improved', polished)))
    : h('p', icon('check'), h('span', text)),
  left.length && last ? h('button.btn.small.main', { type: 'button', onclick: () => submit(false, `These problems are still in the app, fix them:\n${left.map((x) => `- ${x}`).join('\n')}`, { web: false }) }, 'Fix it') : null);
}

const names = new Intl.ListFormat('en');
/** What happens right now, in words. Nothing when one step just ended and the next is about to start. */
function doing(m) {
  const now = m.steps.findLast((s) => s.label && !s.done);
  if (!now) return null;
  const asked = now.id === 'panel' && (m.panel || []).filter((p) => p.state === 'working').map((p) => p.name);
  if (asked?.length) return [`Asking ${names.format(asked)}`];
  if (now.id === 'write' && m.model) return [`${m.model} is ${/^Combining/.test(now.label) ? 'combining the best parts' : m.think ? 'thinking it through' : S.chat.mode === 'build' ? 'building it' : 'writing the answer'}`];
  return now.now || [now.label];
}
/** What was done for an answer, in one row. The searches and what each AI said are behind it. */
function didRow(m) {
  const steps = m.steps || [];
  const hub = steps.find((s) => s.id === 'github' && s.done && s.label);
  const research = steps.find((s) => s.id === 'research' && s.done) || (m.queries && { label: readLabel(m.sources), queries: m.queries });
  const list = m.panel || [];
  const good = list.filter((p) => p.text).length;
  // The strongest AI writes no draft: it combines the others with its own answer.
  const writer = list.find((p) => p.writer);
  const asked = !list.length ? null : !writer ? `${good} of ${list.length} AIs answered` : writer.state === 'done' || m.live ? `Combined ${good + 1} AIs` : `${good} ${good === 1 ? 'AI' : 'AIs'} answered`;
  const parts = [hub?.label, research?.label, asked].filter(Boolean);
  if (!parts.length) return null;
  const text = parts.map((x, i) => (i ? x[0].toLowerCase() + x.slice(1) : x)).join(', ');
  const queries = research?.label ? research.queries || [] : [];
  if (!queries.length && !list.length) return h('div.checked.did', h('p', icon('check'), h('span', text)));
  const open = !m.compare && list.find((p) => p.id === m.openDraft);
  return h('div.checked.did', h('details', { open: m.openDid, ontoggle: (e) => { m.openDid = e.currentTarget.open; } }, h('summary', { 'data-key': 'did', title: 'See what was done' }, icon('check'), h('span', text)), h('div',
    queries.length ? h('div.queries', queries.map((q) => h('span.query', q))) : null,
    list.length ? h('div.panelists', list.map((p) => h(`button${p.error ? '.bad' : ''}`, { type: 'button', disabled: !p.text && !p.error, 'data-key': p.id, 'aria-expanded': String(m.openDraft === p.id), title: p.text ? `See what ${p.name} said` : p.error || (p.writer ? `${p.name} writes the final answer` : p.name), onclick: () => { m.openDraft = m.openDraft === p.id ? null : p.id; m.draftNow = m.openDraft; updateLive(m, true); m.draftNow = null; } }, icon(p.text || (p.writer && p.state === 'done') ? 'check' : p.writer && m.live ? 'pen' : 'x'), h('span', p.name)))) : null,
    open ? h(`div.draft.md${m.draftNow === open.id ? '.in' : ''}`, { 'data-id': open.id, html: open.text ? markdown(draftText(open.text), m.sources) : '' }, open.text ? null : open.error) : null)));
}

/** Earlier answers to the same question, one step back or forward. */
function turnsRow(m, last) {
  if (!(m.turns?.length > 1) || S.live.has(S.chat.id) || (!last && S.chat.mode === 'build') || m.id <= S.chat.summary_to) return null;
  const at = m.turns.indexOf(m.id);
  const step = (ic, label, to) => h('button.icon-btn', { type: 'button', title: label, 'aria-label': label, 'data-key': label, disabled: to === undefined, onclick: async () => {
    const chat = S.chat;
    try {
      const r = await call('PATCH', `chats/${chat.id}/messages/${m.id}`, { show: to });
      if (S.chat !== chat) return;
      const other = chat.messages[chat.messages.indexOf(m)] = r.message;
      const old = threadEl.querySelectorAll(':scope > .msg')[chat.messages.indexOf(other)];
      const el = aiMsg(other);
      old.replaceWith(el);
      (el.querySelector(`[data-key="${label}"]:not(:disabled)`) || el.querySelector('.turns button:not(:disabled)'))?.focus();
      const changed = JSON.stringify(chat.files) !== JSON.stringify(r.files);
      chat.files = r.files;
      if (changed) { Object.assign(S, { file: null, ver: null, from: null }); await refreshPreview(true); }
      loadContext();
    } catch (e) { toast(e.message); }
  } }, icon(ic));
  return h('span.turns', step('left', 'Earlier answer', m.turns[at - 1]), h('span', `${at + 1} of ${m.turns.length}`), step('chev', 'Later answer', m.turns[at + 1]));
}

function aiMsg(m) {
  const el = h('div.msg.ai');
  const said = m.content;
  const again = () => updateLive(m, true);
  const next = () => { if (m.live && S.view === 'chat' && S.chat.messages.includes(m)) again(); };
  // Questions can be answered until something was said after them.
  const asks = m.questions && S.chat.messages.at(-1) === m;
  // While it works there is only the gem and one line. What was done folds into a row above the answer.
  const did = m.live && !said ? null : didRow(m);
  if (m.live && !said) el.append(thinking(m, doing(m), next)); else if (did) el.append(rise(m, 'did', did));
  if (m.paid?.length) el.append(rise(m, 'paid', creditNote(m.paid)));
  if (m.think) el.append(h('details.think', { open: m.openThink, ontoggle: (e) => { m.openThink = e.currentTarget.open; } }, h('summary', 'Thought process'), h('div', m.think)));

  if (asks) el.append(rise(m, 'answer', questionCard(m)));
  else if (m.compare) el.append(compareView(m));
  else if (m.content) {
    const build = splitBuild(m.id ? said : progress(said, { live: m.live }));
    if (build.prose) {
      const blocks = [];
      const md = h(`div.md${m.live ? '.typing' : ''}`, { style: m.live ? `--p:-${Math.round(performance.now() % 1000)}ms` : null, html: markdown(build.prose, m.sources, blocks) });
      enliven(md, m, blocks);
      el.append(rise(m, 'answer', md));
    }
    if (build.files.length) {
      el.append(h('div.files', build.files.map((f) => rise(m, f.path, h('button.file-card', { type: 'button', disabled: f.gone || (f.open && m.live), onclick: () => openFile(f.path, m.versions?.[f.path]) },
        f.open && m.live ? spin() : icon(f.gone ? 'trash' : 'file'), h('b', f.path), h('small', f.gone ? 'Removed' : f.changes !== undefined ? (f.open && m.live ? 'Changing' : `Changed in ${some(f.changes, 'place')}`) : f.open ? (m.live ? `Writing, ${some(f.lines, 'line')}` : 'Not finished') : [S.chat.mode === 'build' ? some(f.lines, 'line') : kindOf(f.path) || 'File', m.versions?.[f.path] > 1 && `version ${m.versions[f.path]}`].filter(Boolean).join(', ')))))));
    }
  }
  const late = m.live && said && m.steps.find((s) => ['rest', 'check'].includes(s.id) && !s.done);
  if (late) el.append(rise(m, 'late', h('div.step', { role: 'status' }, spin(), nowLine(m, [late.label], next))));
  else if (said && m.now) { clearTimeout(m.now.timer); delete m.now; }
  if (m.check && !m.live) { const row = checkRow(m); if (row) el.append(rise(m, 'check', row)); }
  if (m.content && !m.compare && S.chat.mode !== 'research') splitBuild(said).proposed.forEach((p, n) => el.append(rise(m, `proposal ${n}`, proposalCard(m, p, n))));
  if (m.pictures) for (const p of m.pictures) el.append(rise(m, p.url, oldPicture(p)));
  if (m.sources?.length && !m.live) el.append(h('div.sources', { 'aria-label': 'Sources' }, m.sources.slice(0, m.allSources ? 99 : 6).map((s, i) => rise(m, s.url, h('a', { href: s.url, target: '_blank', rel: 'noreferrer', title: [s.title, s.site, s.date].filter(Boolean).join('\n') }, h('span.cite', String(i + 1)), h('span', s.title)), i * 40)),
    m.sources.length > 6 && !m.allSources ? h('button.btn.small', { type: 'button', onclick: () => { m.allSources = true; again(); } }, `${m.sources.length - 6} more`) : null));
  if (m.passages?.length && !m.live) el.append(h('div.sources', { 'aria-label': 'From the project files' }, m.passages.slice(0, m.allPassages ? 99 : 4).map((x) => h('button', { type: 'button', title: 'Read this passage', onclick: () => showPassage(x) }, icon('file'), h('span', [x.file.split('/').pop(), x.place].filter(Boolean).join(', ')))),
    m.passages.length > 4 && !m.allPassages ? h('button.btn.small', { type: 'button', onclick: () => { m.allPassages = true; again(); } }, `${m.passages.length - 4} more`) : null));
  if (m.error) el.append(problemRow({ text: m.error, need: m.need, again: () => submit(true) }));
  if (m.offer && !m.live && !m.error && prefs().paid === undefined && S.chat.messages.at(-1) === m) el.append(paidRow({ names: m.offer, again: () => submit(true), no: again }));
  if (!m.live && !asks && (m.content || m.stopped || m.pictures)) {
    const last = S.chat.messages.at(-1) === m;
    const pick = m.kept && m.panel?.find((p) => p.id === m.kept);
    const by = [pick ? `Your pick: ${pick.name}` : m.model, m.ms && `${(m.ms / 1000).toFixed(m.ms < 1e4 ? 1 : 0)} s`, m.cost && about(m.cost), m.stopped && 'Stopped', ...(m.notes || [])].filter(Boolean).join(' · ');
    el.append(rise(m, 'foot', h('div.foot', m.content ? h('button.icon-btn', { type: 'button', title: 'Copy', 'aria-label': 'Copy answer', onclick: () => copy(toCopy(m.content)) }, icon('copy')) : null,
      last ? h('button.icon-btn', { type: 'button', title: 'Answer again with the chosen model', 'aria-label': 'Answer again', onclick: () => submit(true) }, icon('redo')) : null, turnsRow(m, last),
      m.cut && last ? h('button.btn.small', { type: 'button', title: 'The answer reached the longest this AI can write at once', onclick: () => submit(false, 'Go on exactly where you stopped.', { web: false }) }, 'Go on') : null,
      canCompare(m) ? h('button.btn.small.bare', { type: 'button', 'data-key': 'compare', 'aria-pressed': String(Boolean(m.compare)), title: 'See every answer side by side and keep the best one', onclick: () => { m.compare = !m.compare; again(); } }, icon('columns'), m.compare ? 'Close' : 'Compare') : null,
      pick ? combinedAgain(m) : null, h('span.by', { title: m.tokens ? `About ${short(m.tokens.in)} tokens sent and ${short(m.tokens.out)} received, all AIs together` : null }, by))));
    if (m.learned) el.append(rise(m, 'learned', h('button.learned', { type: 'button', title: 'See and change what Sapphire remembers', onclick: () => openSettings('memory') }, icon('memory'), h('span', m.learned.length === 1 ? `Remembered: ${m.learned[0].content}` : `Remembered ${m.learned.length} things`))));
  }
  return el;
}

addEventListener('click', (e) => {
  // A number in an answer shows the words it came from. With Ctrl, or before the answer is there, it opens the page itself.
  const cite = !e.ctrlKey && !e.metaKey && e.target.closest?.('.msg.ai a.cite[data-n]');
  if (cite) {
    const m = S.chat?.messages[[...threadEl.querySelectorAll(':scope > .msg')].indexOf(cite.closest('.msg'))];
    if (m?.id && !m.live && m.sources?.[cite.dataset.n - 1]?.read !== undefined) { e.preventDefault(); showSource(S.chat, m, Number(cite.dataset.n)); }
  }
  const b = e.target.closest?.('[data-copy-code]');
  if (b) copy(b.closest('.code').querySelector('pre').textContent);
  const go = e.target.closest?.('[data-go]')?.dataset.go;
  if (go) openPage(go);
});
/** Opens a page of Sapphire from a link in an answer. */
function openPage(to) {
  const [page, part] = to.split('/');
  if (page === 'settings') openSettings(part);
  else if (page === 'connect' && S.providers.some((p) => p.id === part)) { if (S.providers.find((p) => p.id === part).connected) openSettings('models'); else connect(part); } else if (Object.hasOwn(MODES, page)) goHome(page);
}
// Quick ask hands over its chat through the address.
function openFromAddress() {
  const id = Number(/^#chat=(\d+)/.exec(location.hash)?.[1]);
  if (!id || !S.user) return;
  history.replaceState(null, '', location.pathname);
  document.querySelectorAll('dialog').forEach((d) => d.close());
  openChat(id);
}
addEventListener('hashchange', openFromAddress);
// It may also have made one while this window was away.
addEventListener('focus', () => { if (S.info.quick?.on && shellEl?.isConnected) loadChats().catch(() => {}); });

/** Called by settings after something changed that the page shows. */
export function refresh() { if (!mainEl) return; if (S.view === 'chat') { drawComposer(); loadContext(); } else { keepDraft(); drawMain(); } }

addEventListener('keydown', (e) => {
  if (!S.user || !(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if (k === 'n' || k === 't') { e.preventDefault(); goHome(); } else if (k === 'w') { e.preventDefault(); if (S.view === 'chat' && S.chat.id != null) closeTab(S.chat.id); } else if (e.key === 'Tab' && S.tabs.length) { e.preventDefault(); const at = S.tabs.indexOf(S.chat?.id); openChat(S.tabs[(at + (e.shiftKey ? -1 : 1) + S.tabs.length) % S.tabs.length]); } else if (k === 'k') { e.preventDefault(); openCommand(); } else if (k === 'b') { e.preventDefault(); toggleSide(); } else if (k === 'd') { e.preventDefault(); if (composerEl?.isConnected && !dictating()) speak(); } else if (k === ',') { e.preventDefault(); openSettings(); }
});

/** Selecting something in an answer offers to ask about it. */
quoting((text) => { if (S.view !== 'chat' || dictating()) return; keepDraft(); S.quote = text; drawComposer(); composerEl.querySelector('textarea').focus(); });

boot().catch((e) => { app.replaceChildren(h('div.blank', h('p', e.message), h('button.btn', { type: 'button', onclick: () => location.reload() }, 'Try again'))); });
