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
CREATE TABLE IF NOT EXISTS memories(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL, category TEXT NOT NULL CHECK(category IN ('preference', 'fact', 'project', 'constraint')),
  source_model TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS memories_user ON memories(user_id, updated_at);
CREATE INDEX IF NOT EXISTS chats_user ON chats(user_id, updated);
CREATE INDEX IF NOT EXISTS messages_chat ON messages(chat_id);
CREATE INDEX IF NOT EXISTS images_user ON images(user_id, created);
`);
// Libraries made before 1.1 have no projects yet. Deleting a project keeps its chats.
if (!db.prepare('PRAGMA table_info(chats)').all().some((c) => c.name === 'project_id')) db.exec('ALTER TABLE chats ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL');
db.exec('CREATE INDEX IF NOT EXISTS chats_project ON chats(project_id)');
// Since 1.2: temporary chats. They never outlive the time Sapphire was open.
if (!db.prepare('PRAGMA table_info(chats)').all().some((c) => c.name === 'temporary')) db.exec('ALTER TABLE chats ADD COLUMN temporary INTEGER NOT NULL DEFAULT 0');
db.exec('DELETE FROM chats WHERE temporary=1');
// Since 1.4: pictures made in a temporary chat, removed by images.js.
if (!db.prepare('PRAGMA table_info(images)').all().some((c) => c.name === 'temporary')) db.exec('ALTER TABLE images ADD COLUMN temporary INTEGER NOT NULL DEFAULT 0');

const cache = new Map();
const prep = (sql) => {
  if (!cache.has(sql)) cache.set(sql, db.prepare(sql));
  return cache.get(sql);
};
export const get = (sql, ...a) => prep(sql).get(...a);
export const all = (sql, ...a) => prep(sql).all(...a);
export const run = (sql, ...a) => prep(sql).run(...a);

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const countUse = (userId, provider) =>
  run('INSERT INTO usage VALUES(?,?,?,1) ON CONFLICT(user_id,day,provider) DO UPDATE SET count=count+1', userId, today(), provider);
