/* A table in the chat you can work in: type in a cell, sort, add and remove rows, take it to a spreadsheet. */
import { h, icon, call, copy, toast } from './ui.js';
import { S } from './app.js';
import { openFile } from './pane.js';
import { addRow, dropRow, readTable, setCell, sortRows } from './live.js';

/** Text without the Markdown marks in it. */
export const bare = (t) => t.replace(/[*_`~]/g, '').trim();
const csv = (t) => [t.head, ...t.rows].map((r) => r.map((c) => { const x = bare(c); return /[",\n;]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; }).join(',')).join('\n');

async function asFile(b) {
  const name = bare(b.title || 'table').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 50) || 'table';
  const chat = S.chat;
  try {
    const content = csv(readTable(b.raw));
    const { path } = await call('PUT', `chats/${chat.id}/files`, { path: `${name}.csv`, content });
    if (S.chat !== chat) return;
    chat.files = [...chat.files.filter((f) => f.path !== path), { path, content }];
    openFile(path);
  } catch (e) { toast(e.message); }
}

/** `change` saves a new version of the table and draws it again, `find` gives the element with that key on the new one. */
export function fillTable(box, b, i, change, find) {
  const t = readTable(b.raw);
  const wide = t.head.length;
  const cell = (r, c) => find(`c${i}-${r}-${c}`);
  let open = null; // the cell being typed in

  const type = (td, r, c) => {
    const input = h('input', { value: t.rows[r][c], 'aria-label': `${bare(t.head[c])}, row ${r + 1}`, maxlength: 2000, style: `text-align:${td.style.textAlign}` });
    td.classList.add('typing-in');
    td.append(input);
    input.select();
    const close = (keep) => {
      if (!open) return;
      open = null;
      td.classList.remove('typing-in');
      input.remove();
      const text = input.value.trim();
      if (keep && text !== t.rows[r][c]) change(setCell(b.raw, r, c, text));
    };
    open = { td, close };
    input.addEventListener('blur', () => close(true));
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Escape') { close(false); cell(r, c)?.focus(); }
      if (e.key === 'Enter') { e.preventDefault(); close(true); (cell(r + 1, c) || cell(r, c))?.focus(); }
      if (e.key !== 'Tab') return;
      const at = r * wide + c + (e.shiftKey ? -1 : 1);
      if (at < 0 || at >= t.rows.length * wide) return;
      e.preventDefault();
      close(true);
      cell(Math.floor(at / wide), at % wide)?.click();
    });
  };

  const rows = [...box.querySelectorAll('tbody tr')];
  rows.forEach((tr, r) => {
    [...tr.children].forEach((td, c) => {
      td.tabIndex = r || c ? -1 : 0;
      td.dataset.key = `c${i}-${r}-${c}`;
      td.addEventListener('click', (e) => { if (!e.target.closest('a, input, button') && !getSelection().toString()) type(td, r, c); });
      td.addEventListener('keydown', (e) => {
        if (e.target !== td) return;
        const to = { ArrowUp: [r - 1, c], ArrowDown: [r + 1, c], ArrowLeft: [r, c - 1], ArrowRight: [r, c + 1] }[e.key];
        if (to) { e.preventDefault(); cell(...to)?.focus(); }
        if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); type(td, r, c); }
      });
    });
    if (rows.length > 1) tr.lastElementChild?.append(h('button.row-x', { type: 'button', tabindex: -1, title: 'Remove row', 'aria-label': `Remove row ${r + 1}`, onclick: () => change(dropRow(b.raw, r)) }, icon('x')));
  });
  // Clicking another cell while typing saves this one first, which draws the table again.
  box.addEventListener('pointerdown', (e) => {
    const td = e.target.closest('td');
    if (!open || !td || td === open.td) return;
    e.preventDefault();
    const { key } = td.dataset;
    open.close(true);
    setTimeout(() => find(key)?.click());
  }, true);
  box.querySelectorAll('th').forEach((th, c) => th.replaceChildren(h('button', { type: 'button', title: 'Sort', 'data-key': `h${i}-${c}`, onclick: () => change(sortRows(b.raw, c)) }, ...th.childNodes)));

  const act = (name, label, run) => h('button.icon-btn', { type: 'button', title: label, 'aria-label': label, onclick: run }, icon(name));
  return h('div.row',
    act('plus', 'Add a row', () => { const { raw, at } = addRow(b.raw); change(raw); cell(at, 0)?.click(); }),
    act('copy', 'Copy for a spreadsheet', () => copy([t.head, ...t.rows].map((r) => r.map(bare).join('\t')).join('\n'), 'Copied. Paste it in Excel or Sheets.')),
    act('table', 'Open as a file next to the chat', () => asFile(b)));
}
