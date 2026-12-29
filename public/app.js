import { h, icon, call, toast, pop, closePop, menu, ask, copy, spin, still, glide, dropDialog, phase } from './ui.js';
import { markdown, highlight } from './md.js';
import { welcome } from './welcome.js';
import { openSettings, saving } from './settings.js';
import { connect } from './connect.js';
import { updateSpot } from './update.js';
import { dictate, voiceBar, dictating, cancelVoice } from './voice.js';

const app = document.getElementById('app');
export const S = {
  user: null, info: {}, models: [], providers: [], imageModels: [], chats: [], query: '',
  view: 'home', mode: 'chat', chat: null, draft: '', pics: [], live: new Map(),
  model: 'fusion', effort: 'auto', web: true, images: [], imageModel: 'free', shape: 'square', making: 0, voice: null,
  tab: 'preview', file: null, previewUrl: null, previewError: null, showTalk: true,
  projects: [], project: null, tabs: [], known: new Map(), drafts: new Map(), temp: false, temps: new Map(),
};
export const prefs = () => S.user?.prefs || {};

export function applyLook(p = prefs()) {
  const theme = p.theme || 'dark';
  const d = document.documentElement.dataset;
  const next = theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : theme;
  // Switching between dark and light fades the whole window over.
  if (d.theme !== next && document.documentElement.classList.contains('morph') && !still()) {
    document.documentElement.classList.add('fading');
    const t = document.startViewTransition(() => { d.theme = next; });
    t.ready.catch(() => {});
    t.finished.finally(() => document.documentElement.classList.remove('fading'));
  } else d.theme = next;
  d.accent = p.accent || 'amethyst';
  if (p.color) document.documentElement.style.setProperty('--pick', p.color);
  d.size = p.size || 'normal';
  d.width = p.width || 'normal';
  d.glow = p.glow === false ? 'off' : 'on';
}
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (S.user) applyLook(); });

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
  S.imageModels = r.images;
  S.voice = r.voice;
  if (!S.imageModels.some((x) => x.id === S.imageModel && x.ready)) S.imageModel = 'free';
  if (!['fusion', 'auto'].includes(S.model) && !S.models.some((x) => x.id === S.model && x.ready)) S.model = 'fusion';
}
const loadChats = async () => { gotChats(await call('GET', `chats${S.query ? `?q=${encodeURIComponent(S.query)}` : ''}`)); drawChats(); drawTop(); };
function gotChats(list) {
  S.chats = list;
  if (!S.query) S.known = new Map();
  for (const c of list) S.known.set(c.id, c);
  // Temporary chats are in no list, only in their tab.
  for (const c of S.temps.values()) S.known.set(c.id, c);
}
const loadProjects = async () => { S.projects = await call('GET', 'projects'); };
const projectNow = () => S.projects.find((p) => p.id === (S.view === 'chat' ? S.chat.project_id : S.view === 'project' ? S.project : null));

async function boot() {
  const st = await call('GET', 'state');
  S.info = st;
  if (st.user) await enter(st.user); else app.replaceChildren(welcome(enter));
  // From here on, a new color fades in instead of jumping.
  setTimeout(() => document.documentElement.classList.add('morph'), 100);
}

export async function enter(user) {
  S.user = user;
  const p = prefs();
  Object.assign(S, { model: p.model || 'fusion', effort: p.effort || 'auto', web: p.web !== false, imageModel: p.imageModel || 'free', shape: p.shape || 'square', mode: p.startMode || 'chat', view: p.startMode === 'images' ? 'images' : 'home', chat: null, project: null, draft: '', pics: [], query: '' });
  applyLook();
  await Promise.all([loadModels(), call('GET', 'chats').then(gotChats), loadProjects(), call('GET', 'images').then((x) => { S.images = x; })]);
  // The tabs that were open last time come back.
  S.tabs = (p.tabs || []).filter((id) => S.known.has(id));
  drawShell();
}

/** Runs the welcome setup again. Chats and keys stay. */
export function runSetup() {
  document.querySelectorAll('dialog').forEach((d) => d.close());
  app.replaceChildren(welcome(enter, S.user));
}

/* ---------- shell ---------- */

let chatsEl; let mainEl; let shellEl;
const MODES = { chat: ['chat', 'Chat'], research: ['research', 'Deep research'], build: ['build', 'Build'], images: ['image', 'Images'] };

