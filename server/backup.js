/* Everything the user made in one file, for example to move to a new computer: chats with their files and apps with
   their data, projects with what they know, memory, pictures from older versions and settings. Never keys or sign-ins, and no temporary chats.
   The file is a packed list with one thing on every line, so a big library never has to fit in memory at once. */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { IMAGE_DIR } from './config.js';
import { db, get, run, transaction } from './db.js';
import { HttpError } from './errors.js';
import { safePath } from './build.js';
import { keepData } from './apps.js';
import { dropPicture, pictureUrl, savePicture } from './pictures.js';
import { putPassage } from './knowledge.js';
import { CATEGORIES, clean } from './memory/store.js';
import { mergePrefs } from './prefs.js';

const FORMAT = 1;
const rows = (sql, ...a) => db.prepare(sql).iterate(...a);
// These belong to one computer: which tabs are open, and whether the makers of the free AIs may learn from the user.
const LOCAL = ['tabs', 'open', 'collapsed', 'quick'];

function* everything(user, version) {
  const prefs = JSON.parse(user.prefs);
  for (const k of LOCAL) delete prefs[k];
  yield { is: 'sapphire', format: FORMAT, version, made: Date.now(), name: user.name, prefs };
  const kept = 'SELECT id FROM chats WHERE user_id=? AND temporary=0';
  const mine = 'SELECT id FROM projects WHERE user_id=?';
  const parts = {
    project: 'SELECT id, name, instructions, remember, repo, repo_sha, created FROM projects WHERE user_id=?',
    knowledge: `SELECT id, project_id, name, kind, files, chars, body, created FROM knowledge WHERE project_id IN (${mine})`,
    passage: `SELECT p.id, p.knowledge_id, p.file, p.place, p.text FROM passages p JOIN knowledge k ON k.id=p.knowledge_id WHERE k.project_id IN (${mine}) ORDER BY p.id`,
    memory: 'SELECT content, category, source_model, created_at, updated_at FROM memories WHERE user_id=?',
    image: 'SELECT id, prompt, model, file, created FROM images WHERE user_id=? AND temporary=0 ORDER BY id',
    chat: 'SELECT id, project_id, title, mode, pinned, summary, summary_to, tokens_in, tokens_out, cost, repo, created, updated FROM chats WHERE user_id=? AND temporary=0',
    message: `SELECT id, chat_id, role, content, meta, created FROM messages WHERE chat_id IN (${kept}) ORDER BY id`,
    file: `SELECT chat_id, path, content, updated FROM files WHERE chat_id IN (${kept})`,
    version: `SELECT chat_id, path, n, content, made_by, created FROM versions WHERE chat_id IN (${kept})`,
    app: `SELECT chat_id, data, name, used FROM apps WHERE chat_id IN (${kept})`,
  };
  for (const [is, sql] of Object.entries(parts)) {
    for (const row of rows(sql, user.id)) {
      if (is !== 'image') { yield { is, ...row }; continue; }
      const { file, ...rest } = row;
      try { rest.data = fs.readFileSync(path.join(IMAGE_DIR, file)).toString('base64'); } catch { continue; } // the file itself is gone
      yield { is, ...rest };
    }
  }
  yield { is: 'end' };
}

/** Writes the backup to `to`, a little at a time. */
export const write = (user, version, to) => pipeline(Readable.from((function* lines() { for (const x of everything(user, version)) yield `${JSON.stringify(x)}\n`; }())), zlib.createGzip(), to);

const BROKEN = () => new HttpError(400, "This isn't a complete Sapphire backup, so nothing was changed.");

/** Puts a backup next to what is already here. Things that are here already are left as they are, so doing it twice does no harm. */
export async function restore(from, theUser) {
  const found = {};
  const saved = []; // picture files written so far
  let head;
  let whole = false;
  try {
    const gunzip = zlib.createGunzip();
    const reading = pipeline(from, gunzip);
    reading.catch(() => {}); // the loop below ends early then, and so finds no end
    for await (const line of createInterface({ input: gunzip, crlfDelay: Infinity })) {
      const { is, ...x } = JSON.parse(line);
      if (!head) { if (is !== 'sapphire' || !(x.format <= FORMAT)) throw BROKEN(); head = x; continue; }
      if (is === 'end') { whole = true; continue; }
      if (is === 'image') { Object.assign(x, savePicture(Buffer.from(String(x.data), 'base64'))); delete x.data; saved.push(x.file); }
      (found[is] ||= []).push(x);
    }
    await reading;
    if (!whole) throw BROKEN();
    return transaction(() => putBack(head, found, theUser));
  } catch (e) {
    for (const f of saved) dropPicture(f);
    throw e.status ? e : BROKEN();
  }
}

const str = (v, most = 1e7) => String(v ?? '').slice(0, most);
const num = (v) => (Number.isFinite(v) ? v : 0);

