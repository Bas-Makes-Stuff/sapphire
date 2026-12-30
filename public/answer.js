/* What is inside an answer: the words, the files of a build and the notes to the app. Also works while it is still arriving. */
import { proposals } from './live.js';

/** Splits an answer into its words, its files and what it proposes to put on GitHub. */
export function splitBuild(text) {
  const files = [];
  const prose = text.replace(/<file\s+path="([^"]+)"\s*>\r?\n?([\s\S]*?)(<\/file>|$)/g, (_, path, body, end) => { files.push({ path, lines: body.trimEnd().split('\n').length, open: !end }); return '\n'; })
    .replace(/<delete\s+path="([^"]+)"\s*\/?>/g, (_, path) => { files.push({ path, gone: true }); return '\n'; }).replace(/<(f(i(l(e(\s[^>]*)?)?)?)?|d(e(l(e(t(e(\s[^>]*)?)?)?)?)?)?)?$/, '');
  const { rest, list } = proposals(prose);
  return { prose: rest.trim(), files, proposed: list };
}
/** An answer as you would paste it somewhere: files without the marks around them. */
export const toCopy = (t) => t.replace(/<file\s+path="[^"]+"\s*>\r?\n?([\s\S]*?)\r?\n?(<\/file>|$)/g, '$1');
/** What a draft for Fusion says, without the files and notes in it. */
export const draftText = (t) => splitBuild(t).prose || 'Described a file.';
