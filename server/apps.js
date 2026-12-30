/* My apps: what was built, with the data each app keeps, its name and a picture of it. An app belongs to its chat. */
import { all, get, run } from './db.js';
import { HttpError } from './errors.js';

const MOST = 5.1e6; // characters an app may keep, a little more than a browser allows
const rowOf = (chatId) => get('SELECT data, name FROM apps WHERE chat_id=?', chatId);
const put = (chatId, column, value) => run(`INSERT INTO apps(chat_id,${column}) VALUES(?,?) ON CONFLICT(chat_id) DO UPDATE SET ${column}=excluded.${column}`, chatId, value);

/** What an app keeps in its localStorage. */
export const dataOf = (chatId) => JSON.parse(rowOf(chatId)?.data || '{}');
export function keepData(chatId, data) {
  const list = data && typeof data === 'object' && !Array.isArray(data) ? Object.entries(data).filter(([, v]) => typeof v === 'string') : null;
  if (!list) throw new HttpError(400, 'Bad request.');
  if (list.reduce((n, [k, v]) => n + k.length + v.length, 0) > MOST) throw new HttpError(413, 'This app wants to keep more than fits, so its newest data is not saved.');
  put(chatId, 'data', JSON.stringify(Object.fromEntries(list)));
}
export const clearData = (chatId) => run("UPDATE apps SET data='{}' WHERE chat_id=?", chatId);
export const rename = (chatId, name) => put(chatId, 'name', name);
export const used = (chatId) => put(chatId, 'used', Date.now());

const TITLE = /<title[^>]*>([^<]{1,80})<\/title>/i;
const plain = (t) => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
/** The name the user gave it, the one it gives itself, or that of the chat. */
const nameOf = (x) => x.name || plain(TITLE.exec(x.page)?.[1] || '') || x.title;

const LIST = `SELECT c.id, c.title, f.content AS page, coalesce(a.name,'') AS name, coalesce(a.used,0) AS used, coalesce(a.data,'{}')<>'{}' AS kept,
  (SELECT max(updated) FROM files WHERE chat_id=c.id) AS changed
  FROM chats c JOIN files f ON f.chat_id=c.id AND f.path='index.html' LEFT JOIN apps a ON a.chat_id=c.id WHERE c.mode='build'`;
const shown = ({ page, title, kept, ...x }) => ({ ...x, name: nameOf({ ...x, page, title }), kept: Boolean(kept) });
/** Everything the user built that runs in a window, last used first. */
export const list = (userId) => all(`${LIST} AND c.user_id=? AND c.temporary=0`, userId).map(shown).sort((a, b) => Math.max(b.used, b.changed) - Math.max(a.used, a.changed));
export function one(chatId) {
  const x = get(`${LIST} AND c.id=?`, chatId);
  if (!x) throw new HttpError(409, 'There is no app in this chat yet.');
  return shown(x);
}

let last = Promise.resolve(); // pictures are taken one after the other
/** A picture of an app, taken again after it changed. `take` opens it and gives back a JPEG. */
export function pictureOf(chatId, take) {
  const now = last.then(async () => {
    const { changed } = one(chatId);
    const old = get('SELECT picture, pictured FROM apps WHERE chat_id=?', chatId);
    if (old && old.pictured >= changed) return old.picture;
    const picture = await take().catch(() => null);
    // The chat may have been deleted in the meantime.
    if (get('SELECT 1 FROM chats WHERE id=?', chatId)) { put(chatId, 'picture', picture); put(chatId, 'pictured', changed); }
    return picture;
  });
  last = now.catch(() => {});
  return now;
}
