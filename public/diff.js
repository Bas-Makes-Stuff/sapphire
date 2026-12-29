/* Compares two versions of a file, line by line and then word by word inside changed lines. */

/** Shortest way from list a to list b (Myers). Gives up on very different texts, where matching lines mean little. */
function steps(a, b, most) {
  const max = Math.min(a.length + b.length, most);
  const v = new Map([[1, 0]]);
  const trail = [];
  for (let d = 0; d <= max; d++) {
    trail.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1)) ? v.get(k + 1) : v.get(k - 1) + 1;
      let y = x - k;
      while (x < a.length && y < b.length && a[x] === b[y]) { x++; y++; }
      v.set(k, x);
      if (x >= a.length && y >= b.length) return walk(trail, a.length, b.length);
    }
  }
  return null;
}
function walk(trail, x, y) {
  const out = [];
  for (let d = trail.length - 1; d >= 0; d--) {
    const v = trail[d];
    const k = x - y;
    const from = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1)) ? k + 1 : k - 1;
    const px = v.get(from) ?? 0;
    const py = px - from;
    while (x > px && y > py && x > 0 && y > 0) { x--; y--; out.push(['=', x, y]); }
    if (d > 0) { if (x === px) { y--; out.push(['+', x, y]); } else { x--; out.push(['-', x, y]); } }
  }
  return out.reverse();
}
function compare(a, b, most) {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  const mid = steps(x, y, most) || [...x.map((_, i) => ['-', i, 0]), ...y.map((_, i) => ['+', x.length, i])];
  return [...Array.from({ length: head }, (_, i) => ['=', i, i]), ...mid.map(([t, i, j]) => [t, i + head, j + head]), ...Array.from({ length: tail }, (_, i) => ['=', a.length - tail + i, b.length - tail + i])];
}

/** The parts of a changed line: [[text, changed]] for the old and the new side. */
export function words(a, b) {
  const cut = (t) => t.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) || [];
  const [x, y] = [cut(a), cut(b)];
  const ops = x.length + y.length > 600 ? null : compare(x, y, 160);
  const join = (list) => list.reduce((out, [t, c]) => { if (out.at(-1)?.[1] === c) out.at(-1)[0] += t; else out.push([t, c]); return out; }, []);
  // When hardly anything is the same, marking the whole line reads better than confetti.
  if (!ops || ops.filter(([t, i]) => t === '=' && x[i].trim()).length < Math.min(x.length, y.length) * 0.3) return [[[a, true]], [[b, true]]];
  return [join(ops.filter(([t]) => t !== '+').map(([t, i]) => [x[i], t === '-'])), join(ops.filter(([t]) => t !== '-').map(([t, , j]) => [y[j], t === '+']))];
}

/** Rows for side by side: { kind: 'same' | 'change', a: [number, text] | null, b: [number, text] | null } */
export function sideBySide(before, after) {
  const a = before === '' ? [] : before.split('\n');
  const b = after === '' ? [] : after.split('\n');
  const rows = [];
  let gone = [];
  let come = [];
  const flush = () => {
    for (let i = 0; i < Math.max(gone.length, come.length); i++) rows.push({ kind: 'change', a: gone[i] ?? null, b: come[i] ?? null });
    gone = [];
    come = [];
  };
  for (const [t, i, j] of compare(a, b, 2500)) {
    if (t === '-') gone.push([i + 1, a[i]]);
    else if (t === '+') come.push([j + 1, b[j]]);
    else { flush(); rows.push({ kind: 'same', a: [i + 1, a[i]], b: [j + 1, b[j]] }); }
  }
  flush();
  return rows;
}
export const count = (rows) => rows.reduce((n, r) => (r.kind === 'same' ? n : { added: n.added + (r.b ? 1 : 0), removed: n.removed + (r.a ? 1 : 0) }), { added: 0, removed: 0 });
