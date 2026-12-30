/* Pictures made by Sapphire before 2.0. Nothing makes new ones, but they still show in the chats they are in. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { IMAGE_DIR } from './config.js';
import { all, get, run } from './db.js';
import { HttpError } from './errors.js';

function sniff(b) {
  const start = b.subarray(0, 4).toString('latin1');
  if (b[0] === 0xff && b[1] === 0xd8) return ['image/jpeg', 'jpg'];
  if (start === '\x89PNG') return ['image/png', 'png'];
  if (start === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return ['image/webp', 'webp'];
  throw new HttpError(400, "That isn't a picture.");
}
/** Writes a picture from a backup to its own file and gives back what to store about it. */
export function savePicture(bytes) {
  const [mime, ext] = sniff(bytes);
  const file = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(IMAGE_DIR, file), bytes);
  return { file, mime };
}
export const dropPicture = (file) => fs.rmSync(path.join(IMAGE_DIR, file), { force: true });
export const pictureUrl = (id) => `/api/images/${id}/file`;

export function imageFile(userId, id) {
  const r = get('SELECT * FROM images WHERE id=? AND user_id=?', id, userId);
  if (!r) throw new HttpError(404, 'Picture not found.');
  return { mime: r.mime, bytes: fs.readFileSync(path.join(IMAGE_DIR, r.file)) };
}
export function deleteImage(userId, id) {
  const r = get('SELECT * FROM images WHERE id=? AND user_id=?', id, userId);
  if (!r) return;
  run('DELETE FROM images WHERE id=?', id);
  dropPicture(r.file);
}
// Pictures from temporary chats never outlive the time Sapphire was open.
for (const r of all('SELECT id, user_id FROM images WHERE temporary=1')) deleteImage(r.user_id, r.id);
