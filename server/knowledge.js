/* What a project knows: PDFs, files, folders, repositories and notes. They are cut into passages, and only the
   passages that fit a question go along with it. Finding them happens on this computer, without an AI. */
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { all, get, run, transaction } from './db.js';
import { HttpError } from './errors.js';
import { MAX_FILE, isSecret, worthReading } from '../public/readable.js';

const MAX_PROJECT = 20e6;
const PASSAGE = 1400;

/* ---------- cutting ---------- */

const CODE = /\.(m?[jt]sx?|c[jt]s|vue|svelte|astro|py|rb|php|java|kts?|scala|swift|mm?|h|hpp|hh|c|cc|cpp|cs|fs|go|rs|zig|dart|lua|r|jl|exs?|erl|hs|clj|sql|sh|bash|ps1|css|scss|less|html?|xml|json|ya?ml|toml|tf)$/i;

/** Passages of about a page part, cut at empty lines where possible. */
export function cutUp(path, text) {
  const out = [];
  const code = CODE.test(path);
  const pages = text.includes('\f') ? text.split('\f') : [text];
  pages.forEach((page, p) => {
    let buf = [];
    let size = 0;
    let from = 1;
    let heading = '';
    let under = '';
    const put = (line) => {
      const body = buf.join('\n').trim();
      if (body) out.push({ place: pages.length > 1 ? `page ${p + 1}` : code ? (line > from ? `lines ${from}-${line}` : `line ${from}`) : under, text: body });
      buf = [];
      size = 0;
      from = line + 1;
      under = heading;
    };
    const lines = page.replace(/\r/g, '').split('\n').flatMap((l) => (l.length > PASSAGE ? l.match(new RegExp(`[\\s\\S]{1,${PASSAGE - 200}}(?:\\s|$)|[\\s\\S]{1,${PASSAGE - 200}}`, 'g')) : [l]));
    lines.forEach((l, i) => {
      const h = !code && /^#{1,6}\s+(.+)/.exec(l)?.[1]?.trim().slice(0, 80);
      if (h) { if (size > PASSAGE * 0.3) put(i); heading = h; if (!size) under = h; }
      if (size + l.length > PASSAGE || (!l.trim() && size > PASSAGE * 0.65)) put(i);
      buf.push(l);
      size += l.length + 1;
    });
    put(lines.length);
  });
  return out;
}

/* ---------- finding ---------- */

/** Makes text easy to find: parts of codeNames count as words, and so does every Chinese, Japanese or Korean character. */
const fold = (t) => t.replace(/\b[a-zA-Z]+(?:[A-Z][a-z0-9]+)+\b/g, (w) => `${w} ${w.replace(/([a-z0-9])([A-Z])/g, '$1 $2')}`).replace(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g, ' $& ');
const STOP = new Set(('a an and are as at be but by can could did do does for from had has have how i if in into is it its me my no not of on or our so some than that the their them then there these they this to was we were what when where which who why will with would you your please tell show give explain about '
  + 'de het een en van in is dat die dit te op voor met zijn aan er ook als bij om naar wat wie waar hoe waarom welke kan kun je jij ik mij mijn we wij ze zij niet geen wel maar dan der den heb heeft hebben wordt worden staat '
  + 'das ein eine und ist ich du sie es nicht mit auf für von zu wie was wo le la les un une des est et que qui dans pour sur el los las una es y por con del').split(' '));
/** The words that matter in a question. `more` means other endings count too: "contracts" finds "contract", "offerte" finds "offertes". */
export function terms(text, most = 28) {
  const words = [...new Set((fold(String(text)).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => !STOP.has(w) && (w.length > 1 || /[\d\u3040-\u9fff\uac00-\ud7af]/.test(w))))].slice(0, most);
  return words.map((w) => ({ word: w.length > 6 ? w.slice(0, -2) : w.length > 4 ? w.slice(0, -1) : w, more: w.length > 3 }));
}
export const searchWords = (text) => terms(text).map(({ word, more }) => `"${word}"${more ? '*' : ''}`).join(' OR ');
export const BROAD = /\b(summar\w*|overview|recap|whole|entire|everything|samenvat\w*|overzicht|hele|alles|zusammenfass\w*|überblick|résum\w*|resum\w*)\b|\bvat\b.*\bsamen\b|\b(what|waar)\b.{0,40}\b(about|over)\b/i;
const FIELDS = 'p.id, p.file, p.place, p.text, k.id AS kid, k.name';
const plainName = (n) => n.split('/').pop().replace(/\.\w+$/, '').toLowerCase();

