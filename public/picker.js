/* Choosing who answers: the best choices first, everything else one step deeper. */
import { h, icon, pop, closePop, toast, glide } from './ui.js';
import { S, prefs, savePrefs, drawComposer, effortsNow, EFFORTS } from './app.js';
import { connect } from './connect.js';
import { openSettings } from './settings.js';

/** A list with a first page and pages behind it. `find` adds a search box, `foot` stays at the bottom. */
function sheet(anchor, { label, first, find, foot }) {
  const list = h('div.list');
  let page = null;
  let input = null;
  const draw = (move) => {
    const q = input?.value.trim().toLowerCase();
    const kids = q ? find(q) : page ? [h('button.item.back', { type: 'button', onclick: () => { page = null; draw('back'); } }, icon('left'), h('b', page.title)), ...page.draw()] : first(open);
    list.replaceChildren(...kids.flat(3).filter(Boolean));
    if (!list.childElementCount) list.append(h('p.empty-list', 'Nothing matches that.'));
    if (!move) return;
    list.scrollTop = 0;
    list.classList.remove('deeper', 'back');
    void list.offsetWidth; // so the same movement can play again
    list.classList.add(move);
    list.querySelector('button').focus({ focusVisible: false });
  };
  const open = (title, drawPage) => { page = { title, draw: drawPage }; draw('deeper'); };
  if (find) input = h('input', { placeholder: 'Search', 'aria-label': `Search: ${label}`, oninput: () => draw() });
  draw();
  pop(anchor, h('div.picker', { role: 'dialog', 'aria-label': label }, input && h('div.find', icon('search'), input), list, foot?.()), { align: 'right' });
}

const letter = (name) => h('span.mono', { 'aria-hidden': 'true' }, name.replace(/^(the )?/i, '')[0].toUpperCase());
const tick = (on) => (on ? icon('check', 'tick') : null);
const line = ({ title, note, lead, end, on, off, run, tip }) => h(`button.item${off ? '.off' : ''}`, { type: 'button', title: tip, 'aria-checked': on === undefined ? null : String(on), onclick: run }, lead, h('span.tx', h('span', title), note && h('small', note)), end, tick(on));
const card = ({ title, note, lead, on, run, tag }) => h('button.item.card', { type: 'button', 'aria-checked': String(on), onclick: run }, h('span.card-top', lead, tag ? h('span.tag', tag) : tick(on)), h('b', title), h('small', note));
const deeper = (title, note, lead, run) => line({ title, note, lead, run, end: icon('chev', 'chev') });

const waitText = (t) => { const m = Math.ceil((t - Date.now()) / 6e4); return m < 60 ? `${m} min` : `${Math.ceil(m / 60)} h`; };
export const serviceOf = (x) => S.providers.find((p) => p.id === x.provider)?.name.replace(/ \(.*\)$/, '') || 'Other';

function useModel(id) {
  S.model = id;
  const old = prefs().recent || [];
  savePrefs({ model: id, recent: ['fusion', 'auto'].includes(id) ? old : [id, ...old.filter((x) => x !== id)].slice(0, 6) });
  closePop();
  drawComposer();
}
/** Uses a model right away, or asks to connect its account first and then uses it. */
function choose(x) {
  if (x.ready) { useModel(x.id); return; }
  closePop();
  connect(x.provider, { why: x.name, then: () => {
    if (S.models.some((y) => y.id === x.id && y.ready)) { useModel(x.id); return; }
    drawComposer();
    toast(`${x.name} isn't available with this account. Pick another model.`, 5000);
  } });
}
/** `from` also names the service, for lists that mix them. */
function modelLine(x, from) {
  const resting = x.waitUntil > Date.now();
  return line({ title: x.name, tip: x.model, on: S.model === x.id, off: !x.ready, run: () => choose(x), lead: from ? letter(serviceOf(x)) : null, note: from ? serviceOf(x) : null,
    end: !x.ready ? h('span.tag', 'Connect') : x.spent ? h('span.tag.wait', { title: 'Your spending limit for this month is reached' }, 'Limit reached') : resting ? h('span.tag.wait', { title: 'At its limit' }, `Back in ${waitText(x.waitUntil)}`) : from && !x.free ? h(`span.tag${x.plan ? '.plan' : ''}`, x.plan ? 'Plan' : 'Paid') : null });
}
const best = (a, b) => b.ready - a.ready || b.free - a.free || b.rank - a.rank;
const MOST = 40;
function service(p) {
  const mine = S.models.filter((x) => x.provider === p.id && x.ready).sort(best);
  const part = (title, list) => (list.length ? [h('h4', title), list.slice(0, MOST).map((x) => modelLine(x)), list.length > MOST && h('p.empty-list', `${list.length - MOST} more. Search to find them.`)] : null);
  return [part('In your plan', mine.filter((x) => x.plan)), part('Free', mine.filter((x) => x.free && !x.plan)), part('Paid per use', mine.filter((x) => !x.free && !x.plan))];
}

