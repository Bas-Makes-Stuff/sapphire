/* One line from Sapph the first time a page is opened. It never comes back after that. */
import { h, icon } from './ui.js';
import { sapph } from './sapph.js';
import { prefs, savePrefs } from './app.js';

const TIPS = {
  project: 'Drop files here and every AI in this project can use them.',
  research: 'A report takes a few minutes. You can go on in another chat while it is made.',
  build: 'I open every app and fix what breaks before you get it. After that, point at anything in it to change it.',
  temporary: 'Close the tab and this chat is gone, also for memory.',
};

let now = null; // the tip on this page, which may be drawn more than once
export const endTip = () => { now = null; };

/** The tip of a page, or nothing when it was shown before. */
export function tip(id) {
  if (!TIPS[id] || prefs().sapph === false) return null;
  const seen = prefs().tips || [];
  if (now !== id) {
    if (seen.includes(id)) return null;
    now = id;
    savePrefs({ tips: [...seen, id] });
  }
  const el = h('p.tip', sapph(), h('span', TIPS[id]), h('button.icon-btn', { type: 'button', 'aria-label': 'Hide this tip', title: 'Hide', onclick: () => { now = null; el.remove(); } }, icon('x')));
  return el;
}
