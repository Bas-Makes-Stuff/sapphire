import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const PUBLIC_DIR = path.join(ROOT, 'public');
// The desktop app points this at the user's own app-data folder.
export const DATA_DIR = process.env.SAPPHIRE_DATA || path.join(ROOT, 'data');
export const IMAGE_DIR = path.join(DATA_DIR, 'images');
// Every copy is the public one, unless `npm run build:personal` made it. The public copy leaves out what is only allowed for personal use.
export const BUILD = { public: JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).personalBuild !== true };
fs.mkdirSync(IMAGE_DIR, { recursive: true });

export const OLLAMA_URL = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');

// One random secret per install. It encrypts saved API keys and sign-ins.
const secretFile = path.join(DATA_DIR, 'secret.key');
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32), { mode: 0o600, flag: 'wx' });
const SECRET = fs.readFileSync(secretFile);
if (SECRET.length !== 32) throw new Error('secret.key is damaged.');

const derive = (label) => Buffer.from(crypto.hkdfSync('sha256', SECRET, '', label, 32));
const ENC_KEY = derive('sapphire-api-keys');

export function encrypt(text, context) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', ENC_KEY, iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

export function decrypt(blob, context) {
  const b = Buffer.from(blob, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', ENC_KEY, b.subarray(0, 12)).setAAD(Buffer.from(context));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

// Small facts about this install, such as the id ChatGPT's sign-in asks for. Stored encrypted.
const setupFile = path.join(DATA_DIR, 'setup.dat');
let setup = {};
try { setup = JSON.parse(decrypt(fs.readFileSync(setupFile, 'utf8'), 'setup')); } catch { /* not set up yet */ }

export const getSetup = () => setup;
export function saveSetup(patch) {
  setup = { ...setup, ...patch };
  fs.writeFileSync(setupFile, encrypt(JSON.stringify(setup), 'setup'), { mode: 0o600 });
}

// Updates replace a personal copy with the public one. Its owner keeps what it could do: the personal copy
// leaves a mark in its own encrypted library, which no other install has.
if (!BUILD.public && !setup.own) saveSetup({ own: true });
if (setup.own) BUILD.public = false;
