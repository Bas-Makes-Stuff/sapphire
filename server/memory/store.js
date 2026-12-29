/* Memory, part 1: storage. One list per user, shared by every AI. Knows nothing about models or prompts. */
import { all, get, run } from '../db.js';

export const CATEGORIES = ['preference', 'fact', 'project', 'constraint'];
const MOST = 300; // memories per user

export const clean = (text) => String(text || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 300);
export const words = (text) => new Set((String(text).toLowerCase().match(/[\p{L}\p{N}+#]{2,}/gu) || []).filter((w) => !COMMON.has(w)));
const COMMON = new Set('the and for with that this are was has have had not you your they them their its but from can will what when how who why which does did user is am be to of in on at my me we it an or as so do if i\'m een het van dat dit niet met voor zijn heeft hebben mijn der die das und ist ein eine mit les des est une'.split(' '));

/** How much two texts are about the same words, from 0 to 1. */
export function similar(a, b) {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return 0;
  let same = 0;
  for (const w of x) if (y.has(w)) same++;
  return same / (x.size + y.size - same);
}

export const list = (userId) => all('SELECT id, content, category, source_model, created_at, updated_at FROM memories WHERE user_id=? ORDER BY updated_at DESC, id DESC', userId);
const one = (userId, id) => get('SELECT id, content, category, source_model, created_at, updated_at FROM memories WHERE id=? AND user_id=?', id, userId);

export function update(userId, id, { content, category, source }) {
  const old = one(userId, id);
  if (!old) return null;
  const text = content === undefined ? old.content : clean(content);
  if (!text) return null;
  run('UPDATE memories SET content=?, category=?, source_model=?, updated_at=? WHERE id=?', text, CATEGORIES.includes(category) ? category : old.category, source === undefined ? old.source_model : source, Date.now(), id);
  return { ...one(userId, id), before: old.content };
}

/** Adds a memory. One that says nearly the same is updated instead, so the list has no doubles. */
export function add(userId, { content, category = 'fact', source = null }) {
  const text = clean(content);
  if (!text) return null;
  const items = list(userId);
  const twin = items.find((m) => m.content.toLowerCase() === text.toLowerCase());
  if (twin) return { ...twin, same: true };
  const near = items.find((m) => similar(m.content, text) >= 0.8);
  if (near) return update(userId, near.id, { content: text, category, source });
  for (const m of items.slice(MOST - 1)) remove(userId, m.id);
  const now = Date.now();
  const r = run('INSERT INTO memories(user_id, content, category, source_model, created_at, updated_at) VALUES(?,?,?,?,?,?)', userId, text, CATEGORIES.includes(category) ? category : 'fact', source, now, now);
  return one(userId, Number(r.lastInsertRowid));
}
export const remove = (userId, id) => run('DELETE FROM memories WHERE id=? AND user_id=?', id, userId).changes > 0;
export const clear = (userId) => run('DELETE FROM memories WHERE user_id=?', userId).changes;
