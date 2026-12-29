/* What a project knows: PDFs, files, folders, repositories and notes. Reading them happens here, in the window. */
import { h, icon, call, toast, ask, menu, spin, dropDialog } from './ui.js';
import { S, reloadProjects } from './app.js';
import { short } from './meter.js';
import { onGithub, pickRepo } from './github.js';
import { MAX_FILE, isPdf, isSecret, readable, worthReading } from './readable.js';

/** The text of a PDF, one part per page. */
async function readPdf(file, progress) {
  const pdf = await import('/vendor/pdf.mjs');
  pdf.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.mjs';
  let doc;
  try { doc = await pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, useWasm: false, disableFontFace: true, verbosity: 0 }).promise; } catch (e) {
    throw new Error(e?.name === 'PasswordException' ? `${file.name} has a password. Save a copy without one first.` : `Couldn't read ${file.name}. The file may be damaged.`);
  }
  const pages = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      if (n % 10 === 0) progress(`Reading ${file.name}, page ${n} of ${doc.numPages}`);
      const page = await doc.getPage(n);
      let text = '';
      let last = null;
      for (const x of (await page.getTextContent()).items) {
        if (x.str === undefined) continue;
        const y = x.transform[5];
        // A larger step down the page is a new paragraph.
        if (last !== null && text.endsWith('\n') && last - y > (x.height || 10) * 1.8) text += '\n';
        text += x.str + (x.hasEOL ? '\n' : '');
        if (x.str.trim()) last = y;
      }
      pages.push(text.trim());
      page.cleanup();
    }
  } finally { doc.destroy?.(); }
  return pages.some(Boolean) ? pages.join('\f') : '';
}

const pickFiles = (options) => new Promise((resolve) => {
  const pick = h('input', { type: 'file', multiple: true, hidden: true, ...options, onchange: () => { pick.remove(); resolve([...pick.files]); }, oncancel: () => { pick.remove(); resolve([]); } });
  document.body.append(pick);
  pick.click();
});

function noteForm(note) {
  return new Promise((resolve) => {
    let out = null;
    const name = h('input.input', { value: note?.name || '', maxlength: 120, placeholder: 'Title', 'aria-label': 'Title', autocomplete: 'off' });
    const text = h('textarea.input', { value: note?.body || '', rows: 12, placeholder: 'Anything the AIs should be able to look up in this project', 'aria-label': 'Note' });
    const d = h('dialog.sheet-form', h('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); if (!text.value.trim()) { text.focus(); return; } out = { name: name.value.trim() || text.value.trim().split('\n')[0].slice(0, 60), text: text.value }; d.close(); } },
      h('h2', note ? 'Change note' : 'New note'), name, text, h('div.row.end', h('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel'), h('button.btn.main', { type: 'submit' }, 'Save'))));
    d.addEventListener('close', () => { dropDialog(d); resolve(out); });
    document.body.append(d);
    d.showModal();
    (note ? text : name).focus();
  });
}

const ICONS = { pdf: 'file', file: 'file', folder: 'folder', repo: 'github', note: 'pen' };
const KINDS = { pdf: 'PDF', file: 'File', folder: 'Folder', repo: 'Repository', note: 'Note' };
const busy = new Map(); // what is being read, by project

