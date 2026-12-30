/* Checklists and tables in an answer that stay alive. What you tick or type is written into the text of the answer
   itself, so every AI sees the newest version in the conversation. The server uses this file too. */

const TASK = /^(\s*(?:[-*+]|\d{1,9}[.)])\s+)\[([ xX~])\](\s+)(.*)$/;
const MARK = { todo: ' ', doing: '~', done: 'x' };
const stateOf = (c) => (c === ' ' ? 'todo' : c === '~' ? 'doing' : 'done');

/* ---------- checklists ---------- */

/** The steps of a checklist, in order. */
export const steps = (raw) => raw.split('\n').flatMap((l, line) => { const m = TASK.exec(l); return m ? [{ line, state: stateOf(m[2]), text: m[4].trim() }] : []; });
export function setStep(raw, n, state) {
  const lines = raw.split('\n');
  const s = steps(raw)[n];
  if (s) lines[s.line] = lines[s.line].replace(TASK, (_, a, _b, gap, text) => `${a}[${MARK[state]}]${gap}${text}`);
  return lines.join('\n');
}
export function addStep(raw, text) {
  const lines = raw.split('\n');
  const last = lines.findLast((l) => TASK.test(l) && !/^\s/.test(l)) || '- [ ] ';
  const mark = /^(\d+)([.)])/.exec(last);
  const count = lines.filter((l) => TASK.test(l) && !/^\s/.test(l)).length;
  return `${raw.trimEnd()}\n${mark ? `${count + 1}${mark[2]}` : last.trimStart()[0]} [ ] ${text.replace(/\s+/g, ' ').trim()}`;
}
export function dropStep(raw, n) {
  const s = steps(raw)[n];
  return s ? raw.split('\n').filter((_, i) => i !== s.line).join('\n') : raw;
}

/** What an AI finished so far: it writes <done step="2"/>, and a step that names files is done once they are written.
    While it is still writing, the first open step is the one it is busy with. */
export function progress(text, { live } = {}) {
  const marks = new Set([...text.matchAll(/<done\s+step="?(\d+)"?\s*\/?>/gi)].map((m) => Number(m[1])));
  const written = [...text.matchAll(/<(file|edit)\s+path="([^"]+)"\s*>[\s\S]*?<\/\1>/g)].map((m) => m[2]);
  const clean = text.replace(/[ \t]*<done\s+step="?\d+"?\s*\/?>[ \t]*(<\/done>)?\n?/gi, '').replace(/<do(n(e(\s[^>]*)?)?)?$/i, '');
  if (!marks.size && !written.length && !live) return clean;
  let n = 0;
  let busy = false;
  let inside = false; // files are left alone
  let ended = false; // only the first checklist is the plan
  return clean.split('\n').map((l) => {
    if (/^\s*<(file|edit)\s/.test(l)) inside = true;
    if (/<\/(file|edit)>/.test(l)) inside = false;
    const m = !inside && !ended && TASK.exec(l);
    if (!m) { if (n && l.trim() && !/^\s/.test(l)) ended = true; return l; }
    n++;
    const names = m[4].match(/[\w./-]+\.[a-z]{1,5}\b/gi) || [];
    const files = names.length > 0 && names.every((f) => written.some((w) => w === f || w.endsWith(`/${f}`)));
    if (marks.has(n) || files) return l.replace(TASK, '$1[x]$3$4');
    if (live && !busy && marks.size + written.length > 0 && m[2] === ' ') { busy = true; return l.replace(TASK, '$1[~]$3$4'); }
    return l;
  }).join('\n');
}

/* ---------- tables ---------- */

export const isRule = (l) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(l || '') && (l || '').includes('-');
export const cells = (l) => l.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
export function readTable(raw) {
  const [head, rule, ...rows] = raw.split('\n');
  const names = cells(head);
  return { head: names, rule, rows: rows.map((r) => { const c = cells(r); return names.map((_, i) => c[i] || ''); }) };
}
const line = (r) => `| ${r.map((c) => c.replace(/\s*\n\s*/g, ' ').trim().replace(/\|/g, '\\|')).join(' | ')} |`;
const writeTable = (t) => [line(t.head), t.rule, ...t.rows.map(line)].join('\n');

/** The number in a cell, with how it was written, so a new one can look the same. */
function numberIn(cell) {
  const m = /^([^\d-]*)(-?\d[\d.,]*)([^\d]*)$/.exec(String(cell || '').trim());
  if (!m) return null;
  let t = m[2];
  // 1,200.50 or 1.200,50 or 12,50
  const comma = /,\d{1,2}$/.test(t) || /^-?\d{1,3}(\.\d{3})+$/.test(t);
  const group = comma ? '.' : ',';
  const grouped = t.includes(group);
  if (grouped && !new RegExp(`^-?\\d{1,3}(\\${group}\\d{3})+(\\${comma ? ',' : '.'}\\d+)?$`).test(t)) return null;
  t = t.split(group).join('').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return { value: Number(t), before: m[1], after: m[3], digits: (t.split('.')[1] || '').length, comma, grouped };
}
function written(value, like, digits = like.digits) {
  let [whole, rest] = value.toFixed(digits).split('.');
  if (like.grouped) whole = whole.replace(/\B(?=(\d{3})+$)/g, like.comma ? '.' : ',');
  return `${like.before}${whole}${rest ? (like.comma ? ',' : '.') + rest : ''}${like.after}`;
}
const near = (a, b) => Math.abs(a - b) < 0.006;
const TOTAL = /^[*_\s]*(grand |sub)?(total|totaal|sum|som|gesamt|summe|totale|suma)\b/i;
const totalAt = (t) => { const last = t.rows.length - 1; return last > 0 && TOTAL.test(t.rows[last].find((c) => c) || '') ? last : -1; };
const sum = (rows, k) => rows.reduce((a, r) => a + (numberIn(r[k])?.value || 0), 0);

