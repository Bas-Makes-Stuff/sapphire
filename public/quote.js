/* "Ask about this": a small button at a piece of an answer that was selected. */
import { h, icon } from './ui.js';

const LONGEST = 1500;

export function quoting(use) {
  let button = null;
  const gone = () => { button?.remove(); button = null; };
  const look = () => {
    gone();
    const s = getSelection();
    if (!s.rangeCount || s.isCollapsed) return;
    const inside = (n) => (n.nodeType === 1 ? n : n.parentElement)?.closest('.msg.ai .md');
    const text = s.toString().trim().replace(/\n{2,}/g, '\n');
    if (text.length < 2 || !inside(s.anchorNode) || inside(s.anchorNode) !== inside(s.focusNode)) return;
    const r = s.getRangeAt(0).getBoundingClientRect();
    if (!r.width && !r.height) return;
    button = h('button.btn.small.ask-this', { type: 'button', onpointerdown: (e) => e.preventDefault(), onclick: () => { gone(); getSelection().removeAllRanges(); use(text.length > LONGEST ? `${text.slice(0, LONGEST)}…` : text); } }, icon('quote'), 'Ask about this');
    document.body.append(button);
    const w = button.offsetWidth;
    button.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8))}px`;
    button.style.top = `${r.top > 56 ? r.top - button.offsetHeight - 8 : Math.min(r.bottom + 8, innerHeight - 44)}px`;
  };
  // The selection is only final a moment after the mouse or key is let go.
  addEventListener('pointerup', (e) => { if (!button?.contains(e.target)) setTimeout(look); });
  addEventListener('keyup', (e) => { if (e.shiftKey || e.key === 'Shift') setTimeout(look); });
  addEventListener('pointerdown', (e) => { if (button && !button.contains(e.target)) gone(); }, true);
  addEventListener('scroll', gone, true);
  addEventListener('resize', gone);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' || !e.shiftKey) gone(); });
}