export function knowledgeBox(p) {
  const box = h('section.knowledge');
  let list = [];
  let shown = false;
  const say = (text) => { if (text) busy.set(p.id, text); else busy.delete(p.id); draw(); };
  const load = async () => { try { list = await call('GET', `projects/${p.id}/knowledge`); shown = true; draw(); } catch (e) { toast(e.message); } };
  const put = (body, id) => call(id ? 'PATCH' : 'POST', `projects/${p.id}/knowledge${id ? `/${id}` : ''}`, body);
  /** One thing at a time, so two big ones don't get in each other's way. */
  const work = async (text, fn) => {
    if (busy.has(p.id)) { toast('Still reading the last one.'); return; }
    say(text);
    try { await fn(); } catch (e) { toast(e.message, 6000); }
    say('');
    await load();
  };

  const addFiles = (files) => files.length && work(`Reading ${files.length === 1 ? files[0].name : `${files.length} files`}`, async () => {
    const refused = [];
    for (const f of files) {
      if (list.some((k) => k.name === f.name) && !(await ask({ title: `Replace ${f.name}?`, text: 'A file with this name is already in the project.', ok: 'Replace' }))) continue;
      const old = list.find((k) => k.name === f.name)?.id;
      try {
        if (isPdf(f.name)) await put({ name: f.name, kind: 'pdf', files: [{ path: f.name, text: await readPdf(f, say) }] }, old);
        else if (readable(f.name) && f.size <= MAX_FILE) await put({ name: f.name, kind: 'file', files: [{ path: f.name, text: await f.text() }] }, old);
        else refused.push(isSecret(f.name) ? `${f.name} looks like it holds passwords or keys, so it was left out.` : f.size > MAX_FILE && readable(f.name) ? `${f.name} is too big.` : `Sapphire can't read ${f.name}. PDF, text, tables and code work.`);
      } catch (e) { refused.push(e.message); }
    }
    if (refused.length) toast(refused.slice(0, 3).join(' '), 7000);
  });
  const addFolder = async () => {
    const all = await pickFiles({ webkitdirectory: true });
    if (!all.length) return;
    const name = all[0].webkitRelativePath.split('/')[0];
    await work(`Reading ${name}`, async () => {
      const good = all.map((f) => ({ f, path: f.webkitRelativePath.split('/').slice(1).join('/') })).filter(({ f, path }) => worthReading(path, f.size) || (isPdf(path) && f.size < 6e7)).slice(0, 4000);
      if (!good.length) throw new Error('No text, code or PDF files in this folder.');
      const files = [];
      for (const { f, path } of good) files.push({ path, text: isPdf(path) ? await readPdf(f, say).catch(() => '') : await f.text() });
      await put({ name, kind: 'folder', files }, list.find((k) => k.name === name && k.kind === 'folder')?.id);
    });
  };
  const addRepo = async () => {
    const repo = onGithub() ? await pickRepo({ title: 'Add a repository' }) : await ask({ title: 'Add a GitHub repository', text: 'The address of a public one, like https://github.com/name/project. For your own private ones, connect GitHub in Settings > Connectors.', value: '', ok: 'Add' });
    if (!repo) return;
    await work('Getting it from GitHub', () => put({ repo }));
    await reloadProjects();
  };
  const addNote = async (k) => {
    let old = null;
    try { old = k && await call('GET', `projects/${p.id}/knowledge/${k.id}`); } catch (e) { toast(e.message); return; }
    const n = await noteForm(old);
    if (n) await work('Saving', () => put({ name: n.name, kind: 'note', files: [{ path: '', text: n.text }] }, k?.id));
  };

  const row = (k) => h('div.opt', h('div.know', icon(ICONS[k.kind] || 'file'), h('div', h('b', k.name), h('small', [KINDS[k.kind], k.files > 1 && `${k.files} files`, `about ${short(k.chars / 4)} tokens`].filter(Boolean).join(', ')))),
    h('div.row', k.kind === 'note' ? h('button.icon-btn', { type: 'button', title: 'Change', 'aria-label': `Change ${k.name}`, onclick: () => addNote(k) }, icon('pen')) : null,
      h('button.icon-btn', { type: 'button', title: 'Remove', 'aria-label': `Remove ${k.name}`, onclick: async () => { if (!(await ask({ title: `Remove ${k.name}?`, text: k.kind === 'note' ? 'The note is gone for good.' : 'The AIs can no longer use it here. Your own file stays where it is.', ok: 'Remove', danger: true }))) return; try { await call('DELETE', `projects/${p.id}/knowledge/${k.id}`); await load(); } catch (e) { toast(e.message); } } }, icon('trash'))));
  const draw = () => {
    const now = busy.get(p.id);
    box.replaceChildren(h('div.list-head', h('h2', 'Files and notes'), h('button.btn.small', { type: 'button', 'aria-haspopup': 'menu', disabled: Boolean(now), onclick: (e) => menu(e.currentTarget, [
      { icon: 'file', label: 'PDFs or files', run: async () => addFiles(await pickFiles({})) }, { icon: 'folder', label: 'Folder', run: addFolder }, { icon: 'github', label: 'GitHub repository', run: addRepo }, { icon: 'pen', label: 'Note', run: () => addNote() },
    ], { align: 'right' }) }, icon('plus'), 'Add')),
    now ? h('p.reading', spin(), h('span', now)) : '',
    list.length ? h('div.rows', list.map(row)) : shown && !now ? h('p.hint', 'Add PDFs, code or notes, or drop files here. The AIs get the parts that fit your question, with the name and page.') : '');
  };
  box.ondragover = (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); box.classList.add('drop'); } };
  box.ondragleave = (e) => { if (!box.contains(e.relatedTarget)) box.classList.remove('drop'); };
  box.ondrop = (e) => { e.preventDefault(); box.classList.remove('drop'); addFiles([...e.dataTransfer.files].filter((f) => f.size)); };
  draw();
  load();
  return box;
}

/** Shows the passage an answer used. */
export async function showPassage(x) {
  const project = S.chat.project_id;
  if (!project) { toast('This chat is no longer in the project.'); return; }
  try {
    const p = await call('GET', `projects/${project}/passages/${x.id}`);
    const d = h('dialog.sheet-form', { onclick: (e) => { if (e.target === d) d.close(); } }, h('div.passage', h('header', h('div', h('h2', p.file), p.place && h('p.hint', p.place)), h('button.icon-btn', { type: 'button', 'aria-label': 'Close', onclick: () => d.close() }, icon('x'))), h('pre', p.text)));
    d.addEventListener('close', () => dropDialog(d));
    document.body.append(d);
    d.showModal();
  } catch (e) { toast(e.message); }
}
