/* Sapph shows the four places that matter, in the app itself. */
import { h, dropDialog, still } from './ui.js';
import { sapphOrGem } from './sapph.js';
import { goHome } from './app.js';

const STOPS = [
  ['.composer', 'Ask me here', 'Type anything, or press the microphone and talk. With the paperclip you add photos and files.', 'calm'],
  ['[data-tour=model]', 'Choose who answers', 'Fusion asks three AIs and makes one answer out of them. You can also pick one AI yourself.', 'calm'],
  ['[data-tour=research]', 'Research', 'This is off until you switch it on. Then I open and read the live web first, and show where it came from.', 'calm'],
  ['[data-tour=build]', 'Build something', 'Describe an app or a game. It gets built, tested and fixed right next to the chat, and I wait there with you.', 'happy'],
];

export function startTour() {
  goHome('chat');
  const hole = h('div.tour-hole', { 'aria-hidden': 'true' });
  const card = h('div.tour-card', { role: 'document' });
  const d = h('dialog.tour', { 'aria-label': 'Tour' }, hole, card);
  let at = 0;
  const place = () => {
    const target = document.querySelector(STOPS[at][0]);
    if (!target) { d.close(); return; }
    const r = target.getBoundingClientRect();
    const gap = 8;
    Object.assign(hole.style, { left: `${r.left - gap}px`, top: `${r.top - gap}px`, width: `${r.width + 2 * gap}px`, height: `${r.height + 2 * gap}px` });
    const [w, tall] = [card.offsetWidth, card.offsetHeight];
    const below = r.bottom + 22 + tall < innerHeight;
    Object.assign(card.style, { left: `${Math.max(16, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 16))}px`, top: `${below ? r.bottom + 22 : Math.max(16, r.top - tall - 22)}px` });
  };
  const go = (n) => {
    if (n >= STOPS.length) { d.close(); return; }
    at = n;
    const [, title, text, mood] = STOPS[n];
    const last = n === STOPS.length - 1;
    const next = h('button.btn.small.main', { type: 'button', onclick: () => go(n + 1) }, last ? 'Start' : 'Next');
    card.replaceChildren(sapphOrGem(mood), h('div', h('h2', title), h('p', text), h('div.row', h('small', `${n + 1} of ${STOPS.length}`), last ? null : h('button.btn.small.bare', { type: 'button', onclick: () => d.close() }, 'Skip'), n ? h('button.btn.small', { type: 'button', onclick: () => go(n - 1) }, 'Back') : null, next)));
    place();
    next.focus({ focusVisible: false });
  };
  addEventListener('resize', place);
  d.addEventListener('close', () => { removeEventListener('resize', place); dropDialog(d); document.querySelector('.composer textarea')?.focus(); });
  document.body.append(d);
  d.showModal();
  // The page moves into place first.
  setTimeout(() => go(0), still() ? 0 : 480);
}