/** The passages that fit a question, at most `room` characters together. */
export function find(projectId, question, room) {
  const known = all('SELECT id, name, chars FROM knowledge WHERE project_id=? ORDER BY created DESC, id DESC', projectId);
  if (!known.length) return [];
  const everything = known.reduce((n, k) => n + k.chars, 0);
  const pack = (rows, each = Infinity) => {
    const out = [];
    const count = {};
    let left = room;
    for (const r of rows) {
      const from = `${r.kid} ${r.file}`;
      if ((count[from] || 0) >= each || r.text.length > left) continue;
      count[from] = (count[from] || 0) + 1;
      left -= r.text.length;
      out.push({ id: r.id, kid: r.kid, file: r.file || r.name, place: r.place, text: r.text });
    }
    return out;
  };
  if (everything <= room) return pack(all(`SELECT ${FIELDS} FROM passages p JOIN knowledge k ON k.id=p.knowledge_id WHERE k.project_id=? ORDER BY k.id, p.id`, projectId));

  const asked = question.toLowerCase();
  const named = known.filter((k) => plainName(k.name).length > 3 && asked.includes(plainName(k.name)));
  const words = searchWords(question);
  let rows = words ? all(`SELECT ${FIELDS}, bm25(passage_words) AS score FROM passage_words JOIN passages p ON p.id=passage_words.rowid JOIN knowledge k ON k.id=p.knowledge_id
    WHERE passage_words MATCH ? AND k.project_id=? ORDER BY score LIMIT 60`, words, projectId) : [];
  if (BROAD.test(question) && (named.length || known.length === 1 || !rows.length)) {
    // A question about all of it: pieces from the start to the end instead of the best matches.
    const of = named[0] || known[0];
    const ids = all('SELECT id FROM passages WHERE knowledge_id=? ORDER BY id', of.id).map((x) => x.id);
    const many = Math.max(3, Math.floor(room / (of.chars / ids.length)));
    const pick = ids.length <= many ? ids : Array.from({ length: many }, (_, i) => ids[Math.round((i * (ids.length - 1)) / (many - 1))]);
    return pack([...new Set(pick)].map((id) => get(`SELECT ${FIELDS} FROM passages p JOIN knowledge k ON k.id=p.knowledge_id WHERE p.id=?`, id)));
  }
  // Weak matches only cost room. bm25 is lower for a better match.
  const best = rows[0]?.score || 0;
  rows = rows.filter((r) => r.score <= best * 0.35);
  if (named.length) rows.sort((a, b) => named.some((k) => k.id === b.kid) - named.some((k) => k.id === a.kid) || a.score - b.score);
  return pack(rows, 4);
}

/* ---------- keeping ---------- */

export const list = (projectId) => all('SELECT id, name, kind, files, chars, created FROM knowledge WHERE project_id=? ORDER BY name COLLATE NOCASE', projectId);
export const names = (projectId) => list(projectId).map((k) => `${k.name}${k.files > 1 ? ` (${k.files} files)` : ''}`);
export const one = (projectId, id) => { const k = get('SELECT * FROM knowledge WHERE id=? AND project_id=?', Number(id), projectId); if (!k) throw new HttpError(404, 'That is already gone.'); return k; };
export const remove = (projectId, id) => run('DELETE FROM knowledge WHERE id=? AND project_id=?', Number(id), projectId);
export const passage = (projectId, id) => { const p = get(`SELECT ${FIELDS} FROM passages p JOIN knowledge k ON k.id=p.knowledge_id WHERE p.id=? AND k.project_id=?`, Number(id), projectId); if (!p) throw new HttpError(404, 'This was removed from the project.'); return { file: p.file || p.name, place: p.place, text: p.text }; };

const tidy = (t) => String(t ?? '').replace(/\0/g, '').replace(/[ \t]+$/gm, '').replace(/\n{4,}/g, '\n\n\n');
const isBinary = (t) => t.slice(0, 4000).includes('\0') || (t.slice(0, 4000).match(/\ufffd/g) || []).length > 40;

/** Keeps one passage and makes its words easy to find. Gives back its number. */
export function putPassage(id, label, { file, place, text }) {
  const row = Number(run('INSERT INTO passages(knowledge_id,file,place,text) VALUES(?,?,?,?)', id, file, place, text).lastInsertRowid);
  run('INSERT INTO passage_words(rowid,body) VALUES(?,?)', row, fold(`${file || label} ${place}\n${text}`));
  return row;
}

