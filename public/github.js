/* GitHub in the window: pick a repository, save files to it, and send the issues and comments an AI proposed. */
import { h, icon, call, toast, spin, dropDialog } from './ui.js';
import { S, openProject, projectNow, redraw, reloadProjects } from './app.js';
import { connect, web } from './connect.js';

export const onGithub = () => Boolean(S.providers.find((p) => p.id === 'github')?.connected);
/** Runs something that needs GitHub, after connecting it when that is still to do. */
export const withGithub = (run) => (onGithub() ? run() : connect('github', { then: () => { if (onGithub()) run(); } }));

function dialog(cls, ...kids) {
  const d = h(`dialog.${cls}`, kids);
  d.addEventListener('close', () => dropDialog(d));
  document.body.append(d);
  d.showModal();
  return d;
}
const ago = (t) => { const n = Math.floor((Date.now() - new Date(t)) / 864e5); return n < 1 ? 'today' : n < 2 ? 'yesterday' : n < 30 ? `${n} days ago` : new Date(t).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }); };

/** Lets the user pick one of their repositories. Resolves to its name, or null. */
export function pickRepo({ title = 'Choose a repository', text } = {}) {
  return new Promise((resolve) => {
    let out = null;
    let all = null;
    const list = h('div.repos', h('p.reading', spin(), h('span', 'Asking GitHub')));
    const draw = () => {
      if (!all) return;
      const q = find.value.trim().toLowerCase();
      const hits = all.filter((r) => `${r.name} ${r.about}`.toLowerCase().includes(q)).slice(0, 60);
      list.replaceChildren(...hits.map((r) => h('button.item', { type: 'button', onclick: () => { out = r.name; d.close(); } }, icon('github'), h('span.tx', h('span', r.name), h('small', [r.about, `changed ${ago(r.pushed)}`].filter(Boolean).join(', '))), r.private ? h('span.tag', 'Private') : null)));
      if (/^(https?:\/\/)?(www\.)?(github\.com\/)?[\w.-]+\/[\w.-]+/.test(q) && !hits.some((r) => r.name.toLowerCase() === q)) list.append(h('button.item', { type: 'button', onclick: () => { out = find.value.trim(); d.close(); } }, icon('open'), h('span.tx', h('span', `Use ${find.value.trim()}`))));
      if (!list.childElementCount) list.append(h('p.empty-list', all.length ? 'No repository matches that.' : 'Your token has no repositories yet. Change it on GitHub, or paste an address above.'));
    };
    const find = h('input', { placeholder: 'Search, or paste an address', 'aria-label': 'Search repositories', oninput: draw });
    const d = dialog('repo-pick', h('header', h('h2', title), text && h('p.hint', text)), h('div.find', icon('search'), find), list,
      h('div.row.end', web('https://github.com/new', 'New repository'), web('https://github.com/settings/personal-access-tokens', 'Change access'), h('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel')));
    d.addEventListener('close', () => resolve(out));
    find.focus();
    call('GET', 'github/repos').then((r) => { all = r; draw(); }).catch((e) => list.replaceChildren(h('p.empty-list', e.message)));
  });
}

/** Opens a repository as a project, with its code, issues and pull requests at hand. */
export const openRepo = () => withGithub(async () => {
  const repo = await pickRepo({ title: 'Open a repository', text: 'It becomes a project. The AIs can look things up in its code, issues and pull requests.' });
  if (!repo) return;
  const d = dialog('ask', h('p.reading', spin(), h('span', `Reading ${repo.replace(/^https?:\/\/(www\.)?github\.com\//, '')}`)));
  try { const { id } = await call('POST', 'github/open', { repo }); await reloadProjects(); d.close(); openProject(id); } catch (e) { d.close(); toast(e.message, 6000); }
});

/* ---------- saving files ---------- */

