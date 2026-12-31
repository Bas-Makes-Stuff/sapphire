/* The files of a chat: apps from Build, and documents, diagrams, drawings, tables, pages and components from any chat.
   Every change is kept as a version, whoever made it. */
import { all, get, run } from './db.js';

const KEEP = 50; // versions per file

export const filesOf = (chatId) => all('SELECT path, content FROM files WHERE chat_id=? ORDER BY path', chatId);
/** The same files, last changed first. */
export const filesByAge = (chatId) => all('SELECT path, content FROM files WHERE chat_id=? ORDER BY updated DESC, path', chatId);

const lastOf = (chatId, path) => get('SELECT n, content FROM versions WHERE chat_id=? AND path=? ORDER BY n DESC LIMIT 1', chatId, path);
function addVersion(chatId, path, content, by) {
  const n = (lastOf(chatId, path)?.n || 0) + 1;
  run('INSERT INTO versions(chat_id,path,n,content,made_by,created) VALUES(?,?,?,?,?,?)', chatId, path, n, content, by, Date.now());
  run('DELETE FROM versions WHERE chat_id=? AND path=? AND n<=?', chatId, path, n - KEEP);
  return n;
}
/** Saves a file and returns the number of its newest version. The same content again makes no new version. */
export function saveFile(chatId, path, content, by) {
  if (get('SELECT content FROM files WHERE chat_id=? AND path=?', chatId, path)?.content === content) return lastOf(chatId, path)?.n || addVersion(chatId, path, content, by);
  run('INSERT OR REPLACE INTO files VALUES(?,?,?,?)', chatId, path, content, Date.now());
  return addVersion(chatId, path, content, by);
}
export function removeFile(chatId, path, by) {
  if (run('DELETE FROM files WHERE chat_id=? AND path=?', chatId, path).changes) addVersion(chatId, path, null, by);
}
/** Did an AI change files after this moment? */
export const madeSince = (chatId, time) => Boolean(get("SELECT 1 FROM versions WHERE chat_id=? AND created>? AND made_by<>'you' LIMIT 1", chatId, time));
/** The files as they were at a moment, last changed first. */
export const filesAt = (chatId, time) => all(`SELECT v.path, v.content FROM versions v JOIN (SELECT path, max(n) AS n FROM versions WHERE chat_id=? AND created<=? GROUP BY path) l ON l.path=v.path AND l.n=v.n
  WHERE v.chat_id=? AND v.content IS NOT NULL ORDER BY v.created DESC, v.path`, chatId, time, chatId);
/** Puts the files back to how they were at a moment, except those in `skip`. Newer versions stay, so this can be undone too. */
export function backTo(chatId, time, skip = []) {
  const then = new Map(filesAt(chatId, time).map((f) => [f.path, f.content]));
  for (const { path, first } of all('SELECT path, min(n) AS first FROM versions WHERE chat_id=? GROUP BY path', chatId)) {
    if (skip.includes(path)) continue;
    // A file whose oldest versions were cleared away stays as it is.
    if (then.has(path)) saveFile(chatId, path, then.get(path), 'you'); else if (first === 1 || get('SELECT 1 FROM versions WHERE chat_id=? AND path=? AND created<=?', chatId, path, time)) removeFile(chatId, path, 'you');
  }
}
export const versionsOf = (chatId, path) => all('SELECT n, content, made_by AS by, created FROM versions WHERE chat_id=? AND path=? ORDER BY n', chatId, path).map((v) => ({ ...v, gone: v.content === null, content: v.content ?? '' }));
export const versionOf = (chatId, path, n) => get('SELECT content FROM versions WHERE chat_id=? AND path=? AND n=?', chatId, path, n)?.content;

/* ---------- blocks that should have been a file ---------- */

const EXT = { mermaid: 'mmd', mmd: 'mmd', svg: 'svg', xml: 'svg', html: 'html', jsx: 'jsx', tsx: 'tsx', csv: 'csv', tsv: 'tsv', markdown: 'md', md: 'md' };
const lines = (t) => t.split('\n').length;
/** Only things to look at or keep. A few lines of example code stay in the chat. */
const WORTH = {
  mmd: (t) => /^\s*(---|%%|flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|journey|gantt|pie|quadrantChart|requirementDiagram|gitGraph|C4|mindmap|timeline|sankey|xychart|block|packet|kanban|architecture)/.test(t),
  svg: (t) => /<svg[\s>][\s\S]*<\/svg>\s*$/i.test(t),
  html: (t) => /<(!doctype html|html)[\s>]/i.test(t) && /<\/html>\s*$/i.test(t),
  jsx: (t) => /^\s*export\s+default\b/m.test(t) && lines(t) > 7, tsx: (t) => /^\s*export\s+default\b/m.test(t) && lines(t) > 7,
  csv: (t) => lines(t) > 3, tsv: (t) => lines(t) > 3,
  // A document with code in it ends at the wrong fence, so leave that one alone.
  md: (t) => lines(t) > 11 && ((t.match(/^\s*(```|~~~)/gm) || []).length % 2 === 0),
};
const slug = (t) => (t || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
const nameFor = (ext, t) => ({
  md: () => slug(/^#\s+(.+)$/m.exec(t)?.[1]) || 'document', html: () => slug(/<title>([^<]+)</i.exec(t)?.[1]) || 'page',
  jsx: () => /export\s+default\s+(?:function|class)\s+(\w+)/.exec(t)?.[1] || 'component', tsx: () => /export\s+default\s+(?:function|class)\s+(\w+)/.exec(t)?.[1] || 'component',
  mmd: () => slug(/^\s*title:?\s+(.+)$/m.exec(t)?.[1]) || 'diagram', svg: () => slug(/<title>([^<]+)</i.exec(t)?.[1]) || 'drawing',
}[ext]?.() || 'data');
/** How much of the smaller text is also in the other one, by line. */
function alike(a, b) {
  const set = (t) => new Set(t.split('\n').map((l) => l.trim()).filter(Boolean));
  const [x, y] = [set(a), set(b)].sort((p, q) => p.size - q.size);
  return x.size ? [...x].filter((l) => y.has(l)).length / x.size : 0;
}

/** Turns code blocks with a whole diagram, drawing, page, table or document into files. A changed copy of a file that is already there becomes its next version. */
export function adopt(text, files) {
  const known = new Map(files.map((f) => [f.path, f.content]));
  return text.split(/(<file\s+path="[^"]+"\s*>[\s\S]*?(?:<\/file>|$))/g).map((part, i) => {
    if (i % 2) return part;
    return part.replace(/^(```+|~~~+)[ \t]*([\w+#.-]+)[^\n]*\n([\s\S]*?)\n\1[ \t]*$/gm, (all, _f, lang, body) => {
      const ext = EXT[lang.toLowerCase()];
      if (!ext || !WORTH[ext](body)) return all;
      let path = [...known].filter(([p]) => p.endsWith(`.${ext}`)).map(([p, t]) => [p, alike(t, body)]).sort((a, b) => b[1] - a[1]).find(([, much]) => much >= 0.4)?.[0];
      if (!path) {
        const base = nameFor(ext, body);
        for (let n = 1; !path || known.has(path); n++) path = `${base}${n > 1 ? `-${n}` : ''}.${ext}`;
      }
      known.set(path, body);
      return `<file path="${path}">\n${body}\n</file>`;
    });
  }).join('');
}
