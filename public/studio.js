/* The Images page: describe a picture or change one, and keep pictures made somewhere else. */
import { h, icon, call, toast, menu, ask, spin, dropDialog } from './ui.js';
import { S, drawMain, keepDraft, micButton, savePrefs, shrinkPicture } from './app.js';
import { connect, web } from './connect.js';
import { BILLING, GEMINI, bestFree, openSite, pickPicture, pictureAi, usePicture } from './picker.js';
import { dictating, voiceBar } from './voice.js';

const SHAPES = { square: 'Square', wide: 'Wide', tall: 'Tall' };
const redraw = () => { keepDraft(); drawMain(); };
const pictures = (list) => [...list].filter((f) => /^image\/(png|jpeg|webp|gif)$/.test(f.type));

export function viewShot(x) {
  const d = h('dialog.view', { onclick: () => d.close(), 'aria-label': x.prompt }, h('img', { src: x.url, alt: x.prompt }));
  d.addEventListener('close', () => dropDialog(d));
  document.body.append(d);
  d.showModal();
}
/** Takes a picture as the starting point for the next one. */
export function startFrom(x) {
  if (S.refs.length >= 4) S.refs.shift();
  S.refs.push(x);
  redraw();
}
async function attach(files) {
  for (const f of pictures(files).slice(0, 4 - S.refs.length)) { const url = await shrinkPicture(f); if (url) S.refs.push({ url }); }
  redraw();
}
/** Keeps pictures that were made somewhere else, for example in Google's own app. */
async function bring(files) {
  const list = pictures(files);
  if (!list.length) return;
  let n = 0;
  for (const f of list) {
    const data = await shrinkPicture(f, 4096);
    if (data) try { S.images.unshift({ ...(await call('POST', 'images/add', { data, prompt: S.draft.trim() })), fresh: true }); n++; } catch (e) { toast(e.message); }
  }
  if (n) toast(n === 1 ? 'Picture added.' : `${n} pictures added.`);
  if (S.view === 'images') redraw();
}

/** What to do when Google won't make Nano Banana pictures with this key. */
export function billingRow(again) {
  return [web(BILLING, 'Turn on billing'), h('button.btn.small', { type: 'button', onclick: () => openSite(GEMINI, again?.text) }, icon('open'), 'Use it free in Gemini')];
}
function needsBilling(prompt) {
  const d = h('dialog.connect', h('div.pad', h('h2', 'Nano Banana needs billing'), h('p.hint', 'Google only lets other apps use Nano Banana with a key that has billing turned on. It costs about $0.034 a picture, and Google usually asks for $5 up front.'),
    h('div.row', billingRow({ text: prompt })), h('div.row.end', h('button.btn', { type: 'button', onclick: () => d.close() }, 'Close'), h('button.btn.main', { type: 'button', onclick: () => { d.close(); usePicture('auto', () => { redraw(); create(); }); } }, 'Make it with a free one'))));
  d.addEventListener('close', () => dropDialog(d));
  document.body.append(d);
  d.showModal();
}

async function create() {
  const prompt = S.draft.trim();
  if (!prompt || S.making) return;
  S.making = 1;
  S.progress = '';
  const refs = S.refs.map((x) => x.id || x.url);
  const stop = S.stopMaking = new AbortController();
  drawMain();
  // Volunteers can take minutes, so show how far it is.
  const look = setInterval(async () => { S.progress = (await call('GET', 'images/progress').catch(() => ({}))).text; const el = document.getElementById('making'); if (el) el.textContent = S.progress || 'Painting'; }, 3000);
  let ok = false;
  let need;
  try { S.images.unshift({ ...(await call('POST', 'images', { prompt, model: S.imageModel, shape: S.shape, refs }, stop.signal)), fresh: true }); ok = true; } catch (e) {
    need = e.need;
    if (!stop.signal.aborted && !need) toast(e.message, 6000);
  }
  clearInterval(look);
  S.making = 0;
  if (S.view === 'images') {
    keepDraft();
    if (ok && S.draft.trim() === prompt) { S.draft = ''; S.refs = []; }
    drawMain();
    if (need === 'google-billing') needsBilling(prompt);
    else if (need) connect(need, { why: 'Changing pictures', then: () => { if (!pictureAi(S.imageModel)?.edits) S.imageModel = 'auto'; redraw(); create(); } });
  } else if (ok) toast('Your picture is ready in Images.');
}

async function improve(ta, button) {
  if (!ta.value.trim()) { ta.focus(); return; }
  button.disabled = true;
  button.firstChild.replaceWith(spin());
  try {
    const { text } = await call('POST', 'images/improve', { text: ta.value.trim() });
    // Typed in as if by hand, so Ctrl+Z brings the old words back.
    if (ta.isConnected) { ta.focus(); ta.select(); document.execCommand('insertText', false, text); }
  } catch (e) { toast(e.message); }
  button.disabled = false;
  button.firstChild.replaceWith(icon('spark'));
}