export function drawShell() {
  chatsEl = h('div.chats');
  mainEl = h('main.stage');
  const search = h('input', { type: 'search', placeholder: 'Search chats', 'aria-label': 'Search chats', id: 'find', value: S.query });
  let t;
  search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { S.query = search.value.trim(); loadChats().catch((e) => toast(e.message)); }, 180); });
  const me = h('button', { type: 'button', title: 'Settings', onclick: () => openSettings() }, h('span.avatar', [...S.user.name][0].toUpperCase()), h('b', S.user.name), icon('gear'));
  shellEl = h('div.shell',
    h('aside.side', { 'aria-label': 'Sidebar' },
      h('div.side-top', h('div.brand', h('img', { src: '/icon-192.png', alt: '' }), 'Sapphire'), h('button.icon-btn', { type: 'button', 'aria-label': 'Hide sidebar', title: 'Hide sidebar', onclick: toggleSide }, icon('side'))),
      h('nav', { 'aria-label': 'Main' },
        h('button.nav.new', { type: 'button', title: S.info.platform === 'darwin' ? '⌘N' : 'Ctrl+N', onclick: () => goHome() }, h('span.plus', icon('plus')), 'New chat'),
        h('button.nav', { type: 'button', id: 'nav-images', onclick: () => goHome('images') }, icon('image'), 'Images')),
      h('div.side-search', icon('search'), search), chatsEl, h('div.me', updateSpot(), me)),
    mainEl);
  if (prefs().collapsed || innerWidth < 861) shellEl.classList.add('closed');
  app.replaceChildren(shellEl);
  drawChats();
  drawMain();
}
function toggleSide() {
  shellEl.classList.toggle('closed');
  drawTop();
  if (innerWidth > 860) savePrefs({ collapsed: shellEl.classList.contains('closed') });
}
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
      S.live.get(c.id)?.stop.abort();
      S.live.delete(c.id);
      const here = S.chat?.id === c.id;
      await slideOut(row);
      await change(async () => { await call('DELETE', `chats/${c.id}`); dropTab(c.id); });
      if (here) goHome();
    } },
  ]);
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
function drawChats() {
  if (!chatsEl) return;
  const kids = [];
  if (!S.query) {
    kids.push(h('div.list-top', h('h3', 'Projects'), h('button.icon-btn', { type: 'button', title: 'New project', 'aria-label': 'New project', onclick: async () => { const id = await makeProject(); if (id) openProject(id); } }, icon('plus'))));
    for (const p of S.projects) {
      const on = projectNow()?.id === p.id;
      kids.push(h(`div.chat-row${on ? '.on' : ''}`, h('button.open', { type: 'button', title: p.name, 'aria-current': on ? 'page' : null, onclick: () => { closeOnSmall(); openProject(p.id); } }, icon('folder'), h('span', p.name)),
        h('button.icon-btn.more', { type: 'button', 'aria-label': `Options for ${p.name}`, 'aria-haspopup': 'menu', onclick: (e) => projectMenu(p, e.currentTarget) }, icon('dots'))));
    }
  }
  // Chats in a project live on its page. Searching finds them all.
  const list = S.query ? S.chats : S.chats.filter((c) => !c.project_id);
  let g;
  for (const c of list) {
    const now = groupOf(c);
    if (now !== g) kids.push(h('h3', g = now));
    kids.push(chatRow(c));
  }
  if (!list.length) kids.push(h('p.empty-list', S.query ? `Nothing found for "${S.query}".` : 'Your chats show up here.'));
  if (!S.query) rowsSeen = new Set(S.chats.map((c) => c.id));
  chatsEl.replaceChildren(...kids);
  document.getElementById('nav-images')?.classList.toggle('on', S.view === 'images');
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
      if (!(await ask({ title: `Delete ${p.name}?`, text: 'Its chats stay, but its instructions are gone for good.', ok: 'Delete', danger: true }))) return;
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
  Object.assign(S, { view: 'project', project: id, chat: null, mode: S.mode === 'images' ? 'chat' : S.mode });
  arrive();
  drawChats();
  drawMain();
}
function projectView() {
  const p = projectNow();
  const list = [...S.known.values()].filter((c) => c.project_id === p.id).sort((a, b) => b.updated - a.updated);
  const save = async (patch) => { await call('PATCH', `projects/${p.id}`, patch); Object.assign(p, patch); };
  const sw = h('button.switch', { type: 'button', role: 'switch', 'aria-label': 'Remember other chats', 'aria-checked': String(p.remember), onclick: () => { const v = !p.remember; sw.setAttribute('aria-checked', String(v)); save({ remember: v }).catch((e) => { sw.setAttribute('aria-checked', String(!v)); toast(e.message); }); } });
  return h('div.project', h('div.project-in',
    h('header', icon('folder'), h('h1', p.name), h('button.icon-btn', { type: 'button', 'aria-label': 'Project options', 'aria-haspopup': 'menu', onclick: (e) => projectMenu(p, e.currentTarget) }, icon('dots'))),
    modeBar(), composerEl,
    h('div.project-cols',
      h('section', h('h2', 'Chats'), list.length ? h('div.rows.plain', list.map(chatRow)) : h('p.hint', 'Start one above, or move a chat here from the sidebar.')),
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
  const extra = S.view !== 'chat' ? { home: 'New chat', images: 'Images', project: projectNow()?.name }[S.view] : S.chat.id == null ? S.chat.title : null;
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
  // Only the strip itself may scroll: scrollIntoView would also push the whole page sideways in a small window.
  requestAnimationFrame(() => { const on = strip.querySelector('.tab.on'); if (on) strip.scrollLeft = on.offsetLeft + on.offsetWidth - strip.offsetLeft - strip.clientWidth + 44; });
  return strip;
}

/* Every page keeps its own unsent text, so switching tabs loses nothing. */
const place = () => (S.view === 'chat' ? `chat ${S.chat.id}` : S.view === 'project' ? `project ${S.project}` : S.view);
const leave = () => { cancelVoice(); S.drafts.set(place(), { draft: S.draft, pics: S.pics }); };
const arrive = () => { Object.assign(S, S.drafts.get(place()) || { draft: '', pics: [] }); };

export function goHome(mode) {
  leave();
  if (S.view !== 'home') S.temp = false;
  if (mode) S.mode = mode; else if (S.mode === 'images') S.mode = 'chat';
  Object.assign(S, { view: S.mode === 'images' ? 'images' : 'home', chat: null, project: null });
  arrive();
  closeOnSmall();
  drawChats();
  drawMain();
}

export async function openChat(id) {
  try {
    const c = await call('GET', `chats/${id}`);
    leave();
    Object.assign(S, { chat: c, view: 'chat', mode: c.mode, project: null, tab: 'preview', file: null, previewUrl: null, previewError: null, showTalk: true });
    arrive();
    addTab(id);
    const live = S.live.get(id);
    if (live) c.messages.push(live.msg);
    drawChats();
    drawMain();
    if (c.files.length) refreshPreview();
  } catch (e) { toast(e.message); }
}

/* ---------- main area ---------- */

let topEl; let bodyEl; let threadEl; let scrollEl; let composerEl; let spaceEl; let shown;

function drawMain() {
  const was = composerEl?.isConnected && composerEl.getBoundingClientRect();
  topEl = h('div.top');
  // Only a real change of page moves in, not a redraw of the same one.
  const page = S.view === 'home' ? S.mode : place();
  const moved = page !== shown;
  bodyEl = h(`div.body${moved ? '.arrive' : ''}`);
  shown = page;
  mainEl.replaceChildren(topEl, bodyEl);
  drawTop();
  threadEl = scrollEl = spaceEl = null;
  if (S.view === 'images') { drawStudio(); if (moved) travel(was); return; }
  composerEl = h('div.composer');
  if (S.view === 'home') bodyEl.replaceChildren(h('div.talk', homeView()));
  else if (S.view === 'project') bodyEl.replaceChildren(h('div.talk', projectView()));
  else {
    threadEl = h('div.thread', { 'aria-live': 'off' });
    scrollEl = h('div.scroll', threadEl);
    bodyEl.replaceChildren(h('div.talk', scrollEl, h('div.dock', composerEl)));
    drawThread();
    scrollEl.scrollTop = scrollEl.scrollHeight;
    if (S.chat.mode === 'build') { bodyEl.classList.add('split', 'show-talk'); spaceEl = h('section.space', { 'aria-label': 'Project' }); bodyEl.append(spaceEl); drawSpace(); }
  }
  drawComposer();
  if (moved) travel(was);
}
/** Moves the message box from where it was on the last page to its new place. */
function travel(was) {
  if (still()) return;
  const now = composerEl.getBoundingClientRect();
  const from = was ? { transform: `translate(${Math.abs(was.width - now.width) < 2 ? was.left - now.left : 0}px, ${was.top - now.top}px)` } : { transform: 'translateY(10px)', opacity: 0 };
  composerEl.animate([from, { transform: 'none' }], { duration: was ? 420 : 380, easing: 'cubic-bezier(.22, 1, .36, 1)' });
}

function drawTop() {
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
    if (S.chat.mode === 'build') kids.push(h('button.btn.small.only-small', { type: 'button', onclick: () => { S.showTalk = !S.showTalk; bodyEl.classList.toggle('show-talk', S.showTalk); drawTop(); } }, S.showTalk ? 'Show app' : 'Show chat'));
  }
  topEl.replaceChildren(...kids);
}
const modeBar = () => glide(h('div.modes', { role: 'group', 'aria-label': 'Mode' }, ['chat', 'research', 'build'].map((id) =>
  h('button', { type: 'button', 'aria-pressed': String(S.mode === id), onclick: () => { if (S.view === 'home') { goHome(id); return; } S.mode = id; drawMain(); } }, icon(MODES[id][0]), MODES[id][1]))), 'modes');
const keepDraft = () => { const t = composerEl?.querySelector('textarea'); if (t) S.draft = t.value; };

const HOME = {
  chat: { text: 'Researched first. Checked by several AIs. One best answer.', ideas: ['Is it worth fixing a 6 year old laptop?', 'Make a picture of a fox in the snow', 'What can Sapphire do?'] },
  research: { text: 'A report from many sources, with links to each one.', ideas: ['Compare heat pumps and gas boilers', 'What is known about creatine?', 'How do solid-state batteries work?'] },
  build: { text: 'Describe an app or script and watch it run next to the chat.', ideas: ['A habit tracker with streaks', 'A snake game with levels', 'A script that sorts my downloads'] },
};

function homeView() {
  const hour = new Date().getHours();
  const hi = hour < 6 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const m = HOME[S.mode];
  return h('div.home',
    h('div.hello', h('img', { src: '/icon-192.png', alt: '' }), h('h1', S.temp ? 'Temporary chat' : `${hi}, ${S.user.name.split(' ')[0]}`), h('p', S.temp ? 'Uses no memory and learns nothing. It is gone when you close its tab or Sapphire.' : m.text)),
    modeBar(), composerEl,
    h('div.ideas', m.ideas.map((t) => h('button', { type: 'button', onclick: () => { S.draft = t; drawComposer(); composerEl.querySelector('textarea').focus(); } }, t))),
    // Only for people who never chose: everyone new gets this question in the welcome setup.
    prefs().open === undefined ? h('p.nudge', 'New: free AIs that need no account.', h('button.link', { type: 'button', onclick: () => connect('kilo') }, 'Turn on')) : addMore());
}

/** Offers the big names until one is connected or the user has seen enough of it. */
function addMore() {
  if (S.temp || prefs().tip === false || S.providers.some((p) => ['chatgpt', 'google', 'openrouter', 'openai'].includes(p.id) && p.connected)) return null;
  const add = (id, label) => h('button.link', { type: 'button', onclick: () => connect(id) }, label);
  return h('p.nudge', 'Add your own:', add('chatgpt', 'ChatGPT'), add('google', 'Gemini'), add('openrouter', 'OpenRouter'),
    h('button.icon-btn', { type: 'button', 'aria-label': 'Hide this tip', title: 'Hide', onclick: () => { savePrefs({ tip: false }); drawMain(); } }, icon('x')));
}

/* ---------- composer ---------- */

const EFFORTS = { auto: 'Auto', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
const EFFORT_NOTE = { auto: 'Let the model decide', minimal: 'Fastest', low: 'Quick answers', medium: 'Balanced', high: 'Thinks longer', xhigh: 'For hard problems', max: 'Slowest, most thorough' };
const modelNow = () => S.models.find((x) => x.id === S.model);
const effortsNow = () => (['fusion', 'auto'].includes(S.model) ? ['low', 'medium', 'high'] : modelNow()?.efforts || []);
const usesChatGPT = () => S.model.startsWith('chatgpt:') || (S.model === 'fusion' && prefs().plans !== false && !prefs().panel?.length && S.models.some((x) => x.provider === 'chatgpt'));
const busyChat = () => S.view === 'chat' && S.live.get(S.chat.id);

function drawComposer() {
  if (!composerEl) return;
  const old = composerEl.querySelector('textarea');
  const hadFocus = old && document.activeElement === old;
  if (S.effort !== 'auto' && !effortsNow().includes(S.effort)) S.effort = 'auto';
  const live = busyChat();
  const ta = h('textarea', { rows: 1, 'aria-label': 'Message', placeholder: S.view === 'chat' ? (S.chat.mode === 'build' ? 'Ask for a change' : 'Reply') : { chat: 'Ask anything', research: 'What should Sapphire research?', build: 'What do you want to build?' }[S.mode], value: S.draft });
  const fit = () => { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight}px`; };
  const swapped = Boolean(live) !== S.wasLive;
  S.wasLive = Boolean(live);
  const send = h(`button.send${swapped ? '.swap' : ''}`, { type: 'button', 'aria-label': live ? 'Stop' : 'Send', title: live ? 'Stop' : 'Send', onclick: () => (live ? live.stop.abort() : submit()) }, icon(live ? 'stop' : 'up'));
  const sync = () => { send.disabled = !live && !ta.value.trim() && !S.pics.length; };
  ta.addEventListener('input', () => { S.draft = ta.value; fit(); sync(); });
  ta.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    const plain = prefs().enterSends !== false;
    if (plain ? !e.shiftKey : e.ctrlKey || e.metaKey) { e.preventDefault(); if (!live) submit(); }
  });
  ta.addEventListener('paste', (e) => { const f = [...e.clipboardData.files].filter((x) => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); addPics(f); } });
  const pick = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', multiple: true, hidden: true, onchange: () => addPics([...pick.files]) });
  const fused = S.model === 'fusion';
  const mode = S.view === 'chat' ? S.chat.mode : S.mode;
  composerEl.classList.toggle('listening', dictating());
  composerEl.replaceChildren(...[
    S.pics.length && h('div.thumbs', S.pics.map((p, i) => h('div.thumb', h('img', { src: p, alt: 'Attached picture' }), h('button', { type: 'button', 'aria-label': 'Remove picture', onclick: () => { S.pics.splice(i, 1); drawComposer(); } }, icon('x'))))),
    ta,
    voiceBar() || h('div.tools', pick,
      h('button.icon-btn', { type: 'button', 'aria-label': 'Add a picture', title: 'Add a picture', onclick: () => pick.click() }, icon('clip')),
      mode === 'research' ? null : h('button.pill', { type: 'button', 'aria-pressed': String(S.web), title: 'Look things up online before answering', onclick: () => { S.web = !S.web; savePrefs({ web: S.web }); drawComposer(); } }, icon('pickaxe'), h('span', 'Research')),
      h('span.grow'),
      h('button.pill', { type: 'button', 'aria-haspopup': 'dialog', title: 'Choose a model and effort', onclick: (e) => pickModel(e.currentTarget) }, fused ? h('img', { src: '/icon-192.png', alt: '' }) : S.model === 'auto' ? icon('bolt') : null, h('span', fused ? 'Fusion' : S.model === 'auto' ? 'Best free' : modelNow()?.name || 'Choose a model'), S.effort === 'auto' ? null : h('em', EFFORTS[S.effort]), icon('down')),
      micButton(), send),
    usesChatGPT() && h('p.plan-line', 'Using ChatGPT plan', h('a', { href: 'https://chatgpt.com/settings/usage', target: '_blank', rel: 'noreferrer' }, 'Manage usage'))].filter(Boolean));
  composerEl.ondragover = (e) => { e.preventDefault(); composerEl.classList.add('drop'); };
  composerEl.ondragleave = () => composerEl.classList.remove('drop');
  composerEl.ondrop = (e) => { e.preventDefault(); composerEl.classList.remove('drop'); addPics([...e.dataTransfer.files]); };
  fit();
  sync();
  if (hadFocus || (S.view !== 'images' && !live && !document.querySelector('dialog[open]') && !openPicker())) { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); }
}

const micButton = () => h('button.icon-btn', { type: 'button', 'aria-label': 'Dictate', title: S.info.platform === 'darwin' ? 'Dictate (⌘D)' : 'Dictate (Ctrl+D)', onclick: speak }, icon('mic'));
/** Listens, and adds what was said to the message box it started in, also when another page is open by then. */
function speak() {
  const from = place();
  const join = (old, text) => (old.trim() ? `${old.trimEnd()} ${text}` : text);
  dictate({
    insert: (text) => {
      if (place() === from) { S.draft = join(S.draft, text); return; }
      const d = S.drafts.get(from) || { draft: '', pics: [] };
      S.drafts.set(from, { ...d, draft: join(d.draft, text) });
      toast('Your dictation is in the message box where you started.', 5000);
    },
    redraw: () => { if (S.view === 'images') drawStudio(); else drawComposer(); },
  });
}

async function addPics(files) {
  for (const f of files.filter((x) => x.type.startsWith('image/')).slice(0, 4 - S.pics.length)) {
    try {
      const bmp = await createImageBitmap(f);
      const k = Math.min(1, 1568 / Math.max(bmp.width, bmp.height));
      const c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, 0, 0, c.width, c.height);
      S.pics.push(c.toDataURL('image/jpeg', 0.88));
    } catch { toast(`Couldn't open ${f.name}.`); }
  }
  drawComposer();
}

const openPicker = () => document.querySelector('.picker:not(.bye)');
/** Effort as a row of steps under the model list. */
function effortBar() {
  const box = h('div.effort');
  const draw = () => {
    const steps = ['auto', ...effortsNow()];
    const at = steps.indexOf(S.effort);
    box.replaceChildren(h('div', h('b', 'Effort'), h('span', steps.length > 1 ? `${EFFORTS[S.effort]}. ${EFFORT_NOTE[S.effort]}` : 'This model has no effort setting')),
      steps.length > 1 ? h('div.steps', { role: 'radiogroup', 'aria-label': 'Effort' }, steps.map((x, i) => h(`button${i <= at ? '.fill' : ''}`, { type: 'button', role: 'radio', 'aria-checked': String(S.effort === x), 'aria-label': EFFORTS[x], title: EFFORTS[x], onclick: () => { S.effort = x; savePrefs({ effort: x }); drawPill(); draw(); box.querySelector('[aria-checked=true]').focus(); } }))) : '');
  };
  draw();
  return box;
}
/** Shows a new effort in the message box without closing the list that is open above it. */
function drawPill() {
  const pill = composerEl.querySelector('[title="Choose a model and effort"]');
  pill.querySelector('em')?.remove();
  if (S.effort !== 'auto') pill.lastElementChild.before(h('em', EFFORTS[S.effort]));
}
const setModel = (id) => { S.model = id; savePrefs({ model: id }); closePop(); drawComposer(); };
/** Uses a model right away, or asks to connect its account first and then uses it. */
function choose(x) {
  if (x.ready) { setModel(x.id); return; }
  closePop();
  connect(x.provider, { why: x.name, then: () => {
    if (S.models.some((y) => y.id === x.id && y.ready)) { setModel(x.id); return; }
    drawComposer();
    toast(`${x.name} isn't available with this account. Pick another model.`, 5000);
  } });
}
function pickModel(anchor) {
  const list = h('div.list');
  const find = h('input', { placeholder: 'Search models', 'aria-label': 'Search models' });
  const draw = () => {
    const q = find.value.trim().toLowerCase();
    const kids = [];
    if (!q) {
      kids.push(h('button.item', { type: 'button', 'aria-checked': String(S.model === 'fusion'), onclick: () => setModel('fusion') }, h('img', { src: '/icon-192.png', alt: '' }), h('span.tx', h('b', 'Fusion'), h('small', 'Asks several AIs, gives one best answer'))),
        h('button.item', { type: 'button', 'aria-checked': String(S.model === 'auto'), onclick: () => setModel('auto') }, h('span.g', icon('bolt')), h('span.tx', h('b', 'Best free'), h('small', 'One free model, switches when it hits a limit'))));
    }
    for (const p of S.providers.filter((x) => x.kind === 'chat')) {
      let ms = S.models.filter((x) => x.provider === p.id && (q ? `${x.name} ${x.model} ${p.name}`.toLowerCase().includes(q) : x.ready));
      if (!ms.length) continue;
      ms.sort((a, b) => b.free - a.free || b.rank - a.rank);
      const more = ms.length - (q ? 40 : 16);
      ms = ms.slice(0, q ? 40 : 16);
      kids.push(h('h4', p.name));
      for (const x of ms) {
        const resting = x.waitUntil && x.waitUntil > Date.now();
        kids.push(h(`button.item${x.ready ? '' : '.off'}`, { type: 'button', title: x.model, 'aria-checked': String(S.model === x.id), onclick: () => choose(x) },
          h('span.tx', h('span', x.name)), x.vision && icon('eye', 'eye'), resting ? h('span.tag.wait', `Limit, ${waitText(x.waitUntil)}`) : x.free ? null : h(`span.tag${x.plan ? '.plan' : ''}`, x.plan ? 'Plan' : 'Paid'), x.ready ? null : h('span.tag', 'Connect')));
      }
      if (more > 0) kids.push(h('p.empty-list', `${more} more. Search to find them.`));
    }
    const rest = q ? [] : S.providers.filter((x) => x.kind === 'chat' && !x.connected);
    if (rest.length) kids.push(h('h4', 'Connect for more'), ...rest.map((p) => h('button.item.off', { type: 'button', onclick: () => { closePop(); connect(p.id, { then: drawComposer }); } }, h('span.tx', h('span', p.name)), h('span.tag', { plan: 'Your plan', paid: 'Pay per use', open: 'No account', local: 'This computer' }[p.plan] || 'Free key'))));
    list.replaceChildren(...(kids.length ? kids : [h('p.empty-list', 'No model matches that.')]));
  };
  find.addEventListener('input', draw);
  draw();
  pop(anchor, h('div.picker', { role: 'dialog', 'aria-label': 'Choose a model' }, h('div.find', icon('search'), find), list, effortBar()), { align: 'right' });
}
const waitText = (t) => { const m = Math.ceil((t - Date.now()) / 6e4); return m < 60 ? `${m} min` : `${Math.ceil(m / 60)} h`; };

/* ---------- asking ---------- */

function submit(redo = false, textOverride) {
  const text = (textOverride ?? S.draft).trim();
  if (!redo && !text && !S.pics.length) return;
  if (S.view === 'chat' && S.live.has(S.chat.id)) return;
  // Nothing on yet: ask now, then send what was typed.
  if (!S.models.some((x) => x.ready)) { connect('kilo', { then: () => { drawComposer(); submit(redo, textOverride); } }); return; }
  const mode = S.view === 'chat' ? S.chat.mode : S.mode;
  const projectId = S.view === 'project' ? S.project : null;
  const temporary = S.view === 'home' && S.temp;
  S.drafts.delete(place());
  const body = { chatId: S.chat?.id, projectId: projectId || undefined, temporary: temporary || undefined, mode, model: S.model, effort: S.effort === 'auto' ? undefined : S.effort, web: S.web, redo, ...(redo ? {} : { text, images: S.pics }) };
  if (S.view !== 'chat') Object.assign(S, { view: 'chat', project: null, chat: { id: null, title: text.slice(0, 52) || 'Picture', mode, project_id: projectId, temporary, messages: [], files: [] }, tab: 'preview', file: null, previewUrl: null, previewError: null, showTalk: true });
  const chat = S.chat;
  if (redo) while (chat.messages.at(-1)?.role === 'assistant') chat.messages.pop();
  else chat.messages.push({ role: 'user', content: text || 'Look at this picture.', images: S.pics, fresh: true });
  const msg = { role: 'assistant', content: '', live: true, steps: [], fresh: true };
  chat.messages.push(msg);
  if (textOverride === undefined && !redo) S.draft = '';
  S.pics = [];
  const live = { msg, chat, stop: new AbortController() };
  S.live.set(chat.id, live);
  drawMain();
  run(live, body);
}

async function run(live, body) {
  const { msg, chat } = live;
  const redraw = throttle(() => { if (S.chat === chat || S.chat?.id === chat.id) updateLive(msg); }, 70);
  const on = {
    chat: (d) => {
      S.live.delete(chat.id);
      Object.assign(chat, { id: d.id, title: d.title });
      S.live.set(d.id, live);
      if (d.temporary) { S.temps.set(d.id, { id: d.id, title: d.title, mode: d.mode, project_id: null, updated: Date.now(), temporary: 1 }); S.known.set(d.id, S.temps.get(d.id)); }
      addTab(d.id);
      if (S.chat === chat) { shown = `chat ${d.id}`; drawTop(); }
      loadChats().catch(() => {});
    },
    stage: (d) => { const at = msg.steps.findIndex((s) => s.id === d.id); if (at >= 0) msg.steps[at] = d; else msg.steps.push(d); },
    sources: (d) => { msg.sources = d; }, panel: (d) => { msg.panel = d; }, model: (d) => { msg.model = d.name; },
    panelist: (d) => { msg.panel = msg.panel.map((x) => (x.id === d.id ? { ...x, ...d } : x)); },
    text: (d) => { msg.content += d; }, think: (d) => { msg.think = (msg.think || '') + d; },
    done: (d) => { Object.assign(msg, d, { live: false }); if (d.pictures && !chat.temporary) S.images.unshift(...d.pictures.map((x) => ({ ...x }))); },
  };
  try {
    const res = await fetch('/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: live.stop.signal });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Something went wrong.');
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      const parts = buf.split('\n\n');
      buf = parts.pop();
      for (const p of parts) { const e = JSON.parse(p.slice(6)); on[e.type]?.(e.data); }
      redraw();
    }
    if (msg.live) msg.error = 'The connection broke before the answer was finished.';
  } catch (e) {
    if (live.stop.signal.aborted) msg.stopped = true; else msg.error = e.message;
  }
  msg.live = false;
  S.live.delete(chat.id);
  if (chat.id == null) { if (S.chat === chat && msg.error) { toast(msg.error, 5000); S.drafts.set('home', { draft: body.text || '', pics: body.images || [] }); goHome(chat.mode); if (chat.temporary) { S.temp = true; drawMain(); } } else drawMain(); return; }
  // What was learned from this message comes a moment later, from the background.
  if (msg.id && !chat.temporary && prefs().memory !== false) call('GET', `memory/new/${msg.id}`).then((list) => { if (!list.length) return; msg.learned = list; if (S.view === 'chat' && S.chat?.id === chat.id) updateLive(msg); }).catch(() => {});
  if (S.view === 'chat' && S.chat?.id === chat.id) {
    updateLive(msg, true);
    if (chat.mode === 'build') {
      // Let the server finish saving a stopped answer before reading the files.
      if (msg.stopped) await new Promise((r) => { setTimeout(r, 250); });
      const files = (await call('GET', `chats/${chat.id}`).catch(() => null))?.files;
      if (files && S.chat?.id === chat.id) { S.chat.files = files; S.previewError = null; await refreshPreview(); }
    }
    keepDraft();
    drawComposer();
  } else if (!msg.stopped) toast(`"${chat.title}" is ready.`);
  loadModels().then(() => { if (S.view === 'home') drawComposer(); }).catch(() => {});
  loadChats().catch(() => {});
}

function throttle(fn, ms) {
  let t = null;
  return () => { t ??= setTimeout(() => { t = null; fn(); }, ms); };
}

/* ---------- messages ---------- */

function drawThread() {
  threadEl.replaceChildren(...S.chat.messages.map((m) => (m.role === 'user' ? userMsg(m) : aiMsg(m))));
}
/** Fades in a part of a new message once, and carries on where it was when the message is redrawn. */
function rise(m, key, el, delay = 0) {
  if (!m.fresh) return el;
  const age = performance.now() - ((m.born ??= {})[key] ??= performance.now() + delay);
  if (age < 420) { el.classList.add('in'); el.style.animationDelay = `${-Math.round(age)}ms`; }
  return el;
}
const userMsg = (m) => rise(m, 'all', h('div.msg.user', m.images?.length ? h('div.pics', m.images.map((s) => h('img', { src: s, alt: 'Attached picture' }))) : null, h('div.bubble', m.content),
  h('div.foot', h('button.icon-btn', { type: 'button', title: 'Copy', 'aria-label': 'Copy your message', onclick: () => copy(m.content) }, icon('copy')))));

function updateLive(msg, final) {
  const at = S.chat.messages.indexOf(msg);
  const old = threadEl?.children[at];
  if (!old) return;
  const near = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight < 90;
  const drafts = new Map([...old.querySelectorAll('.draft')].map((d) => [d.dataset.id, d.scrollTop]));
  const thinkAt = old.querySelector('details.think > div')?.scrollTop;
  const focus = old.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  const el = aiMsg(msg);
  old.replaceWith(el);
  for (const d of el.querySelectorAll('.draft')) d.scrollTop = drafts.get(d.dataset.id) || 0;
  if (thinkAt) { const t = el.querySelector('details.think > div'); if (t) t.scrollTop = thinkAt; }
  if (focus) el.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus();
  if (near && !final) scrollEl.scrollTop = scrollEl.scrollHeight;
}

/** Splits a build answer into prose and file blocks, also while it is still arriving. */
function splitBuild(text) {
  const files = [];
  const prose = text.replace(/<file\s+path="([^"]+)"\s*>\r?\n?([\s\S]*?)(<\/file>|$)/g, (_, path, body, end) => { files.push({ path, lines: body.trimEnd().split('\n').length, open: !end }); return '\n'; })
    .replace(/<delete\s+path="([^"]+)"\s*\/?>/g, (_, path) => { files.push({ path, gone: true }); return '\n'; }).replace(/<(f(i(l(e(\s[^>]*)?)?)?)?|d(e(l(e(t(e(\s[^>]*)?)?)?)?)?)?)?$/, '');
  return { prose: prose.trim(), files };
}

