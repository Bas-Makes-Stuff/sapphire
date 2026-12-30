/* What Build and Deep research want to know before they start: one or two questions with answers to click. */
import { h, icon } from './ui.js';
import { S, submit } from './app.js';

export function questionCard(m) {
  const picks = m.picks ||= m.questions.map(() => '');
  const build = S.chat.mode === 'build';
  const send = () => submit(false, picks.some((x) => x.trim()) ? m.questions.flatMap((x, i) => (picks[i].trim() ? [`${x.question} ${picks[i].trim()}`] : [])).join('\n') : build ? 'You choose, and build it.' : 'You choose, and start.');
  return h('div.asks', m.questions.map((x, i) => {
    const own = h('input.input', { value: x.answers.includes(picks[i]) ? '' : picks[i], placeholder: 'Something else', 'aria-label': `${x.question} Something else`, maxlength: 300 });
    const buttons = x.answers.map((a) => h('button.btn.small', { type: 'button', 'aria-pressed': String(picks[i] === a), onclick: () => { picks[i] = picks[i] === a ? '' : a; own.value = ''; sync(); } }, a));
    const sync = () => buttons.forEach((b, k) => b.setAttribute('aria-pressed', String(picks[i] === x.answers[k])));
    own.addEventListener('input', () => { picks[i] = own.value; sync(); });
    own.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send(); } });
    return h('div', { role: 'group', 'aria-label': x.question }, h('b', x.question), h('div.row', buttons, own));
  }), h('div.row.asks-foot', h('small', 'Skip a question and I choose.'), h('button.btn.main', { type: 'button', onclick: send }, icon(build ? 'build' : 'research'), build ? 'Build it' : 'Start')));
}
