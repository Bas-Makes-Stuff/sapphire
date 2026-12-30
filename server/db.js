import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from './config.js';

export const db = new DatabaseSync(path.join(DATA_DIR, 'sapphire.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, prefs TEXT NOT NULL DEFAULT '{}', created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS keys(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider TEXT NOT NULL, blob TEXT NOT NULL,
  hint TEXT NOT NULL, PRIMARY KEY(user_id, provider));
CREATE TABLE IF NOT EXISTS chats(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'chat', pinned INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS projects(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, instructions TEXT NOT NULL DEFAULT '', remember INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY, chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  role TEXT NOT NULL, content TEXT NOT NULL, meta TEXT NOT NULL DEFAULT '{}', created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS files(
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE, path TEXT NOT NULL, content TEXT NOT NULL,
  updated INTEGER NOT NULL, PRIMARY KEY(chat_id, path));
CREATE TABLE IF NOT EXISTS images(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prompt TEXT NOT NULL, model TEXT NOT NULL, width INTEGER, height INTEGER,
  file TEXT NOT NULL, mime TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS usage(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, provider TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id, day, provider));
CREATE TABLE IF NOT EXISTS spending(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, month TEXT NOT NULL, provider TEXT NOT NULL,
  cost REAL NOT NULL, guessed REAL NOT NULL, PRIMARY KEY(user_id, month, provider));
CREATE TABLE IF NOT EXISTS memories(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL, category TEXT NOT NULL CHECK(category IN ('preference', 'fact', 'project', 'constraint')),
  source_model TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS memories_user ON memories(user_id, updated_at);
CREATE INDEX IF NOT EXISTS chats_user ON chats(user_id, updated);
CREATE INDEX IF NOT EXISTS messages_chat ON messages(chat_id);
CREATE INDEX IF NOT EXISTS images_user ON images(user_id, created);
`);
const has = (table, column) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
// Libraries made before 1.1 have no projects yet. Deleting a project keeps its chats.
if (!has('chats', 'project_id')) db.exec('ALTER TABLE chats ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL');
db.exec('CREATE INDEX IF NOT EXISTS chats_project ON chats(project_id)');
// Since 1.2: temporary chats. They never outlive the time Sapphire was open.
if (!has('chats', 'temporary')) db.exec('ALTER TABLE chats ADD COLUMN temporary INTEGER NOT NULL DEFAULT 0');
db.exec('DELETE FROM chats WHERE temporary=1');
// Pictures were made from 1.0 to 1.6. They still show in old chats. Those of temporary chats are removed by pictures.js.
if (!has('images', 'temporary')) db.exec('ALTER TABLE images ADD COLUMN temporary INTEGER NOT NULL DEFAULT 0');

/* Since 1.5: every version of a file, the summary of a compacted chat, how much text a chat took, and what a project knows. */
if (!has('versions', 'n')) {
  db.exec(`CREATE TABLE versions(
    chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE, path TEXT NOT NULL, n INTEGER NOT NULL, content TEXT,
    made_by TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, PRIMARY KEY(chat_id, path, n));
    INSERT INTO versions SELECT chat_id, path, 1, content, '', updated FROM files;`);
}
for (const [name, type] of [['summary', "TEXT NOT NULL DEFAULT ''"], ['summary_to', 'INTEGER NOT NULL DEFAULT 0'], ['tokens_in', 'INTEGER NOT NULL DEFAULT 0'], ['tokens_out', 'INTEGER NOT NULL DEFAULT 0'], ['cost', 'REAL NOT NULL DEFAULT 0']]) {
  if (!has('chats', name)) db.exec(`ALTER TABLE chats ADD COLUMN ${name} ${type}`);
}
for (const c of ['repo', 'repo_sha']) if (!has('projects', c)) db.exec(`ALTER TABLE projects ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`);
if (!has('chats', 'repo')) db.exec("ALTER TABLE chats ADD COLUMN repo TEXT NOT NULL DEFAULT ''");
db.exec(`
CREATE TABLE IF NOT EXISTS knowledge(
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, kind TEXT NOT NULL,
  files INTEGER NOT NULL, chars INTEGER NOT NULL, body TEXT, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS passages(
  id INTEGER PRIMARY KEY AUTOINCREMENT, knowledge_id INTEGER NOT NULL REFERENCES knowledge(id) ON DELETE CASCADE,
  file TEXT NOT NULL, place TEXT NOT NULL, text TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS knowledge_project ON knowledge(project_id);
CREATE INDEX IF NOT EXISTS passages_knowledge ON passages(knowledge_id);
CREATE VIRTUAL TABLE IF NOT EXISTS passage_words USING fts5(body, content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER IF NOT EXISTS passages_gone AFTER DELETE ON passages BEGIN DELETE FROM passage_words WHERE rowid=old.id; END;
`);
/* Since 2.0: the model lists of last time, so the app never waits for them at the start. */
db.exec(`CREATE TABLE IF NOT EXISTS lists(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider TEXT NOT NULL, items TEXT NOT NULL, PRIMARY KEY(user_id, provider))`);
/* Also since 2.0: no more picture making, so its settings and key go. A table with the user's old skills stays as it was, unused. */
db.exec(`
DELETE FROM keys WHERE provider='cloudflare';
UPDATE users SET prefs=json_set(prefs, '$.startMode', 'chat') WHERE json_extract(prefs, '$.startMode')='images';
UPDATE users SET prefs=json_remove(prefs, '$.imageModel', '$.shape') WHERE json_extract(prefs, '$.imageModel') IS NOT NULL OR json_extract(prefs, '$.shape') IS NOT NULL;
`);

/* Since 2.1: what the apps from Build keep, what they are called, and a picture of each. */
db.exec(`CREATE TABLE IF NOT EXISTS apps(
  chat_id INTEGER PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE, data TEXT NOT NULL DEFAULT '{}', name TEXT NOT NULL DEFAULT '',
  picture BLOB, pictured INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0)`);

export function transaction(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

const cache = new Map();
const prep = (sql) => {
  if (!cache.has(sql)) cache.set(sql, db.prepare(sql));
  return cache.get(sql);
};
export const get = (sql, ...a) => prep(sql).get(...a);
export const all = (sql, ...a) => prep(sql).all(...a);
export const run = (sql, ...a) => prep(sql).run(...a);

/** The saved settings of a user. */
export const prefsOf = (userId) => JSON.parse(get('SELECT prefs FROM users WHERE id=?', userId)?.prefs || '{}');

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const countUse = (userId, provider) =>
  run('INSERT INTO usage VALUES(?,?,?,1) ON CONFLICT(user_id,day,provider) DO UPDATE SET count=count+1', userId, today(), provider);