/** An answer without the note an AI writes to have a picture made, also while that note is still arriving. */
const plain = (t) => t.replace(/<picture>[\s\S]*?(<\/picture>|$)/gi, '').replace(/<(p(i(c(t(u(r(e)?)?)?)?)?)?)?$/i, '').trim();
/** A picture made in the chat, with what you can do with it. */
function chatPicture(p) {
  const img = h('img', { src: p.url, alt: p.prompt, onerror: () => fig.replaceChildren(h('p.hint', 'This picture was deleted.')) });
  const fig = h('figure.made', h('button.see', { type: 'button', 'aria-label': 'View large', onclick: () => viewShot(p) }, img),
    h('figcaption', h('a.btn.small', { href: p.url, download: `sapphire-${p.id}.${p.ext}` }, icon('save'), 'Save'),
      h('button.btn.small', { type: 'button', title: 'Choose another picture AI or shape with the same description', onclick: () => { goHome('images'); S.draft = p.prompt; drawMain(); } }, icon('image'), 'Open in Images')));
  return fig;
}

function aiMsg(m) {
  const el = h('div.msg.ai');
  const said = S.chat.mode === 'chat' && m.content ? plain(m.content) : m.content;
  const again = () => updateLive(m, true);
  const work = [];
  const steps = m.live || m.steps?.length ? (m.steps || []) : [];
  const research = steps.find((s) => s.id === 'research') || (m.queries && { id: 'research', done: true, label: m.sources ? `Read ${m.sources.length} sources` : 'Nothing useful found online', queries: m.queries });
  const step = (s) => rise(m, s.id, h('div.step', s.done || !m.live ? rise(m, `${s.id} done`, icon('check')) : spin(), h('span', s.done || !m.live ? null : { class: 'busy', style: phase(1800) }, s.label), s.id === 'research' && s.queries?.length ? s.queries.map((q, i) => rise(m, `q${q}`, h('span.query', q), i * 50)) : null));
  // While it works, the gem breathes above the steps.
  if (m.live && !said) work.push(h('img.gem-live', { src: '/icon-192.png', alt: 'Working', style: phase(2400) }));
  if (research) work.push(step(research));
  const wait = steps.find((s) => s.id === 'wait');
  if (wait && !wait.done && m.live) work.push(step(wait));
  const paint = steps.find((s) => s.id === 'picture');
  if (paint && !paint.done && m.live) work.push(step(paint));
  if (m.panel?.length) {
    const good = m.panel.filter((p) => p.text).length;
    // The strongest AI writes no draft: it combines the others with its own answer.
    const writer = m.panel.find((p) => p.writer);
    const all = m.panel.length;
    const label = m.panel.some((p) => p.state === 'working') && m.live ? `Asking ${all} AIs` : !writer ? `${good} of ${all} AIs answered` : writer.state === 'done' ? `Combined ${good + 1} AIs` : m.live ? `Combining ${good + 1} AIs` : `${good} ${good === 1 ? 'AI' : 'AIs'} answered`;
    work.push(step({ id: 'panel', label, done: !m.panel.some((p) => p.state === 'working') }));
    work.push(h('div.panelists', m.panel.map((p, i) => rise(m, p.id, h(`button${p.error ? '.bad' : ''}`, { type: 'button', disabled: !p.text && !p.error, 'data-key': p.id, 'aria-expanded': String(m.openDraft === p.id), title: p.text ? `See what ${p.name} said` : p.error || (p.writer ? `${p.name} writes the final answer` : p.name), onclick: () => { m.openDraft = m.openDraft === p.id ? null : p.id; m.draftNow = m.openDraft; again(); m.draftNow = null; } }, p.text || (p.writer && p.state === 'done') ? rise(m, `${p.id} done`, icon('check')) : p.writer && m.live && p.state === 'waiting' ? icon('pen') : p.error ? icon('x') : m.live ? spin() : icon('x'), h('span', p.name)), i * 70))));
    const d = m.panel.find((p) => p.id === m.openDraft);
    if (d) work.push(h(`div.draft.md${m.draftNow === d.id ? '.in' : ''}`, { 'data-id': d.id, html: d.text ? markdown(plain(d.text) || 'Described a picture.', m.sources) : '' }, d.text ? null : d.error));
  }
  const write = steps.find((s) => s.id === 'write');
  if (write && m.live && !said && !paint) work.push(step(write));
  if (work.length) el.append(h('div.work', work));
  if (m.think) el.append(h('details.think', { open: m.openThink, ontoggle: (e) => { m.openThink = e.currentTarget.open; } }, h('summary', m.live && !m.content ? 'Thinking…' : 'Thought process'), h('div', m.think)));

  if (m.content) {
    const build = S.chat.mode === 'build' ? splitBuild(m.content) : { prose: said, files: [] };
    if (build.prose) el.append(rise(m, 'answer', h(`div.md${m.live ? '.typing' : ''}`, { style: m.live ? `--p:-${Math.round(performance.now() % 1000)}ms` : null, html: markdown(build.prose, m.sources) })));
    if (build.files.length) {
      el.append(h('div.files', build.files.map((f) => rise(m, f.path, h('button.file-card', { type: 'button', disabled: f.gone || (f.open && m.live), onclick: () => { Object.assign(S, { tab: 'code', file: f.path, showTalk: false }); bodyEl.classList.remove('show-talk'); drawTop(); drawSpace(); } },
        f.open && m.live ? spin() : icon(f.gone ? 'trash' : 'file'), h('b', f.path), h('small', f.gone ? 'Removed' : f.open ? (m.live ? `Writing, ${f.lines} lines` : 'Not finished') : `${f.lines} lines`))))));
    }
  }
  if (m.pictures) for (const p of m.pictures) el.append(rise(m, p.url, chatPicture(p)));
  if (m.sources?.length && !m.live) el.append(h('div.sources', { 'aria-label': 'Sources' }, m.sources.slice(0, m.allSources ? 99 : 6).map((s, i) => rise(m, s.url, h('a', { href: s.url, target: '_blank', rel: 'noreferrer', title: s.url }, h('span.cite', String(i + 1)), h('span', s.title)), i * 40)),
    m.sources.length > 6 && !m.allSources ? h('button.btn.small', { type: 'button', onclick: () => { m.allSources = true; again(); } }, `${m.sources.length - 6} more`) : null));
  if (m.error) el.append(h('div.problem', { role: 'alert' }, h('span', m.error), /limit on your ChatGPT plan/.test(m.error) ? h('a.btn.small.main', { href: 'https://chatgpt.com/settings/usage', target: '_blank', rel: 'noreferrer' }, 'Manage usage') : null, m.need ? h('button.btn.small.main', { type: 'button', onclick: () => connect(m.need, { then: () => submit(true) }) }, 'Connect') : null, h('button.btn.small', { type: 'button', onclick: () => submit(true) }, 'Try again')));
  if (!m.live && (m.content || m.stopped || m.pictures)) {
    const last = S.chat.messages.at(-1) === m;
    const by = [m.model, m.ms && `${(m.ms / 1000).toFixed(m.ms < 1e4 ? 1 : 0)} s`, m.cost && `$${m.cost < 0.01 ? m.cost.toFixed(4) : m.cost.toFixed(2)}`, m.stopped && 'Stopped', ...(m.notes || [])].filter(Boolean).join(' · ');
    el.append(rise(m, 'foot', h('div.foot', m.content ? h('button.icon-btn', { type: 'button', title: 'Copy', 'aria-label': 'Copy answer', onclick: () => copy(m.content) }, icon('copy')) : null,
      last ? h('button.icon-btn', { type: 'button', title: 'Answer again with the chosen model', 'aria-label': 'Answer again', onclick: () => submit(true) }, icon('redo')) : null, h('span.by', by))));
    if (m.learned) el.append(rise(m, 'learned', h('button.learned', { type: 'button', title: 'See and change what Sapphire remembers', onclick: () => openSettings('memory') }, icon('memory'), h('span', m.learned.length === 1 ? `Remembered: ${m.learned[0].content}` : `Remembered ${m.learned.length} things`))));
  }
  return el;
}

