import { h, icon, call, toast, ask } from './ui.js';

const slot = h('div.update-slot');
let shown = '';

/** Closes Sapphire, installs the new version and opens it again. */
async function restart() {
  const u = await call('GET', 'update');
  if (u.busy && !(await ask({ title: 'Update now?', text: 'An answer is still being written. It stops when Sapphire restarts.', ok: 'Update now' }))) return;
  await call('POST', 'update/install', {});
  toast('Updating. Sapphire opens again by itself.', 20000);
}
const run = (u) => (u.state === 'manual' ? () => window.open(u.url) : () => restart().catch((x) => { toast(x.message); refresh(); }));

function draw(u) {
  const key = ['ready', 'manual'].includes(u.state) ? `${u.state} ${u.version}` : '';
  if (key === shown) return;
  shown = key;
  slot.replaceChildren(...(key ? [h('button.update', { type: 'button', onclick: run(u) }, icon('save'), h('span', h('b', `Sapphire ${u.version} is ready`), h('small', u.state === 'manual' ? 'Download it' : 'Restart to update')))] : []));
}
const refresh = () => call('GET', 'update').then(draw).catch(() => {});

/** The spot in the sidebar where a new version shows up. */
export function updateSpot() {
  if (!slot.dataset.on) { slot.dataset.on = '1'; refresh(); setInterval(refresh, 45e3); }
  return slot;
}

const SAYS = {
  idle: (u) => (u.checked ? 'You have the newest version.' : 'Sapphire looks for new versions by itself.'), checking: () => 'Looking for a new version…',
  loading: (u) => `Downloading ${u.version}, ${u.percent}%`, ready: (u) => `Version ${u.version} is ready to install.`, manual: (u) => `Version ${u.version} is out.`, error: (u) => u.error,
};
/** The version line in Settings, with a button to look for or install a new one. */
export function versionRow() {
  const about = h('small', { role: 'status' });
  const title = h('b', 'Sapphire');
  const button = h('button.btn.small', { type: 'button', hidden: true });
  const row = h('div.opt', h('div', title, about), button);
  let seen = false;
  const show = (u) => {
    title.textContent = `Sapphire ${u.current}`;
    about.textContent = SAYS[u.state]?.(u) || 'Updates work in the installed app.';
    button.hidden = u.state === 'off';
    button.disabled = ['checking', 'loading'].includes(u.state);
    button.textContent = u.state === 'ready' ? 'Restart to update' : u.state === 'manual' ? 'Download' : 'Check now';
    button.onclick = ['ready', 'manual'].includes(u.state) ? run(u) : async () => { try { await call('POST', 'update/check', {}); await follow(); } catch (x) { toast(x.message); } };
    draw(u);
  };
  async function follow() {
    if (seen && !row.isConnected) return; // Settings was closed
    const u = await call('GET', 'update');
    show(u);
    seen = row.isConnected;
    if (['checking', 'loading'].includes(u.state)) setTimeout(() => follow().catch(() => {}), 500);
  }
  follow().catch(() => {});
  return row;
}