const SHORT = { minimal: 'Min', medium: 'Med', xhigh: 'Extra' };
/** Effort in words, for the chosen model. */
function effortBar() {
  const box = h('div.effort');
  const draw = () => {
    const all = ['auto', ...effortsNow()];
    box.replaceChildren(h('b', 'Effort'), all.length < 2 ? h('span', 'This model decides itself') : glide(h('div.seg', { role: 'group', 'aria-label': 'Effort' }, all.map((x) => h('button', { type: 'button', 'aria-pressed': String(S.effort === x), title: EFFORTS[x], onclick: () => {
      S.effort = x;
      savePrefs({ effort: x });
      drawPill();
      draw();
      box.querySelector('[aria-pressed=true]').focus();
    } }, all.length > 4 ? SHORT[x] || EFFORTS[x] : EFFORTS[x]))), 'effort'));
  };
  draw();
  return box;
}
/** Shows a new effort in the message box without closing the list that is open above it. */
function drawPill() {
  const pill = document.querySelector('.composer [title="Choose a model and effort"]');
  pill?.querySelector('em')?.remove();
  if (S.effort !== 'auto') pill?.lastElementChild.before(h('em', EFFORTS[S.effort]));
}

export function pickModel(anchor) {
  const first = (open) => {
    const ready = S.models.filter((x) => x.ready);
    const recent = [...new Set([S.model, ...(prefs().recent || [])].map((id) => ready.find((x) => x.id === id)).filter(Boolean))].slice(0, 4);
    // Nothing used yet: the strongest free one of each service.
    const good = ready.filter((x) => x.free).sort(best).filter((x, i, all) => all.findIndex((y) => y.provider === x.provider) === i).slice(0, 3);
    const services = S.providers.filter((p) => p.kind === 'chat' && ready.some((x) => x.provider === p.id));
    return [
      h('div.cards',
        card({ title: 'Fusion', note: 'Several AIs, one best answer', lead: h('img', { src: '/icon-192.png', alt: '' }), on: S.model === 'fusion', run: () => useModel('fusion') }),
        card({ title: 'Best free', note: 'One AI, switches at a limit', lead: icon('bolt'), on: S.model === 'auto', run: () => useModel('auto') })),
      recent.length ? [h('h4', 'Used lately'), recent.map((x) => modelLine(x, true))] : good.length ? [h('h4', 'Good to start with'), good.map((x) => modelLine(x, true))] : null,
      services.length ? h('h4', 'All models') : null,
      services.map((p) => deeper(p.name, null, letter(p.name), () => open(p.name, () => service(p)))),
      line({ title: 'Connect another AI', lead: h('span.mono.plain', icon('plus')), run: () => { closePop(); openSettings('models'); } }),
    ];
  };
  const find = (q) => {
    const hits = S.models.filter((x) => `${x.name} ${x.model} ${serviceOf(x)}`.toLowerCase().includes(q)).sort(best);
    return [hits.slice(0, MOST).map((x) => modelLine(x, true)), hits.length > MOST ? h('p.empty-list', `${hits.length - MOST} more. Type a bit more to find them.`) : null];
  };
  sheet(anchor, { label: 'Choose a model', first, find, foot: effortBar });
}