/** Which columns were two others multiplied, in every row. */
function products(t, rows) {
  const out = [];
  for (let p = 0; p < t.head.length; p++) {
    const own = rows.filter((r) => numberIn(r[p]));
    if (own.length < 2) continue;
    find: for (let a = 0; a < t.head.length; a++) for (let b = a + 1; b < t.head.length; b++) {
      if (a === p || b === p) continue;
      const v = own.map((r) => [numberIn(r[a]), numberIn(r[b]), numberIn(r[p])]);
      if (v.every(([x, y, z]) => x && y && near(x.value * y.value, z.value)) && v.some(([x, y]) => ![0, 1].includes(x.value) && ![0, 1].includes(y.value))) { out.push([p, a, b]); break find; }
    }
  }
  return out;
}
/** Carries a change through: a column that was two others multiplied, and a total row that was the sum, stay right. */
function follow(old, next, r, c) {
  const end = totalAt(old);
  const before = end < 0 ? old.rows : old.rows.slice(0, end);
  if (r !== undefined && (end < 0 || r !== end)) {
    for (const [p, a, b] of products(old, before)) {
      if (c !== a && c !== b) continue;
      const [x, y] = [numberIn(next.rows[r][a]), numberIn(next.rows[r][b])];
      const like = numberIn(before.find((q) => numberIn(q[p]))[p]);
      if (x && y) next.rows[r][p] = written(x.value * y.value, like, Math.max(like.digits, Math.min(2, x.digits + y.digits)));
    }
  }
  if (end >= 0 && r !== end && before.length > 1) {
    const last = next.rows.length - 1;
    for (let k = 0; k < old.head.length; k++) {
      const was = numberIn(old.rows[end][k]);
      if (!was || !near(sum(before, k), was.value)) continue;
      const digits = Math.max(was.digits, ...next.rows.slice(0, last).map((q) => Math.min(2, numberIn(q[k])?.digits || 0)));
      next.rows[last][k] = written(sum(next.rows.slice(0, last), k), was, digits);
    }
  }
  return writeTable(next);
}
const copyOf = (t) => ({ ...t, rows: t.rows.map((r) => [...r]) });
export function setCell(raw, r, c, text) {
  const old = readTable(raw);
  if (!old.rows[r] || old.rows[r][c] === undefined) return raw;
  const next = copyOf(old);
  next.rows[r][c] = text;
  return follow(old, next, r, c);
}
export function addRow(raw) {
  const t = readTable(raw);
  const end = totalAt(t);
  const at = end < 0 ? t.rows.length : end;
  t.rows.splice(at, 0, t.head.map(() => ''));
  return { raw: writeTable(t), at };
}
export function dropRow(raw, r) {
  const old = readTable(raw);
  if (old.rows.length < 2) return raw;
  const next = copyOf(old);
  next.rows.splice(r, 1);
  return r === totalAt(old) ? writeTable(next) : follow(old, next);
}
/** Sorts by a column, the other way round when it already is. A total stays at the bottom. */
export function sortRows(raw, c) {
  const t = readTable(raw);
  const end = totalAt(t);
  const last = end < 0 ? [] : t.rows.splice(end, 1);
  const bare = (x) => x.replace(/[*_`]/g, '');
  const numbers = t.rows.every((r) => !r[c] || numberIn(r[c]));
  const by = (a, b) => (numbers ? (numberIn(a[c])?.value ?? Infinity) - (numberIn(b[c])?.value ?? Infinity) || 0 : bare(a[c]).localeCompare(bare(b[c]), undefined, { numeric: true, sensitivity: 'base' }));
  const up = [...t.rows].sort(by);
  t.rows = up.every((r, i) => r === t.rows[i]) ? up.reverse() : up;
  t.rows.push(...last);
  return writeTable(t);
}

/* ---------- issues and comments for GitHub ---------- */

/** Takes proposed ones out of an answer. The one that is still being written has no end yet. */
export function proposals(text) {
  const list = [];
  const rest = text.replace(/<(issue\s+title|comment\s+number)="?([^">\n]*)"?\s*>([\s\S]*?)(<\/(?:issue|comment)>|$)/gi, (_, what, value, body, end) => { list.push({ kind: /^issue/i.test(what) ? 'issue' : 'comment', value: value.trim(), body: body.trim(), open: !end }); return '\n'; }).replace(/<(issue|comment)(\s[^>]*)?$/i, '');
  return { rest, list };
}

/* ---------- in the text ---------- */

/** Only a checklist or a table may be written this way, never other text. */
export function isBlock(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 100000) return false;
  const l = raw.split('\n');
  return (l[0].includes('|') && isRule(l[1]) && l.slice(2).every((x) => x.includes('|'))) || TASK.test(l[0]);
}
/** Replaces the nth place where a block stands in an answer, outside its files. Null when it is not there. */
export function swap(content, from, to, nth = 0) {
  const files = [...content.matchAll(/<(file|edit)\s+path="[^"]+"\s*>[\s\S]*?(<\/\1>|$)/g)].map((m) => [m.index, m.index + m[0].length]);
  for (let at = content.indexOf(from), seen = 0; at >= 0; at = content.indexOf(from, at + 1)) {
    const whole = (at === 0 || /\s/.test(content[at - 1])) && (at + from.length === content.length || content[at + from.length] === '\n' || content[at + from.length] === '\r');
    if (!whole || files.some(([a, b]) => at >= a && at < b) || seen++ < nth) continue;
    return content.slice(0, at) + to + content.slice(at + from.length);
  }
  return null;
}