/** Adds one thing to a project. `replace` puts it in the place of an older one, for a note that was changed. */
export function add(projectId, { name, kind, files }, replace) {
  const label = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!label) throw new HttpError(400, 'Give it a name.');
  const clean = (Array.isArray(files) ? files : []).slice(0, 4000).map((f) => ({ path: String(f?.path || '').slice(0, 300), text: String(f?.text ?? '') }))
    .filter((f) => !isSecret(f.path) && f.text.length <= MAX_FILE && !isBinary(f.text)).map((f) => ({ ...f, text: tidy(f.text) })).filter((f) => f.text.trim());
  if (!clean.length) throw new HttpError(400, kind === 'pdf' ? 'There is no text in this PDF. A scan is a picture, and Sapphire can only read text.' : kind === 'note' ? 'Type something first.' : 'Nothing to read in there.');
  const chars = clean.reduce((n, f) => n + f.text.length, 0);
  const have = get('SELECT coalesce(sum(chars),0) AS n FROM knowledge WHERE project_id=? AND id<>?', projectId, replace || 0).n;
  if (have + chars > MAX_PROJECT) throw new HttpError(413, 'That is more than one project can hold, about 20 MB of text. Pick a smaller part.');
  return transaction(() => {
    if (replace) run('DELETE FROM knowledge WHERE id=? AND project_id=?', replace, projectId);
    const id = Number(run('INSERT INTO knowledge(project_id,name,kind,files,chars,body,created) VALUES(?,?,?,?,?,?,?)', projectId, label, kind, clean.length, chars, kind === 'note' ? clean[0].text : null, Date.now()).lastInsertRowid);
    const single = clean.length === 1 && !['folder', 'repo'].includes(kind);
    for (const f of clean) {
      for (const p of cutUp(f.path || label, f.text)) putPassage(id, label, { file: single ? '' : f.path, ...p });
    }
    return { id, name: label, kind, files: clean.length, chars };
  });
}

/* ---------- public repositories ---------- */

const GITHUB = { url: 'https://codeload.github.com' };
const gunzip = promisify(zlib.gunzip);

function* untar(tar) {
  let long = '';
  for (let at = 0; at + 512 <= tar.length;) {
    const field = (from, to) => { const b = tar.subarray(at + from, at + to); const end = b.indexOf(0); return b.toString('utf8', 0, end < 0 ? b.length : end); };
    const name = field(0, 100);
    if (!name) return;
    const size = parseInt(field(124, 136).trim(), 8) || 0;
    const type = field(156, 157);
    const folder = field(257, 262) === 'ustar' ? field(345, 500) : '';
    const body = tar.subarray(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
    if (type === 'x') { long = /\d+ path=(.*)\n/.exec(body.toString('utf8'))?.[1] || ''; continue; }
    if (type === '0' || type === '') yield { path: (long || (folder ? `${folder}/${name}` : name)).replace(/^[^/]+\//, ''), body };
    long = '';
  }
}

/** Reads a public repository from its GitHub address. */
export async function fromGithub(address, signal) {
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/?#]+)[^?#]*)?\/?(?:[?#].*)?$/i.exec(String(address || '').trim());
  if (!m) throw new HttpError(400, "That doesn't look like a repository on GitHub. Use its address, like https://github.com/name/project.");
  const [, owner, repo, branch] = m;
  let res;
  try { res = await fetch(`${GITHUB.url}/${owner}/${repo}/tar.gz/${branch ? encodeURIComponent(decodeURIComponent(branch)) : 'HEAD'}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(120e3)].filter(Boolean)) }); } catch { throw new HttpError(502, "Couldn't reach GitHub. Check your internet connection."); }
  if (res.status === 404) throw new HttpError(404, "GitHub can't find that repository. Is it private? Connect GitHub in Settings > Connectors first.");
  if (!res.ok) throw new HttpError(502, `GitHub answered with error ${res.status}. Try again later.`);
  return { name: `${owner}/${repo}`, kind: 'repo', files: await unpack(res) };
}
/** The readable files in a packed repository. */
export async function unpack(res) {
  const parts = [];
  let size = 0;
  for await (const c of res.body) {
    if ((size += c.length) > 80e6) throw new HttpError(413, 'This repository is too big. Add the folder you need from your computer instead.');
    parts.push(c);
  }
  let tar;
  try { tar = await gunzip(Buffer.concat(parts), { maxOutputLength: 400e6 }); } catch { throw new HttpError(413, 'This repository is too big. Add the folder you need from your computer instead.'); }
  const files = [];
  for (const { path, body } of untar(tar)) if (worthReading(path, body.length)) files.push({ path, text: body.toString('utf8') });
  return files;
}
