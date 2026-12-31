/* Ctrl+K: one box to go anywhere, to chats, projects, apps and settings. */
import { h, icon, call, dropDialog } from './ui.js';
import { S, goHome, openApps, openChat, openProject } from './app.js';
import { openApp } from './apps.js';
import { openSettings } from './settings.js';

const PAGES = [
  ['Look', 'look', 'look', 'theme dark light accent gradient'], ['Answers', 'chat', 'answers', 'tone language rules instructions'], ['AI models', 'key', 'models', 'connect usage spending chatgpt claude gemini'],
  ['Fusion', 'merge', 'fusion', 'combine paid'], ['Connectors', 'github', 'connectors', 'github'], ['Memory', 'memory', 'memory', 'remember'], ['General', 'gear', 'general', 'name backup restore updates version quick ask start enter'],
];
const MOST = 8;

export function openCommand() {
  if (document.querySelector('dialog[open]')) return;
  const d = h('dialog.command', { 'aria-label': 'Go to' });
  const list = h('div.list', { role: 'listbox' });
  const go = (fn) => () => { d.close(); fn(); };
  const row = (ic, title, note, fn) => h('button.item', { type: 'button', role: 'option', tabindex: '-1', onclick: go(fn) }, icon(ic), h('span.tx', h('span', title)), note && h('small', note));
  const chatIcon = { research: 'research', build: 'build' };
  const chat = (c) => row(chatIcon[c.mode] || 'chat', c.title, S.projects.find((p) => p.id === c.project_id)?.name, () => openChat(c.id));
  const start = [['New chat', 'chat', 'chat', 'ask'], ['Deep research', 'research', 'research', 'report'], ['Build', 'build', 'build', 'app make']];

  let found = { q: '', list: [] }; // chats with these words inside
  let at = 0;
  const mark = (n) => { const all = [...list.querySelectorAll('button')]; at = all.length ? (n + all.length) % all.length : 0; all.forEach((b, i) => b.setAttribute('aria-selected', String(i === at))); all[at]?.scrollIntoView({ block: 'nearest' }); };
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    const words = q.split(/\s+/);
    const fits = (...t) => words.every((w) => t.join(' ').toLowerCase().includes(w));
    // The start of a name counts more than the middle of it.
    const best = (items, name) => items.toSorted((a, b) => name(b).toLowerCase().startsWith(q) - name(a).toLowerCase().startsWith(q));
    const chats = [...S.known.values()].sort((a, b) => b.updated - a.updated);
    const titled = q ? best(chats.filter((c) => fits(c.title)), (c) => c.title).slice(0, MOST) : chats.filter((c) => c.id !== S.chat?.id).slice(0, 5);
    const inside = found.q === q ? found.list.filter((c) => !titled.includes(c) && !titled.some((x) => x.id === c.id)).slice(0, MOST) : [];
    const part = (title, rows) => (rows.length ? [h('h4', title), ...rows] : []);
    list.replaceChildren(...[
      part('Start', start.filter((x) => !q || fits(x[0], x[3])).map(([t, ic, mode]) => row(ic, t, null, () => goHome(mode)))),
      part(q ? 'Chats' : 'Recent', titled.map(chat)),
      part('Said in a chat', inside.map(chat)),
      part('Projects', best(S.projects.filter((p) => q && fits(p.name)), (p) => p.name).slice(0, MOST).map((p) => row(p.repo ? 'github' : 'folder', p.name, null, () => openProject(p.id)))),
      part('My apps', q ? [...S.apps.filter((a) => fits(a.name)).slice(0, MOST).map((a) => row('grid', a.name, null, () => openApp(a))), ...(S.apps.length && fits('My apps') ? [row('grid', 'My apps', null, openApps)] : [])] : []),
      part('Settings', PAGES.filter((x) => q && fits(x[0], x[3], 'settings')).map(([t, ic, page]) => row(ic, t, null, () => openSettings(page)))),
    ].flat());
    if (!list.childElementCount) list.append(h('p.empty-list', `Nothing found for "${input.value.trim()}".`));
    mark(0);
  };
  let wait;
  const input = h('input', { placeholder: 'Go to a chat, project, app or setting', 'aria-label': 'Go to', maxlength: 100, oninput: () => {
    draw();
    clearTimeout(wait);
    const q = input.value.trim();
    if (q.length < 3) return;
    wait = setTimeout(async () => { const hits = await call('GET', `chats?q=${encodeURIComponent(q)}`).catch(() => []); if (d.open && input.value.trim() === q) { found = { q: q.toLowerCase(), list: hits }; const was = at; draw(); mark(was); } }, 160);
  }, onkeydown: (e) => {
    if (e.key === 'ArrowDown') mark(at + 1); else if (e.key === 'ArrowUp') mark(at - 1); else if (e.key === 'Enter' && !e.isComposing) list.querySelectorAll('button')[at]?.click(); else if (e.key === 'k' && (e.ctrlKey || e.metaKey)) d.close(); else return;
    e.preventDefault();
    e.stopPropagation();
  } });
  d.append(h('div.find', icon('search'), input), list);
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => dropDialog(d));
  document.body.append(d);
  draw();
  d.showModal();
  input.focus();
}