addEventListener('click', (e) => {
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

/* ---------- build workspace ---------- */

async function refreshPreview() {
  const c = S.chat;
  S.previewError = null;
  if (c.files.some((f) => f.path === 'index.html')) {
    try { const r = await call('POST', `chats/${c.id}/preview`, {}); if (S.chat === c) S.previewUrl = r.url; } catch (e) { toast(e.message); }
  } else { S.previewUrl = null; if (c.files.length) S.tab = 'code'; }
  if (S.chat === c) drawSpace();
}

function drawSpace() {
  if (!spaceEl) return;
  const c = S.chat;
  const tab = (id, label) => h('button', { type: 'button', 'aria-pressed': String(S.tab === id), onclick: () => { S.tab = id; drawSpace(); } }, label);
  const top = h('div.space-top', glide(h('div.tabs', tab('preview', 'Preview'), tab('code', 'Code')), 'space'), h('span', { style: 'flex:1' }),
    S.previewUrl && S.tab === 'preview' ? h('button.icon-btn', { type: 'button', title: 'Restart the app', 'aria-label': 'Restart the app', onclick: refreshPreview }, icon('redo')) : null,
    c.files.length ? h('a.btn.small', { href: `/api/chats/${c.id}/zip`, download: '' }, icon('save'), 'Download') : null);
  let body;
  if (!c.files.length) body = h('div.blank', icon('build'), h('p', S.live.has(c.id) ? 'Your app shows up here when the files are ready.' : 'Nothing built yet.'));
  else if (S.tab === 'preview') body = S.previewUrl ? h('iframe', { src: S.previewUrl, title: 'App preview', sandbox: 'allow-scripts allow-forms allow-modals allow-pointer-lock', allow: '' }) : h('div.blank', icon('file'), h('p', 'This is a script, so there is no preview. Open Code to read it, or download it to run it.'));
  else {
    const f = c.files.find((x) => x.path === S.file) || c.files.find((x) => x.path === 'index.html') || c.files[0];
    body = h('div.codeview', h('div.tree', c.files.map((x) => h('button', { type: 'button', title: x.path, 'aria-current': String(x === f), onclick: () => { S.file = x.path; drawSpace(); } }, x.path))), h('pre', h('code', { html: highlight(f.content, f.path.split('.').pop()) })));
  }
  spaceEl.replaceChildren(top, ...(S.previewError ? [h('div.fixbar', { role: 'alert' }, h('span', { title: S.previewError }, `Problem in the app: ${S.previewError}`), h('button.btn.small.main', { type: 'button', disabled: S.live.has(c.id), onclick: () => { const t = S.previewError; S.previewError = null; submit(false, `The app shows this error when it runs, fix it:\n${t}`); } }, 'Fix it'))] : []), h('div.space-body', body));
}
addEventListener('message', (e) => {
  const frame = spaceEl?.querySelector('iframe');
  if (!frame || e.source !== frame.contentWindow || !e.data?.sapphirePreview || typeof e.data.error !== 'string' || S.previewError) return;
  S.previewError = e.data.error.slice(0, 600);
  // Add the bar without reloading the preview.
  const bar = h('div.fixbar', { role: 'alert' }, h('span', { title: S.previewError }, `Problem in the app: ${S.previewError}`), h('button.btn.small.main', { type: 'button', onclick: () => { const t = S.previewError; S.previewError = null; submit(false, `The app shows this error when it runs, fix it:\n${t}`); } }, 'Fix it'));
  spaceEl.querySelector('.space-top').after(bar);
});

/* ---------- images ---------- */

/** Every picture AI, sorted by what it takes to use it. */
function pictureMenu(anchor) {
  const use = (x) => { if (S.imageModels.some((y) => y.id === x.id && y.ready)) { S.imageModel = x.id; savePrefs({ imageModel: x.id }); } keepDraft(); drawMain(); };
  const row = (x) => h(`button.item${x.ready ? '' : '.off'}`, { type: 'button', role: 'menuitemradio', 'aria-checked': String(x.id === S.imageModel), onclick: () => { closePop(); if (x.ready) use(x); else connect(x.provider, { why: x.name, then: () => use(x) }); } },
    h('span.tx', h('b', x.name), x.note && h('small', x.note)), x.ready ? null : h('span.tag', 'Connect'));
  const part = (title, list, hint) => (list.length ? [h('h4', title), hint && h('p.hint', hint), ...list.map(row)] : []);
  const all = S.imageModels;
  pop(anchor, h('div.pictures', { role: 'menu' }, part('Free, no account', all.filter((x) => x.free && !x.provider && !x.volunteers)),
    h('h4', 'Nano Banana, free in Google\'s own app'),
    h('button.item', { type: 'button', role: 'menuitem', onclick: async () => { closePop(); keepDraft(); if (S.draft.trim()) await copy(S.draft.trim(), 'Description copied. Paste it in Gemini.'); window.open('https://gemini.google.com/app', '_blank'); } }, h('span.tx', h('b', 'Open Gemini'), h('small', 'Copies your description, then opens your browser')), icon('open')),
    part('Free, no account, made by volunteers', all.filter((x) => x.volunteers), 'Takes minutes. A volunteer\'s computer makes it, and AIs may be trained on the picture.'),
    part('Free with an account', all.filter((x) => x.free && x.provider)), part('Paid', all.filter((x) => !x.free))));
}
function drawStudio() {
  const ta = h('textarea', { rows: 2, placeholder: 'Describe a picture', 'aria-label': 'Describe a picture', value: S.draft, oninput: () => { S.draft = ta.value; go.disabled = !ta.value.trim() || S.making > 0; } });
  const cur = S.imageModels.find((x) => x.id === S.imageModel) || S.imageModels[0];
  const SHAPES = { square: 'Square', wide: 'Wide', tall: 'Tall' };
  const go = h('button.send', { type: 'button', 'aria-label': 'Create picture', title: 'Create picture', disabled: !S.draft.trim() || S.making > 0, onclick: create }, icon('up'));
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!go.disabled) create(); } });
  composerEl = h(`div.composer${dictating() ? '.listening' : ''}`, ta, voiceBar() || h('div.tools',
    h('button.pill', { type: 'button', 'aria-haspopup': 'menu', title: 'Choose a picture AI', onclick: (e) => pictureMenu(e.currentTarget) }, icon('image'), h('span', cur?.name), icon('down')),
    h('button.pill', { type: 'button', 'aria-haspopup': 'menu', onclick: (e) => menu(e.currentTarget, Object.entries(SHAPES).map(([id, label]) => ({ label, icon: id === S.shape ? 'check' : undefined, run: () => { S.shape = id; savePrefs({ shape: id }); keepDraft(); drawMain(); } }))) }, h('span', SHAPES[S.shape]), icon('down')),
    h('span.grow'), micButton(), go));
  const shots = S.images.map((x) => h(`figure.shot${x.fresh ? '.reveal' : ''}`, { style: 'margin:0' }, h('button', { type: 'button', style: 'width:100%;height:100%', 'aria-label': `Open: ${x.prompt}`, onclick: () => viewShot(x) }, h('img', { src: x.url, alt: x.prompt, loading: 'lazy' })),
    h('figcaption.cap', h('p', x.prompt), h('div.row', h('a.icon-btn', { href: x.url, download: `sapphire-${x.id}.${x.ext}`, title: 'Save', 'aria-label': 'Save picture' }, icon('save')),
      h('button.icon-btn', { type: 'button', title: 'Use this description again', 'aria-label': 'Use this description again', onclick: () => { S.draft = x.prompt; drawMain(); } }, icon('redo')),
      h('button.icon-btn', { type: 'button', title: 'Delete', 'aria-label': 'Delete picture', onclick: async () => { if (!(await ask({ title: 'Delete this picture?', text: "You can't get it back.", ok: 'Delete', danger: true }))) return; try { await call('DELETE', `images/${x.id}`); S.images = S.images.filter((y) => y !== x); drawMain(); } catch (e) { toast(e.message); } } }, icon('trash'))))));
  if (S.making) shots.unshift(h('div.shot.making', spin(), h('span#making', S.progress || 'Painting'), h('button.btn.small', { type: 'button', onclick: () => S.stopMaking?.abort() }, 'Cancel')));
  for (const x of S.images) delete x.fresh;
  bodyEl.replaceChildren(h('div.studio', h('div.studio-in',
    shots.length ? null : h('div.hello', { style: 'padding-top:9vh' }, h('img', { src: '/icon-192.png', alt: '' }), h('h1', 'What should it look like?'), h('p', 'Free, without an account. Your description goes to the image service you pick.')),
    composerEl, h('div.gallery', shots))));
  ta.focus();
}
function viewShot(x) {
  const d = h('dialog.view', { onclick: () => d.close(), 'aria-label': x.prompt }, h('img', { src: x.url, alt: x.prompt }));
  d.addEventListener('close', () => dropDialog(d));
  document.body.append(d);
  d.showModal();
}
async function create() {
  const prompt = S.draft.trim();
  if (!prompt || S.making) return;
  S.making = 1;
  S.progress = '';
  const stop = S.stopMaking = new AbortController();
  drawMain();
  // Volunteers can take minutes, so show how far it is.
  const look = setInterval(async () => { S.progress = (await call('GET', 'images/progress').catch(() => ({}))).text; const el = document.getElementById('making'); if (el) el.textContent = S.progress || 'Painting'; }, 3000);
  let ok = false;
  try { S.images.unshift({ ...(await call('POST', 'images', { prompt, model: S.imageModel, shape: S.shape }, stop.signal)), fresh: true }); ok = true; if (S.view === 'images' && S.draft.trim() === prompt) S.draft = ''; } catch (e) { if (!stop.signal.aborted) toast(e.message, 6000); }
  clearInterval(look);
  S.making = 0;
  if (S.view === 'images') { keepDraft(); if (ok && S.draft.trim() === prompt) S.draft = ''; drawMain(); } else if (ok) toast('Your picture is ready in Images.');
}

/** Called by settings after something changed that the page shows. */
export function refresh() { if (!mainEl) return; if (S.view === 'chat') drawComposer(); else { keepDraft(); drawMain(); } }

addEventListener('keydown', (e) => {
  if (!S.user || !(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if (k === 'n' || k === 't') { e.preventDefault(); goHome(); } else if (k === 'w') { e.preventDefault(); if (S.view === 'chat' && S.chat.id != null) closeTab(S.chat.id); } else if (e.key === 'Tab' && S.tabs.length) { e.preventDefault(); const at = S.tabs.indexOf(S.chat?.id); openChat(S.tabs[(at + (e.shiftKey ? -1 : 1) + S.tabs.length) % S.tabs.length]); } else if (k === 'k') { e.preventDefault(); shellEl.classList.remove('closed'); drawTop(); document.getElementById('find').focus(); } else if (k === 'b') { e.preventDefault(); toggleSide(); } else if (k === 'd') { e.preventDefault(); if (composerEl?.isConnected && !dictating()) speak(); } else if (k === ',') { e.preventDefault(); openSettings(); }
});

boot().catch((e) => { app.replaceChildren(h('div.blank', h('p', e.message), h('button.btn', { type: 'button', onclick: () => location.reload() }, 'Try again'))); });