const slug = (t) => t.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-$/, '') || 'change';
/** Shows what would change on GitHub. Nothing is sent before the button is pressed. */
export const saveToGithub = () => withGithub(async () => {
  const chat = S.chat;
  let repo = chat.repo || projectNow()?.repo || await pickRepo({ title: 'Save to which repository?' });
  if (!repo) return;
  let info = null;
  let way = 'pull';
  const chosen = new Set();
  const err = h('p.error', { role: 'alert', hidden: true });
  const message = h('input.input', { value: chat.title.replace(/…$/, ''), maxlength: 200, 'aria-label': 'What changed' });
  const branch = h('input.input', { value: `sapphire/${slug(chat.title)}`, maxlength: 100, spellcheck: 'false', 'aria-label': 'Name of the new branch' });
  const list = h('div.checks.changed');
  const go = h('button.btn.main', { type: 'submit', disabled: true }, 'Save');
  const where = h('button.link', { type: 'button', onclick: async () => { const other = await pickRepo({ title: 'Save to which repository?' }); if (other) { repo = other; load(); } } });
  const ways = h('div.seg', { role: 'group', 'aria-label': 'How to save' });
  const how = h('label.field', h('span', 'New branch'), branch);
  const draw = () => {
    where.textContent = info?.repo || repo;
    const direct = info?.empty || way === 'main';
    ways.replaceChildren(...(info && !info.empty ? [['pull', 'Pull request'], ['main', `Straight to ${info.branch}`]] : []).map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(way === id), onclick: () => { way = id; draw(); } }, label)));
    ways.hidden = !info || info.empty;
    how.hidden = !info || direct;
    go.textContent = !info || direct ? 'Save to GitHub' : 'Make pull request';
    go.disabled = !info || !chosen.size || !info.write;
  };
  const LABEL = { new: 'New', changed: 'Changed', same: 'Already there', secret: 'Stays here' };
  const load = async () => {
    info = null;
    chosen.clear();
    err.hidden = true;
    draw();
    list.replaceChildren(h('p.reading', spin(), h('span', 'Comparing with GitHub')));
    try {
      info = await call('GET', `chats/${chat.id}/github?repo=${encodeURIComponent(repo)}`);
      list.replaceChildren(...info.files.map((f) => {
        const can = ['new', 'changed'].includes(f.state);
        if (can) chosen.add(f.path);
        const box = h('input', { type: 'checkbox', checked: can, disabled: !can, onchange: () => { if (box.checked) chosen.add(f.path); else chosen.delete(f.path); draw(); } });
        return h('label', box, h('span', f.path), h(`small.${f.state}`, LABEL[f.state]));
      }));
      if (!info.write) { err.textContent = 'You can read this repository but not change it.'; err.hidden = false; }
    } catch (e) { list.replaceChildren(); err.textContent = e.message; err.hidden = false; }
    draw();
  };
  const d = dialog('sheet-form', h('form', { novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (go.disabled) return;
    err.hidden = true;
    go.disabled = true;
    go.textContent = 'Saving…';
    try {
      const direct = info.empty || way === 'main';
      const r = await call('POST', `chats/${chat.id}/github/save`, { repo: info.repo, paths: [...chosen], message: message.value, branch: direct ? undefined : branch.value.trim(), pull: !direct });
      chat.repo = info.repo;
      d.firstChild.replaceChildren(h('div.yes', h('span.ring', icon('check')), h('h2', r.pull ? `Pull request #${r.pull} is ready` : 'Saved to GitHub'), h('p.hint', r.note || `${r.files || 1} ${(r.files || 1) === 1 ? 'file' : 'files'} on ${r.branch} in ${info.repo}.`), h('div.row', web(r.url, 'Open on GitHub'), h('button.btn.main', { type: 'button', onclick: () => d.close() }, 'Done'))));
    } catch (x) { err.textContent = x.message; err.hidden = false; draw(); }
  } }, h('h2', 'Save to GitHub'), h('p.hint', 'Repository: ', where), list, h('label.field', h('span', 'What changed'), message), ways, how, err,
  h('div.row.end', h('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel'), go)));
  load();
});

/* ---------- issues and comments an AI proposed ---------- */

export function proposalCard(m, p, n) {
  const sent = m.sent?.[n];
  const issue = p.kind === 'issue';
  const name = issue ? p.value : `Comment on #${p.value}`;
  const send = () => withGithub(async () => {
    const chat = S.chat;
    const repo = projectNow()?.repo || chat.repo || await pickRepo({ title: 'In which repository?' });
    if (!repo) return;
    const title = h('input.input', { value: p.value, maxlength: 250, 'aria-label': 'Title' });
    const body = h('textarea.input', { value: p.body, rows: 12, 'aria-label': 'Text' });
    const err = h('p.error', { role: 'alert', hidden: true });
    const go = h('button.btn.main', { type: 'submit' }, issue ? 'Make issue' : 'Place comment');
    const d = dialog('sheet-form', h('form', { novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      go.disabled = true;
      err.hidden = true;
      try {
        const r = await call('POST', `chats/${chat.id}/github/${p.kind}`, { repo, title: title.value, number: Number(p.value.replace('#', '')), body: body.value, message: m.id, n });
        m.sent = { ...m.sent, [n]: r };
        d.close();
        if (S.chat === chat) redraw(m);
      } catch (x) { err.textContent = x.message; err.hidden = false; go.disabled = false; }
    } }, h('h2', issue ? 'New issue' : name), h('p.hint', `In ${repo}. Everyone who can see the repository can read it.`), issue ? title : null, body, err, h('div.row.end', h('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel'), go)));
  });
  return h('section.card.proposal', h('header', h('span.lead', icon('github'), h('b', name)),
    p.open && m.live ? spin() : sent ? web(sent.url, issue ? `Issue #${sent.number}` : 'Placed') : m.id ? h('button.btn.small.main', { type: 'button', onclick: send }, issue ? 'Make issue' : 'Place comment') : null), p.body ? h('div.body', p.body) : null);
}
