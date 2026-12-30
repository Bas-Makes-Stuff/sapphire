/* The web pages behind an answer. */
import { h, icon, call, toast, dropDialog } from './ui.js';

export function readLabel(sources) {
  const many = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
  if (!sources?.length) return 'Nothing useful found online';
  const opened = sources.filter((s) => s.read).length;
  return opened ? `Read ${many(opened, 'page')}` : `Found ${many(sources.length, 'source')}`;
}

const day = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

/** Shows what Sapphire read on a page, so a claim can be checked without searching for it. */
export async function showSource(chat, m, n) {
  try {
    const s = await call('GET', `chats/${chat.id}/sources/${m.id}?n=${n}`);
    const about = [s.site, s.date && `page of ${day(s.date)}`, `${s.read ? 'opened' : 'found'} ${day(s.day)}`].filter(Boolean).join(', ');
    const d = h('dialog.sheet-form', { onclick: (e) => { if (e.target === d) d.close(); } }, h('div.passage',
      h('header', h('div', h('h2', s.title), h('p.hint', about)), h('button.icon-btn', { type: 'button', 'aria-label': 'Close', onclick: () => d.close() }, icon('x'))),
      s.text && h('pre', s.text),
      h('div.row.end', h('a.btn.main', { href: s.url, target: '_blank', rel: 'noreferrer' }, icon('open'), 'Open the page'))));
    d.addEventListener('close', () => dropDialog(d));
    document.body.append(d);
    d.showModal();
  } catch (e) { toast(e.message); }
}
