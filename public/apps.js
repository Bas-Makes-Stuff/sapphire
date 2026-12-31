/* My apps: everything from Build that runs in a window, to open like any other program. */
import { h, icon, call, ask, menu, toast } from './ui.js';
import { S, goHome, openChat, removeChat } from './app.js';

const ago = (t) => {
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const n = Math.ceil((day - t) / 864e5);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? `${n} days ago` : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

export async function openApp(x) {
  if (!S.info.apps) { openChat(x.id); return; }
  try { await call('POST', `apps/${x.id}/open`, {}); x.used = Date.now(); } catch (e) { toast(e.message); }
}

function options(x, anchor, redraw) {
  const tried = (fn) => async () => { try { await fn(); } catch (e) { toast(e.message); } };
  menu(anchor, [
    { icon: 'build', label: 'Change it in Build', run: () => openChat(x.id) },
    { icon: 'pen', label: 'Rename', run: tried(async () => { const name = await ask({ title: 'Rename app', value: x.name, ok: 'Rename' }); if (name) { await call('PATCH', `apps/${x.id}`, { name }); await redraw(); } }) },
    { icon: 'save', label: 'Download', run: () => h('a', { href: `/api/chats/${x.id}/zip`, download: '' }).click() },
    x.kept && { icon: 'redo', label: 'Clear its data', run: tried(async () => {
      if (!(await ask({ title: `Clear what is in ${x.name}?`, text: 'Everything you entered in this app will be gone for good. The app itself stays.', ok: 'Clear', danger: true }))) return;
      await call('DELETE', `apps/${x.id}/data`);
      toast(`${x.name} is empty again.`);
      await redraw();
    }) },
    { icon: 'trash', label: 'Delete', danger: true, run: tried(async () => {
      if (!(await ask({ title: `Delete ${x.name}?`, text: 'The app, what you entered in it, and the chat it was made in will be gone for good.', ok: 'Delete', danger: true }))) return;
      await removeChat(x.id);
      await redraw();
    }) },
  ], { align: 'right' });
}

/** The page. `list` comes from the library, `redraw` loads it again. */
export function appsView(list, redraw) {
  return h('div.project', h('div.project-in.apps-in',
    h('header', icon('grid'), h('h1', 'My apps'), h('span.grow'), h('button.btn.small', { type: 'button', onclick: () => goHome('build') }, icon('plus'), 'New app')),
    list.length ? h('div.app-grid', list.map((x) => {
      const picture = h('img', { src: `/api/apps/${x.id}/picture?v=${x.changed}`, alt: '', loading: 'lazy', onerror: () => { picture.src = '/icon-192.png'; picture.className = 'gem'; } });
      const card = h('div.app-card',
        h('button.app-open', { type: 'button', title: `Open ${x.name}`, onclick: () => openApp(x) }, h('span.app-pic', picture), h('b', x.name), h('small', x.used > x.changed ? `Opened ${ago(x.used)}` : `Built ${ago(x.changed)}`)),
        h('button.icon-btn', { type: 'button', title: 'Options', 'aria-label': `Options for ${x.name}`, 'aria-haspopup': 'menu', onclick: (e) => options(x, e.currentTarget, redraw) }, icon('dots')));
      return card;
    })) : h('p.hint', 'Nothing here yet. What you make in Build shows up here.')));
}