function putBack(head, found, theUser) {
  if (!theUser()) run('INSERT INTO users(name,prefs,created) VALUES(?,?,?)', str(head.name, 60) || 'Me', '{}', Date.now());
  const user = theUser();
  const settings = { ...head.prefs };
  for (const k of LOCAL) delete settings[k];
  run('UPDATE users SET prefs=? WHERE id=?', JSON.stringify(mergePrefs(user.prefs, settings)), user.id);

  const ids = { project: new Map(), knowledge: new Map(), passage: new Map(), image: new Map(), chat: new Map(), message: new Map() };
  const added = { project: 0, memory: 0, image: 0, chat: 0 };
  /** Adds a thing unless `twin` finds the same one here already. Returns true when it is new. */
  const put = (is, x, twin, insert) => {
    const old = twin && get(...twin);
    const id = old ? old.id : Number(run(...insert).lastInsertRowid);
    ids[is]?.set(x.id, id);
    if (!old && is in added) added[is]++;
    return !old;
  };
  const of = (is) => found[is] || [];

  for (const x of of('project')) {
    put('project', x, ['SELECT id FROM projects WHERE user_id=? AND created=?', user.id, num(x.created)],
      ['INSERT INTO projects(user_id,name,instructions,remember,repo,repo_sha,created) VALUES(?,?,?,?,?,?,?)', user.id, str(x.name, 60) || 'Project', str(x.instructions, 8000), x.remember ? 1 : 0, str(x.repo, 200), str(x.repo_sha, 100), num(x.created)]);
  }
  const fresh = new Map(); // what a project knows and is new here, by its old number
  for (const x of of('knowledge')) {
    const project = ids.project.get(x.project_id);
    if (!project) continue;
    if (put('knowledge', x, ['SELECT id FROM knowledge WHERE project_id=? AND created=? AND name=?', project, num(x.created), str(x.name)],
      ['INSERT INTO knowledge(project_id,name,kind,files,chars,body,created) VALUES(?,?,?,?,?,?,?)', project, str(x.name, 120), str(x.kind, 20), num(x.files), num(x.chars), x.body == null ? null : str(x.body), num(x.created)])) fresh.set(x.id, str(x.name, 120));
  }
  for (const x of of('passage')) if (fresh.has(x.knowledge_id)) ids.passage.set(x.id, putPassage(ids.knowledge.get(x.knowledge_id), fresh.get(x.knowledge_id), { file: str(x.file, 300), place: str(x.place, 200), text: str(x.text) }));
  for (const x of of('memory')) {
    const text = clean(x.content);
    if (text) put('memory', x, ['SELECT id FROM memories WHERE user_id=? AND content=? COLLATE NOCASE', user.id, text], ['INSERT INTO memories(user_id,content,category,source_model,created_at,updated_at) VALUES(?,?,?,?,?,?)', user.id, text, CATEGORIES.includes(x.category) ? x.category : 'fact', x.source_model == null ? null : str(x.source_model, 200), num(x.created_at), num(x.updated_at)]);
  }
  for (const x of of('image')) {
    if (!put('image', x, ['SELECT id FROM images WHERE user_id=? AND created=? AND prompt=?', user.id, num(x.created), str(x.prompt)],
      ['INSERT INTO images(user_id,prompt,model,file,mime,created) VALUES(?,?,?,?,?,?)', user.id, str(x.prompt, 1500), str(x.model, 200), x.file, x.mime, num(x.created)])) dropPicture(x.file);
  }
  const chats = new Set(); // the new ones
  for (const x of of('chat')) {
    if (put('chat', x, ['SELECT id FROM chats WHERE user_id=? AND created=?', user.id, num(x.created)],
      ['INSERT INTO chats(user_id,project_id,title,mode,pinned,summary,tokens_in,tokens_out,cost,repo,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', user.id, ids.project.get(x.project_id) ?? null, str(x.title, 120) || 'Chat', ['chat', 'research', 'build'].includes(x.mode) ? x.mode : 'chat', x.pinned ? 1 : 0, str(x.summary), num(x.tokens_in), num(x.tokens_out), num(x.cost), str(x.repo, 200), num(x.created), num(x.updated)])) chats.add(x.id);
  }
  for (const x of of('message')) {
    if (!chats.has(x.chat_id) || !['user', 'assistant', 'old'].includes(x.role)) continue;
    put('message', x, null, ['INSERT INTO messages(chat_id,role,content,meta,created) VALUES(?,?,?,?,?)', ids.chat.get(x.chat_id), x.role, str(x.content), JSON.stringify(rewire(JSON.parse(x.meta), ids)), num(x.created)]);
  }
  for (const x of of('chat')) if (chats.has(x.id) && x.summary_to) run('UPDATE chats SET summary_to=? WHERE id=?', x.summary_to < 0 ? -1 : ids.message.get(x.summary_to) ?? 0, ids.chat.get(x.id));
  for (const x of of('file')) if (chats.has(x.chat_id) && safePath(x.path)) run('INSERT OR REPLACE INTO files VALUES(?,?,?,?)', ids.chat.get(x.chat_id), safePath(x.path), str(x.content), num(x.updated));
  for (const x of of('version')) if (chats.has(x.chat_id) && safePath(x.path)) run('INSERT OR REPLACE INTO versions VALUES(?,?,?,?,?,?)', ids.chat.get(x.chat_id), safePath(x.path), num(x.n), x.content === null ? null : str(x.content), str(x.made_by, 200), num(x.created));
  for (const x of of('app')) if (chats.has(x.chat_id)) { keepData(ids.chat.get(x.chat_id), JSON.parse(str(x.data) || '{}')); run('UPDATE apps SET name=?, used=? WHERE chat_id=?', str(x.name, 60), num(x.used), ids.chat.get(x.chat_id)); }
  return added;
}

/** Everything has a new number here, so what a message points to has to change along. */
function rewire(meta, ids) {
  if (meta.pictures) meta.pictures = meta.pictures.filter((p) => ids.image.has(p.id)).map((p) => ({ ...p, id: ids.image.get(p.id), url: pictureUrl(ids.image.get(p.id)) }));
  if (meta.passages) meta.passages = meta.passages.filter((p) => ids.passage.has(p.id)).map((p) => ({ ...p, id: ids.passage.get(p.id) }));
  return meta;
}
