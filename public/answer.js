/* What is inside an answer: the words, the files of a build and the notes to the app. Also works while it is still arriving. */
import { proposals } from './live.js';

/** Splits an answer into its words, its files and what it proposes to put on GitHub. */
export function splitBuild(text) {
  const files = [];
  const prose = text.replace(/<(file|edit)\s+path="([^"]+)"\s*>\r?\n?([\s\S]*?)(<\/\1>|$)/g, (_, kind, path, body, end) => {
    const changes = kind === 'edit' ? (body.match(/<find>/g) || []).length : undefined;
    const had = kind === 'edit' && files.find((f) => f.path === path);
    if (!had) files.push({ path, lines: body.trimEnd().split('\n').length, changes, open: !end });
    else { had.open = !end; if (had.changes !== undefined) had.changes += changes; }
    return '\n';
  }).replace(/<delete\s+path="([^"]+)"\s*\/?>/g, (_, path) => { files.push({ path, gone: true }); return '\n'; })
    .replace(/<(f(i(l(e(\s[^>]*)?)?)?)?|e(d(i(t(\s[^>]*)?)?)?)?|d(e(l(e(t(e(\s[^>]*)?)?)?)?)?)?)?$/, '');
  const { rest, list } = proposals(prose);
  return { prose: rest.trim(), files, proposed: list };
}
/** The file an answer is busy with, and what it has of it so far. */
export function beingWritten(text) {
  const m = [...text.matchAll(/<file\s+path="([^"]+)"\s*>\r?\n?/g)].at(-1);
  return m ? { path: m[1], text: text.slice(m.index + m[0].length).split('</file>')[0] } : null;
}
/** An answer as you would paste it somewhere: files without the marks around them, and of a change only the new lines. */
export const toCopy = (t) => t.replace(/<edit\s+path="[^"]+"\s*>([\s\S]*?)(<\/edit>|$)/g, (_, body) => [...body.matchAll(/<replace>\r?\n?([\s\S]*?)\r?\n?<\/replace>/g)].map((m) => m[1]).join('\n\n'))
  .replace(/<file\s+path="[^"]+"\s*>\r?\n?([\s\S]*?)\r?\n?(<\/file>|$)/g, '$1');
/** What a draft for Fusion says, without the files and notes in it. */
export const draftText = (t) => splitBuild(t).prose || 'Described a file.';