const shot = (x) => h(`figure.shot${x.fresh ? '.reveal' : ''}`, { style: 'margin:0' }, h('button', { type: 'button', style: 'width:100%;height:100%', 'aria-label': `Open: ${x.prompt}`, onclick: () => viewShot(x) }, h('img', { src: x.url, alt: x.prompt, loading: 'lazy' })),
  h('figcaption.cap', h('p', x.prompt), h('small', x.model), h('div.row',
    h('button.icon-btn', { type: 'button', title: 'Change this picture', 'aria-label': 'Change this picture', onclick: () => startFrom({ id: x.id, url: x.url }) }, icon('pen')),
    h('a.icon-btn', { href: x.url, download: `sapphire-${x.id}.${x.ext}`, title: 'Save', 'aria-label': 'Save picture' }, icon('save')),
    h('button.icon-btn', { type: 'button', title: 'Use this description again', 'aria-label': 'Use this description again', onclick: () => { S.draft = x.prompt; drawMain(); } }, icon('redo')),
    h('button.icon-btn', { type: 'button', title: 'Delete', 'aria-label': 'Delete picture', onclick: async () => { if (!(await ask({ title: 'Delete this picture?', text: "You can't get it back.", ok: 'Delete', danger: true }))) return; try { await call('DELETE', `images/${x.id}`); S.images = S.images.filter((y) => y !== x); redraw(); } catch (e) { toast(e.message); } } }, icon('trash')))));

/** Fills the page and gives back its message box. */
export function drawStudio(body) {
  const cur = pictureAi(S.imageModel) || pictureAi('auto');
  const ta = h('textarea', { rows: 2, placeholder: S.refs.length ? 'What should change?' : 'Describe a picture', 'aria-label': S.refs.length ? 'What should change?' : 'Describe a picture', value: S.draft, oninput: () => { S.draft = ta.value; go.disabled = !ta.value.trim() || S.making > 0; } });
  const go = h('button.send', { type: 'button', 'aria-label': 'Create picture', title: 'Create picture', disabled: !S.draft.trim() || S.making > 0, onclick: create }, icon('up'));
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!go.disabled) create(); } });
  const pick = (run) => h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', multiple: true, hidden: true, onchange: (e) => run([...e.target.files]) });
  const change = pick(attach);
  const add = pick(bring);
  const better = h('button.icon-btn', { type: 'button', title: 'Write a fuller description', 'aria-label': 'Write a fuller description', onclick: () => improve(ta, better) }, icon('spark'));
  const box = h(`div.composer${dictating() ? '.listening' : ''}`,
    S.refs.length ? h('div.thumbs', S.refs.map((x, i) => h('div.thumb', h('img', { src: x.url, alt: 'Picture to change' }), h('button', { type: 'button', 'aria-label': 'Remove picture', onclick: () => { S.refs.splice(i, 1); redraw(); } }, icon('x'))))) : null,
    ta, voiceBar() || h('div.tools', change,
      h('button.icon-btn', { type: 'button', title: 'Change a photo', 'aria-label': 'Change a photo', onclick: () => change.click() }, icon('clip')), better,
      S.refs.length ? null : h('button.pill', { type: 'button', 'aria-haspopup': 'menu', title: 'Choose a shape', onclick: (e) => menu(e.currentTarget, Object.entries(SHAPES).map(([id, label]) => ({ label, icon: id === S.shape ? 'check' : undefined, run: () => { S.shape = id; savePrefs({ shape: id }); redraw(); } }))) }, h('span', SHAPES[S.shape]), icon('down')),
      h('span.grow'), h('button.pill', { type: 'button', 'aria-haspopup': 'dialog', title: 'Choose a picture AI', onclick: (e) => pickPicture(e.currentTarget, redraw) }, icon('image'), h('span', cur.name), icon('down')), micButton(), go));
  const over = (el, run) => {
    el.ondragover = (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); el.classList.add('drop'); } };
    el.ondragleave = (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('drop'); };
    el.ondrop = (e) => { e.preventDefault(); e.stopPropagation(); el.classList.remove('drop'); run([...e.dataTransfer.files]); };
  };
  over(box, attach);
  const shots = S.images.map(shot);
  if (S.making) shots.unshift(h('div.shot.making', spin(), h('span#making', S.progress || 'Painting'), h('button.btn.small', { type: 'button', onclick: () => S.stopMaking?.abort() }, 'Cancel')));
  for (const x of S.images) delete x.fresh;
  // Without an account there is only the small, simple one, so say how to get better pictures.
  const weak = S.imageModel === 'auto' && bestFree()?.id === 'free';
  const page = h('div.studio', h('div.studio-in',
    shots.length ? null : h('div.hello', { style: 'padding-top:9vh' }, h('img', { src: '/icon-192.png', alt: '' }), h('h1', 'What should it look like?'), h('p', 'Describe a new picture, or attach a photo and say what should change.')),
    box, weak ? h('p.nudge', 'Better pictures, about 95 a day free:', h('button.link', { type: 'button', onclick: () => connect('cloudflare', { then: redraw }) }, 'Connect Cloudflare')) : null,
    h('section', h(`div.list-head${shots.length ? '' : '.lone'}`, shots.length ? h('h2', 'Your pictures') : null, add, h('button.btn.small', { type: 'button', title: 'Keep a picture made somewhere else. You can also paste or drop it here.', onclick: () => add.click() }, icon('plus'), 'Add a picture')), h('div.gallery', shots))));
  over(page, bring);
  page.addEventListener('paste', (e) => { const f = pictures(e.clipboardData.files); if (f.length) { e.preventDefault(); bring(f); } });
  body.replaceChildren(page);
  ta.focus();
  return box;
}
