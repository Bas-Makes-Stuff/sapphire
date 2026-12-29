import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PUBLIC_DIR, encrypt } from './config.js';
import { db, all, get, run, today, transaction } from './db.js';
import { PROVIDERS, offered, openProviders, modelsFor, testKey, forgetList, forSmallJobs, openrouterUsage, openrouterImages } from './providers.js';
import * as plans from './plans.js';
import { answer, parseFiles, safePath, stripFiles, smallJob, measure, RULES } from './engine.js';
import { filesOf, filesByAge, saveFile, removeFile, versionsOf, versionOf, adopt } from './files.js';
import { historyOf, messagesOf, compact, uncompact, addUse, useOfProject } from './context.js';
import * as knowledge from './knowledge.js';
import * as skills from './skills.js';
import * as github from './github.js';
import { IMAGE_MODELS, TOOLS, makeImage, listImages, imageFile, deleteImage, addPicture, refsFrom, waysFor } from './images.js';
import { improve } from './english.js';
import { isBlock, progress, swap } from '../public/live.js';
import { pictureWish, changeWish, takePicture, paint } from './pictures.js';
import { transcribe, voiceService } from './voice.js';
import { appNow } from './guide.js';
import { zip } from './zip.js';
import * as memory from './memory/store.js';
import { learn } from './memory/extract.js';
import * as updates from './updates.js';
import { HttpError, ProviderError } from './errors.js';

const MIME = {
  html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8', xml: 'application/xml', csv: 'text/csv; charset=utf-8',
};
const mimeOf = (p) => MIME[p.split('.').pop().toLowerCase()] || 'text/plain; charset=utf-8';

const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; frame-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

/** Diagrams and components run in a sandbox of their own: no access to Sapphire, no internet. */
const viewerCsp = (o) => `sandbox allow-scripts allow-forms allow-modals allow-pointer-lock; default-src 'none'; script-src ${o}/viewer/ ${o}/vendor/ 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; frame-ancestors ${o}`;

function send(res, status, body, headers = {}) {
  const isJson = body !== undefined && !Buffer.isBuffer(body) && typeof body !== 'string';
  res.writeHead(status, {
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
    ...(isJson ? { 'Content-Type': 'application/json; charset=utf-8' } : {}), ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

async function readJson(req, max = 40e6) {
  if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Send JSON.');
  const parts = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) throw new HttpError(413, 'That is too large.');
    parts.push(c);
  }
  try { return JSON.parse(Buffer.concat(parts).toString() || '{}'); } catch { throw new HttpError(400, 'Bad request.'); }
}

/* ---------- previews of built apps ----------
   Each preview gets an unguessable address and runs in a sandbox with no access
   to Sapphire's session, chats or keys. */
const previews = new Map(); // token -> { chatId, closed, older: { path, content } }

const SHIM = `<script>(()=>{const mem=()=>{const m=new Map();return{getItem:k=>m.has(String(k))?m.get(String(k)):null,setItem:(k,v)=>{m.set(String(k),String(v))},removeItem:k=>{m.delete(String(k))},clear:()=>m.clear(),key:i=>[...m.keys()][i]??null,get length(){return m.size}}};for(const n of['localStorage','sessionStorage']){try{window[n].length}catch{Object.defineProperty(window,n,{value:mem()})}}const tell=t=>parent.postMessage({sapphirePreview:true,error:String(t).slice(0,600)},'*');addEventListener('error',e=>tell(e.message?e.message+(e.filename?' ('+e.filename.split('/').pop()+':'+e.lineno+')':''):'Could not load '+(e.target&&(e.target.src||e.target.href)||'a file').split('/').pop()),true);addEventListener('unhandledrejection',e=>tell(e.reason&&e.reason.message||e.reason))})()</script>`;

function servePreview(res, origin, token, rest) {
  const p = previews.get(token);
  const file = decodeURIComponent(rest || 'index.html') || 'index.html';
  const row = p?.older?.path === file ? p.older : p && get('SELECT content FROM files WHERE chat_id=? AND path=?', p.chatId, file);
  if (!row) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
  let body = row.content;
  if (/\.html?$/i.test(file)) body = /<head[^>]*>/i.test(body) ? body.replace(/<head[^>]*>/i, (t) => t + SHIM) : /<!doctype[^>]*>/i.test(body) ? body.replace(/<!doctype[^>]*>/i, (t) => t + SHIM) : SHIM + body;
  const own = `${origin}/preview/${token}/`;
  send(res, 200, body, {
    'Content-Type': mimeOf(file), 'Access-Control-Allow-Origin': '*',
    'Content-Security-Policy': `sandbox allow-scripts allow-forms allow-modals allow-pointer-lock; default-src ${own}${p.closed ? '' : ' https:'} data: blob: 'unsafe-inline' 'unsafe-eval'`,
  });
}

/* ---------- chats ---------- */

const MODES = ['chat', 'research', 'build'];
const chatOf = (user, id) => {
  const c = get('SELECT * FROM chats WHERE id=? AND user_id=?', Number(id), user.id);
  if (!c) throw new HttpError(404, 'Chat not found.');
  return c;
};
const projectOf = (user, id) => {
  const p = get('SELECT * FROM projects WHERE id=? AND user_id=?', Number(id), user.id);
  if (!p) throw new HttpError(404, 'Project not found.');
  return p;
};
const cut = (t, n) => { const s = stripFiles(t).replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n)}…` : s; };
/** What the AIs get to know about a project: its instructions and how its other recent chats went. */
function projectFor(chat, most) {
  const p = chat.project_id && get('SELECT * FROM projects WHERE id=?', chat.project_id);
  if (!p) return null;
  const memory = [];
  let room = most;
  if (p.remember) {
    for (const c of all('SELECT id, title FROM chats WHERE project_id=? AND id<>? ORDER BY updated DESC LIMIT 8', p.id, chat.id)) {
      const last = (role) => cut(get('SELECT content FROM messages WHERE chat_id=? AND role=? ORDER BY id DESC LIMIT 1', c.id, role)?.content || '', role === 'user' ? 300 : 800);
      const text = `Chat "${c.title}"\nUser: ${last('user')}\nAnswer: ${last('assistant')}`;
      if ((room -= text.length) < 0) break;
      memory.push(text);
    }
  }
  return { name: p.name, instructions: p.instructions, memory: memory.join('\n\n') };
}
const titleFrom = (t) => { const s = t.replace(/\s+/g, ' ').trim(); return (s.length > 52 ? `${s.slice(0, 52).replace(/\s\S*$/, '')}…` : s) || 'New chat'; };
const okImages = (list) => (Array.isArray(list) ? list : []).slice(0, 4).filter((u) => typeof u === 'string' && u.length < 9e6 && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(u));

/** What goes along with a question in this chat: the messages that fit, the summary of the rest, files, memories, the project and what it knows. */
function bagFor(user, chat, prefs, skill) {
  const full = prefs.usage === 'full';
  const messages = messagesOf(chat.id);
  const past = historyOf(chat, messages, full);
  const mine = past.history.filter((x) => x.role === 'user').map((x) => x.content);
  const now = mine.at(-1) || '';
  // A short follow-up says little by itself, so look with the question before it too.
  const look = now.length < 60 && mine.length > 1 ? `${now}\n${mine.at(-2).slice(0, 300)}` : now;
  const names = chat.project_id ? knowledge.names(chat.project_id) : [];
  return {
    messages, past, ctx: {
      mode: chat.mode, prefs, name: user.name, history: past.history, summary: chat.summary, skill, project: projectFor(chat, full ? 6000 : 2500), sources: [],
      files: chat.mode === 'build' ? filesOf(chat.id) : filesByAge(chat.id),
      memories: prefs.memory !== false && !chat.temporary ? memory.list(user.id) : [],
      knowledge: names.length ? { names, passages: now && !smallJob(now) ? knowledge.find(chat.project_id, look, full ? 16000 : 6000) : [] } : null,
    },
  };
}

/** The services as the page and the AIs see them: what they are and whether they are connected, never a key. */
function providersFor(user, models) {
  const saved = Object.fromEntries(all('SELECT provider, hint FROM keys WHERE user_id=?', user.id).map((r) => [r.provider, r.hint]));
  const used = Object.fromEntries(all('SELECT provider, count FROM usage WHERE user_id=? AND day=?', user.id, today()).map((r) => [r.provider, r.count]));
  const on = openProviders(user.id);
  return Object.entries(PROVIDERS).filter(([id, p]) => offered(id) && !p.hidden).map(([id, p]) => ({
    id, name: p.name, plan: p.plan, kind: p.kind || 'chat', note: p.note, keyUrl: p.keyUrl, app: p.app, hint: saved[id], used: used[id] || 0, known: id === 'chatgpt' && Object.hasOwn(saved, 'chatgpt-client'),
    connected: p.plan === 'open' ? on.includes(id) : id === 'ollama' ? models.some((x) => x.provider === 'ollama') : Boolean(saved[id]),
  }));
}

/* What is being learned in the background, by the answer it follows. */
const learning = new Map();
const settled = (ms) => Promise.race([Promise.allSettled(learning.values()), new Promise((r) => { setTimeout(r, ms).unref(); })]);

async function streamAnswer(user, body, res) {
  const prefs = JSON.parse(user.prefs || '{}');
  const text = String(body.text || '').trim();
  const images = okImages(body.images);
  let skill = body.skill ? skills.one(user, body.skill) : null;
  let chat = body.chatId ? chatOf(user, body.chatId) : null;
  const mode = chat ? chat.mode : MODES.includes(body.mode) ? body.mode : 'chat';
  if (!body.redo && !text && !images.length) throw new HttpError(400, 'Type a message first.');
  if (text.length > 200000) throw new HttpError(400, 'That message is too long.');
  const now = Date.now();
  if (body.redo) {
    if (!chat) throw new HttpError(400, 'Nothing to redo.');
    const last = get("SELECT id FROM messages WHERE chat_id=? AND role='user' ORDER BY id DESC LIMIT 1", chat.id);
    if (!last) throw new HttpError(400, 'Nothing to redo.');
    run('DELETE FROM messages WHERE chat_id=? AND id>?', chat.id, last.id);
  } else {
    if (!chat) {
      const temporary = body.temporary === true;
      const project = body.projectId && !temporary ? projectOf(user, body.projectId).id : null;
      const r = run('INSERT INTO chats(user_id,title,mode,created,updated,project_id,temporary) VALUES(?,?,?,?,?,?,?)', user.id, titleFrom(text || 'Picture'), mode, now, now, project, temporary ? 1 : 0);
      chat = chatOf(user, r.lastInsertRowid);
    }
    run('INSERT INTO messages(chat_id,role,content,meta,created) VALUES(?,?,?,?,?)', chat.id, 'user', text || 'Look at this picture.', JSON.stringify({ ...(images.length ? { images } : {}), ...(skill ? { skill: { id: skill.id, name: skill.name } } : {}) }), now);
  }
  if (body.redo) skill = skills.one(user, messagesOf(chat.id).findLast((x) => x.role === 'user').skill?.id);

  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  const stop = new AbortController();
  res.on('close', () => stop.abort());
  const saved = { text: '', think: '', panel: [], sources: [], model: null, stage: null, cost: 0, in: 0, out: 0 };
  const emit = (type, data) => {
    if (type === 'use') { saved.in += data.in; saved.out += data.out; return; }
    if (type === 'text') saved.text += data;
    else if (type === 'think') saved.think += data;
    else if (type === 'sources') saved.sources = data;
    else if (type === 'model') { saved.model = data; }
    else if (type === 'cost') saved.cost += data;
    else if (type === 'panel') saved.panel = data;
    else if (type === 'panelist') saved.panel = saved.panel.map((x) => (x.id === data.id ? { ...x, ...data } : x));
    else if (type === 'stage' && data.id === 'research') saved.stage = data;
    if (!res.destroyed && !res.writableEnded) res.write(`data: ${JSON.stringify({ type, data })}\n\n`);
  };
  emit('chat', { id: chat.id, title: chat.title, mode: chat.mode, project_id: chat.project_id, temporary: chat.temporary });

  // A temporary chat neither reads from memory nor writes to it.
  const remembers = prefs.memory !== false && !chat.temporary;
  if (remembers) await settled(2500);

  // A project that belongs to a repository gets its newest code first.
  const project = chat.project_id ? projectOf(user, chat.project_id) : null;
  if (project?.repo) {
    const stage = (label, done) => emit('stage', { id: 'github', label, done });
    try { if (await github.refresh(user.id, project, { signal: stop.signal, onRead: () => stage(`Reading the newest code of ${project.repo}`) })) stage(`Read the newest code of ${project.repo}`, true); } catch { stage('', true); /* then the copy from last time will do */ }
  }
  const { messages, past, ctx } = bagFor(user, chat, prefs, skill);
  const { history } = past;
  if (project?.repo && text && mode !== 'research') ctx.github = await github.forQuestion(user.id, project, text, ctx.knowledge?.passages || [], { full: prefs.usage === 'full', signal: stop.signal }).catch(() => null);

  const started = Date.now();
  const asked = history.findLast((x) => x.role === 'user');
  const problem = messages.findLast((x) => x.role === 'assistant')?.error;
  const model = String(body.model || 'fusion');
  let pictures;
  let need;
  // What a change starts from: the photo that came with the message, or the last picture in the chat.
  const canEdit = mode === 'chat' && (await waysFor(user.id, prefs.imageModel, { edit: true })).length > 0;
  const lastPicture = messages.findLast((x) => x.pictures?.length || x.images?.length);
  const startFrom = () => (asked?.images?.length ? asked.images : lastPicture?.pictures ? [lastPicture.pictures[0].id] : lastPicture?.images || []);
  const makePicture = async (wish, { paid = true, edit = false } = {}) => {
    let refs = [];
    try { if (edit) refs = refsFrom(user.id, startFrom()); } catch { /* that picture was deleted, so it is made from the description */ }
    const out = await paint({ userId: user.id, prefs, wish, asked: asked.content, paid, temporary: Boolean(chat.temporary), emit, signal: stop.signal, refs, mustEdit: refs.length > 0 && !(asked?.images?.length ? null : lastPicture?.pictures) });
    pictures = [out.picture];
    need = out.need;
    emit('model', { id: 'picture', name: out.picture.model });
    return out.notes;
  };
  // A clear request for a picture goes straight to the picture AI, with the user's own words.
  const fresh = mode === 'chat' && !asked?.images?.length ? pictureWish(asked?.content) : null;
  const changing = mode === 'chat' && !fresh && canEdit && (asked?.images?.length || messages.at(-2)?.pictures) ? changeWish(asked?.content, Boolean(asked?.images?.length)) : null;
  const wish = fresh || changing;
  let notes = [];
  let error;
  try {
    const known = wish || await modelsFor(user.id);
    const out = wish ? { notes: await makePicture(wish, { edit: Boolean(changing) }) } : await answer({
      ...ctx, canEdit, userId: user.id, model, appNow: () => appNow({ version: updates.VERSION, platform: process.platform, prefs, providers: providersFor(user, known), models: known.filter((x) => !x.tiny), mode, model, picture: IMAGE_MODELS.find((x) => x.id === prefs.imageModel)?.name, problem }), effort: body.effort, web: mode === 'research' || Boolean(body.web),
      signal: stop.signal, emit,
    });
    notes = out.notes;
    if (past.dropped && !wish) notes = [...notes, `${past.dropped} older ${past.dropped === 1 ? 'message' : 'messages'} did not fit`];
    const later = mode === 'chat' && !wish && takePicture(saved.text);
    if (later) {
      saved.text = later.text;
      notes = [...notes, ...await makePicture(later.wish, { edit: later.edit, paid: !saved.sources.length && !ctx.github })];
    }
  } catch (e) {
    if (!stop.signal.aborted) {
      if (!(e instanceof ProviderError || e instanceof HttpError)) console.error(e);
      error = e instanceof ProviderError || e instanceof HttpError ? e.message : 'Something went wrong. Try again.';
      need = e.need;
    }
  }
  // The chat may have been deleted while the answer was being written.
  if (stop.signal.aborted) saved.text = takePicture(saved.text)?.text ?? saved.text;
  addUse(chat.id, saved);
  if (get('SELECT id FROM chats WHERE id=?', chat.id) && (saved.text || !stop.signal.aborted)) {
    if (mode !== 'build' && !stop.signal.aborted) saved.text = adopt(saved.text, ctx.files);
    saved.text = progress(saved.text); // ticks the steps the AI finished
    const { files, deletes } = parseFiles(saved.text);
    const meta = {
      model: saved.model?.name, think: saved.think || undefined, sources: saved.sources.length ? saved.sources : undefined,
      panel: saved.panel.length ? saved.panel : undefined, queries: saved.stage?.queries, notes: notes.length ? notes : undefined, cost: saved.cost || undefined, error, need, pictures,
      stopped: stop.signal.aborted || undefined, ms: Date.now() - started, files: files.length ? files.map((f) => f.path) : undefined,
      tokens: saved.in ? { in: saved.in, out: saved.out } : undefined, passages: !wish && ctx.knowledge?.passages.length ? ctx.knowledge.passages.map(({ id, file, place }) => ({ id, file, place })) : undefined,
    };
    const id = transaction(() => {
      if (files.length) meta.versions = Object.fromEntries(files.map((f) => [f.path, saveFile(chat.id, f.path, f.content, saved.model?.name || 'AI')]));
      for (const p of deletes) removeFile(chat.id, p, saved.model?.name || 'AI');
      run('UPDATE chats SET updated=? WHERE id=?', Date.now(), chat.id);
      return Number(run('INSERT INTO messages(chat_id,role,content,meta,created) VALUES(?,?,?,?,?)', chat.id, 'assistant', saved.text, JSON.stringify(meta), Date.now()).lastInsertRowid);
    });
    if (remembers && !body.redo && !wish && text && !stop.signal.aborted) {
      const picked = model;
      learning.set(id, learn({ userId: user.id, message: text, source: saved.model?.name || null, models: () => (error ? [] : forSmallJobs(user.id, picked, saved.model?.id)) }).catch((e) => { console.error(e); return []; }));
      setTimeout(() => learning.delete(id), 12e4).unref();
    }
    emit('done', { id, content: saved.text, ...meta });
  } else if (pictures) for (const p of pictures) deleteImage(user.id, p.id);
  res.end();
}

/* ---------- settings ---------- */

const PREFS = {
  theme: (v) => ['dark', 'light', 'system'].includes(v), accent: (v) => ['amethyst', 'violet', 'sapphire', 'rose', 'aurora', 'ember', 'custom'].includes(v),
  color: (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v),
  size: (v) => ['small', 'normal', 'large'].includes(v), width: (v) => ['normal', 'wide'].includes(v), glow: (v) => typeof v === 'boolean',
  style: (v) => ['direct', 'balanced', 'detailed'].includes(v), instructions: (v) => typeof v === 'string' && v.length <= 4000,
  research: (v) => typeof v === 'boolean', recent: (v) => Array.isArray(v) && v.length <= 6 && v.every((x) => typeof x === 'string' && x.length < 200), fallback: (v) => typeof v === 'boolean', startMode: (v) => ['chat', 'research', 'build', 'images'].includes(v),
  panel: (v) => Array.isArray(v) && v.length <= 12 && v.every((x) => typeof x === 'string' && x.length < 200), judge: (v) => typeof v === 'string' && v.length < 200,
  model: (v) => typeof v === 'string' && v.length < 200, effort: (v) => typeof v === 'string' && v.length < 20,
  updates: (v) => typeof v === 'boolean', orPrivate: (v) => typeof v === 'boolean', orSort: (v) => ['', 'price', 'throughput'].includes(v),
  crowd: (v) => ['all', 'three'].includes(v), voice: (v) => typeof v === 'string' && v.length < 40,
  imageModel: (v) => typeof v === 'string' && v.length < 200, shape: (v) => ['square', 'wide', 'tall'].includes(v),
  memory: (v) => typeof v === 'boolean', usage: (v) => ['save', 'full'].includes(v),
  open: (v) => ['all', 'off'].includes(v), tone: (v) => ['', 'friendly', 'professional', 'blunt', 'playful', 'teacher'].includes(v),
  layout: (v) => ['auto', 'less', 'more'].includes(v), emoji: (v) => typeof v === 'boolean', lang: (v) => typeof v === 'string' && /^[\p{L} ()-]{0,40}$/u.test(v),
  job: (v) => typeof v === 'string' && v.length <= 200, about: (v) => typeof v === 'string' && v.length <= 2000,
  useName: (v) => typeof v === 'boolean', tip: (v) => typeof v === 'boolean', rules: (v) => typeof v === 'string' && v.length <= 8000, tabs: (v) => Array.isArray(v) && v.length <= 12 && v.every(Number.isSafeInteger),
  collapsed: (v) => typeof v === 'boolean', plans: (v) => typeof v === 'boolean', enterSends: (v) => typeof v === 'boolean',
};

const mergePrefs = (old, patch) => {
  const prefs = JSON.parse(old || '{}');
  for (const [k, v] of Object.entries(patch || {})) if (Object.hasOwn(PREFS, k) && PREFS[k](v)) prefs[k] = v;
  return prefs;
};
const cleanName = (v) => {
  const name = String(v || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!name) throw new HttpError(400, 'Enter a name.');
  return name;
};

/* Sapphire has one user and no login. Instead, only the app's own window may use the server:
   it gets a random key at every start, so other programs and users on this computer can't read the chats. */
const KEY = crypto.randomBytes(32);
const isKey = (t) => { const b = Buffer.from(String(t || ''), 'base64url'); return b.length === KEY.length && crypto.timingSafeEqual(b, KEY); };
const fromApp = (req) => isKey(/(?:^|;\s*)sapphire_key=([\w-]+)/.exec(req.headers.cookie || '')?.[1]);
const theUser = () => get('SELECT * FROM users ORDER BY id LIMIT 1');
const publicUser = (u) => u && { name: u.name, prefs: JSON.parse(u.prefs) };

let writing = 0; // answers being written right now
let painting = ''; // how far the picture for the Images page is

async function api(req, res, url, origin) {
  const parts = url.pathname.split('/').slice(2);
  const [a, b, c, d] = parts;
  const M = req.method;
  const route = `${M} ${a}${b ? `/${b}` : ''}`;
  const json = () => readJson(req);

  if (!fromApp(req)) throw new HttpError(401, 'Open Sapphire from its own window.');
  if (route === 'GET state') return send(res, 200, { user: publicUser(theUser()) || null, platform: process.platform, rules: RULES });
  if (route === 'POST user') {
    const body = await json();
    const name = cleanName(body.name);
    const old = theUser();
    const prefs = JSON.stringify(mergePrefs(old?.prefs, body.prefs));
    if (old) run('UPDATE users SET name=?, prefs=? WHERE id=?', name, prefs, old.id);
    else run('INSERT INTO users(name,prefs,created) VALUES(?,?,?)', name, prefs, Date.now());
    return send(res, 200, publicUser(theUser()));
  }
  const user = theUser();
  if (!user) throw new HttpError(409, 'Finish the welcome screen first.');

  if (route === 'GET update') return send(res, 200, { ...updates.status(), busy: writing > 0 });
  if (route === 'POST update/check') { await json(); updates.check(); return send(res, 200, {}); }
  if (route === 'POST update/install') {
    await json();
    if (!updates.installNow()) throw new HttpError(409, 'The update is not ready. Check again in Settings.');
    return send(res, 200, {});
  }
  if (route === 'GET models') {
    const models = (await modelsFor(user.id)).filter((x) => !x.tiny);
    const providers = providersFor(user, models);
    const has = (id) => providers.find((p) => p.id === id)?.connected;
    const pictures = [...IMAGE_MODELS, ...(has('openrouter') ? await openrouterImages() : [{ id: 'openrouter:more', name: 'More through OpenRouter', provider: 'openrouter', note: 'Nano Banana, GPT Image, FLUX and others, with credit' }])];
    return send(res, 200, { models, providers, voice: voiceService(user.id), images: pictures.map(({ id, name, provider, free, note, volunteers, edits }) => ({ id, name, provider, free, note, volunteers, edits, ready: !provider || Boolean(has(provider)) })) });
  }
  if (route === 'GET openrouter') return send(res, 200, await openrouterUsage(user.id).catch(() => ({})));
  if (a === 'keys' && b && Object.hasOwn(PROVIDERS, b) && b !== 'ollama' && PROVIDERS[b].plan !== 'open') {
    if (M === 'PUT' && PROVIDERS[b].plan !== 'plan') {
      const key = String((await json()).key || '').trim();
      if (b === 'cloudflare' && !/^[0-9a-f]{32}:.{20,}$/.test(key)) throw new HttpError(400, "That doesn't look like a Cloudflare account ID and token.");
      if (key.length < 8 || key.length > 500 || /\s/.test(key) || !/^[\x21-\x7e]+$/.test(key)) throw new HttpError(400, "That doesn't look like an API key.");
      let hint = key.slice(-4);
      try { if (b === 'github') hint = await github.whoIs(key); else await testKey(b, key); } catch (e) { throw new HttpError(400, b === 'github' && e.need ? "GitHub doesn't accept this token. Copy it again." : e instanceof ProviderError || e instanceof HttpError ? e.message : 'The key could not be checked. Try again.'); }
      run('INSERT OR REPLACE INTO keys VALUES(?,?,?,?)', user.id, b, encrypt(key, `${user.id}:${b}`), hint);
      forgetList(user.id, b);
      return send(res, 200, {});
    }
    if (M === 'DELETE' && b === 'chatgpt') { const ended = await plans.chatgptDisconnect(user.id); forgetList(user.id, b); return send(res, 200, { ended }); }
    if (M === 'DELETE') { run('DELETE FROM keys WHERE user_id=? AND provider=?', user.id, b); forgetList(user.id, b); return send(res, 200, {}); }
  }
  if (a === 'plans' && M === 'POST') {
    const body = await json();
    if (b === 'chatgpt') return send(res, 200, plans.chatgptStart(user.id, req.socket.localPort, Boolean(body.other)));
    if (b === 'chatgpt-poll') { const r = plans.pollFlow(user.id, body.flow); if (r.connected) forgetList(user.id, 'chatgpt'); return send(res, 200, r); }
    if (b === 'openrouter') return send(res, 200, plans.openrouterStart(user.id, req.socket.localPort));
    if (b === 'openrouter-poll') { const r = plans.pollFlow(user.id, body.flow); if (r.connected) forgetList(user.id, 'openrouter'); return send(res, 200, r); }
    if (b === 'claude' && offered('claudeplan')) { await plans.claudeConnect(user.id); return send(res, 200, {}); }
  }
  if (route === 'PATCH prefs') {
    const prefs = mergePrefs(user.prefs, await json());
    run('UPDATE users SET prefs=? WHERE id=?', JSON.stringify(prefs), user.id);
    return send(res, 200, prefs);
  }
  if (route === 'PATCH me') {
    const name = cleanName((await json()).name);
    run('UPDATE users SET name=? WHERE id=?', name, user.id);
    return send(res, 200, { name });
  }
  if (route === 'GET chats') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    return send(res, 200, q
      ? all(`SELECT id,title,mode,pinned,updated,project_id FROM chats c WHERE user_id=? AND temporary=0 AND (title LIKE ? ESCAPE '\\' OR EXISTS(SELECT 1 FROM messages m WHERE m.chat_id=c.id AND m.content LIKE ? ESCAPE '\\')) ORDER BY pinned DESC, updated DESC LIMIT 200`, user.id, like, like)
      : all('SELECT id,title,mode,pinned,updated,project_id FROM chats WHERE user_id=? AND temporary=0 ORDER BY pinned DESC, updated DESC LIMIT 500', user.id));
  }
  if (a === 'memory') {
    const id = Number(b);
    if (M === 'GET' && !b) return send(res, 200, memory.list(user.id));
    if (M === 'GET' && b === 'new') return send(res, 200, (await learning.get(Number(c))) || []);
    if (M === 'POST' && !b) {
      const body = await json();
      const m = memory.add(user.id, { content: body.content, category: body.category, source: null });
      if (!m) throw new HttpError(400, 'Type something to remember first.');
      return send(res, 200, m);
    }
    if (M === 'PATCH' && b) {
      const body = await json();
      if (body.content !== undefined && !memory.clean(body.content)) throw new HttpError(400, 'Type something to remember first.');
      const m = memory.update(user.id, id, { content: body.content, category: body.category });
      if (!m) throw new HttpError(404, 'That memory is already gone.');
      return send(res, 200, m);
    }
    if (M === 'DELETE' && b) { memory.remove(user.id, id); return send(res, 200, {}); }
    if (M === 'DELETE') return send(res, 200, { removed: memory.clear(user.id) });
  }
  if (a === 'skills') {
    if (M === 'GET' && !b) return send(res, 200, skills.list(user));
    if (M === 'POST' && !b) return send(res, 200, skills.save(user, null, await json(), projectOf));
    if (M === 'PATCH' && b) return send(res, 200, skills.save(user, b, await json(), projectOf));
    if (M === 'DELETE' && b) { skills.remove(user, b); return send(res, 200, {}); }
  }
  if (a === 'projects' && b && c) {
    const p = projectOf(user, b);
    if (c === 'use' && M === 'GET') return send(res, 200, useOfProject(p.id));
    if (c === 'passages' && M === 'GET') return send(res, 200, knowledge.passage(p.id, d));
    if (c === 'knowledge') {
      if (M === 'GET') return send(res, 200, d ? knowledge.one(p.id, d) : knowledge.list(p.id));
      if (M === 'DELETE' && d) { if (knowledge.one(p.id, d).name === p.repo) run("UPDATE projects SET repo='', repo_sha='' WHERE id=?", p.id); knowledge.remove(p.id, d); return send(res, 200, {}); }
      if (M === 'POST' || (M === 'PATCH' && d)) {
        const body = await readJson(req, 80e6);
        const old = d ? knowledge.one(p.id, d) : null;
        if (body.repo) {
          const stop = new AbortController();
          res.on('close', () => stop.abort());
          const mine = get("SELECT 1 FROM keys WHERE user_id=? AND provider='github'", user.id);
          if (mine && !p.repo) return send(res, 200, await github.open(user.id, body.repo, p.id, stop.signal));
          return send(res, 200, knowledge.add(p.id, mine ? await github.read(user.id, body.repo, stop.signal) : await knowledge.fromGithub(body.repo, stop.signal)));
        }
        const kind = old ? old.kind : ['pdf', 'file', 'folder', 'note'].includes(body.kind) ? body.kind : 'file';
        return send(res, 200, knowledge.add(p.id, { name: body.name, kind, files: body.files }, old?.id));
      }
    }
  }
  if (a === 'projects') {
    if (M === 'GET' && !b) return send(res, 200, all('SELECT id, name, instructions, remember, repo FROM projects WHERE user_id=? ORDER BY name COLLATE NOCASE', user.id).map((p) => ({ ...p, remember: Boolean(p.remember) })));
    const p = b ? projectOf(user, b) : null;
    if (M === 'POST' && !p) return send(res, 200, { id: Number(run('INSERT INTO projects(user_id,name,created) VALUES(?,?,?)', user.id, cleanName((await json()).name), Date.now()).lastInsertRowid) });
    if (M === 'PATCH' && p) {
      const body = await json();
      if (body.name !== undefined) run('UPDATE projects SET name=? WHERE id=?', cleanName(body.name), p.id);
      if (typeof body.instructions === 'string') run('UPDATE projects SET instructions=? WHERE id=?', body.instructions.trim().slice(0, 8000), p.id);
      if (typeof body.remember === 'boolean') run('UPDATE projects SET remember=? WHERE id=?', body.remember ? 1 : 0, p.id);
      return send(res, 200, {});
    }
    if (M === 'DELETE' && p) { run('DELETE FROM projects WHERE id=?', p.id); return send(res, 200, {}); }
  }
  if (route === 'GET github/repos') return send(res, 200, await github.repos(user.id));
  if (route === 'POST github/open') return send(res, 200, await github.open(user.id, (await json()).repo));
  if (a === 'chats' && b) {
    const chat = chatOf(user, b);
    if (c === 'github') {
      const files = filesOf(chat.id).map(({ path: p, content }) => ({ path: p, content }));
      if (M === 'GET') return send(res, 200, await github.compare(user.id, url.searchParams.get('repo'), files));
      if (M === 'POST') {
        const body = await json();
        const { repo } = body;
        const out = d === 'issue' ? await github.issue(user.id, body) : d === 'comment' ? await github.comment(user.id, body)
          : await github.save(user.id, { ...body, files: files.filter((f) => Array.isArray(body.paths) && body.paths.includes(f.path)) });
        run('UPDATE chats SET repo=? WHERE id=?', String(repo), chat.id);
        // The card in the answer remembers that it was sent.
        const m = ['issue', 'comment'].includes(d) && get('SELECT id, meta FROM messages WHERE id=? AND chat_id=?', Number(body.message), chat.id);
        if (m) { const meta = JSON.parse(m.meta); run('UPDATE messages SET meta=? WHERE id=?', JSON.stringify({ ...meta, sent: { ...meta.sent, [Number(body.n) || 0]: out } }), m.id); }
        return send(res, 200, out);
      }
    }
    if (M === 'GET' && !c) return send(res, 200, { ...chat, messages: messagesOf(chat.id), files: filesOf(chat.id) });
    if (M === 'GET' && c === 'zip') {
      const name = chat.title.replace(/[^\w -]+/g, '').trim() || 'project';
      return send(res, 200, zip(filesOf(chat.id)), { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${name}.zip"` });
    }
    if (M === 'POST' && c === 'preview') {
      const { path: file, version } = await json();
      if (previews.size > 200) previews.clear();
      const token = crypto.randomBytes(18).toString('base64url');
      for (const [t, p] of previews) if (p.chatId === chat.id) previews.delete(t);
      const older = version ? versionOf(chat.id, String(file), Number(version)) : undefined;
      previews.set(token, { chatId: chat.id, closed: chat.mode !== 'build', older: older == null ? undefined : { path: String(file), content: older } });
      return send(res, 200, { url: `/preview/${token}/${encodeURI(file || 'index.html')}` });
    }
    if (M === 'PATCH' && c === 'messages') {
      const { from, to, nth } = await json();
      const m = get("SELECT id, content FROM messages WHERE id=? AND chat_id=? AND role='assistant'", Number(d), chat.id);
      if (!m) throw new HttpError(404, 'That answer is gone.');
      const next = isBlock(from) && isBlock(to) ? swap(m.content, from, to, Number(nth) || 0) : null;
      if (next === null) throw new HttpError(409, 'That was changed in the meantime.');
      run('UPDATE messages SET content=? WHERE id=?', next, m.id);
      return send(res, 200, {});
    }
    if (M === 'GET' && c === 'versions') return send(res, 200, versionsOf(chat.id, url.searchParams.get('path') || ''));
    if (M === 'PUT' && c === 'files') {
      const { path: name, content } = await json();
      const file = safePath(name);
      if (!file || typeof content !== 'string') throw new HttpError(400, 'That file name does not work.');
      if (content.length > 2e6) throw new HttpError(413, 'That is too long.');
      return send(res, 200, { path: file, n: saveFile(chat.id, file, content, 'you') });
    }
    if (M === 'GET' && c === 'context') {
      const { past, ctx } = bagFor(user, chat, JSON.parse(user.prefs || '{}'), null);
      return send(res, 200, {
        parts: ctx.history.length ? measure(ctx) : null, size: past.size, room: past.room, dropped: past.dropped, can: past.can, summary: chat.summary, summary_to: chat.summary_to,
        sent: chat.tokens_in, got: chat.tokens_out, cost: chat.cost, project: chat.project_id ? useOfProject(chat.project_id) : null,
      });
    }
    if (M === 'POST' && c === 'compact') {
      const { model } = await json();
      const stop = new AbortController();
      res.on('close', () => stop.abort());
      return send(res, 200, await compact({ user, prefs: JSON.parse(user.prefs || '{}'), chat, messages: messagesOf(chat.id), model: String(model || 'fusion'), signal: stop.signal }));
    }
    if (M === 'DELETE' && c === 'compact') { uncompact(chat.id); return send(res, 200, {}); }
    if (M === 'PATCH') {
      const p = await json();
      if (typeof p.title === 'string' && p.title.trim()) run('UPDATE chats SET title=? WHERE id=?', p.title.trim().slice(0, 120), chat.id);
      if (p.project !== undefined) run('UPDATE chats SET project_id=? WHERE id=?', p.project === null ? null : projectOf(user, p.project).id, chat.id);
      if (typeof p.pinned === 'boolean') run('UPDATE chats SET pinned=? WHERE id=?', p.pinned ? 1 : 0, chat.id);
      return send(res, 200, {});
    }
    if (M === 'DELETE') {
      if (chat.temporary) for (const x of messagesOf(chat.id)) for (const p of x.pictures || []) deleteImage(user.id, p.id);
      run('DELETE FROM chats WHERE id=?', chat.id);
      return send(res, 200, {});
    }
  }
  if (route === 'POST ask') {
    const body = await json();
    writing++;
    try { return await streamAnswer(user, body, res); } finally { writing--; }
  }

  if (route === 'POST transcribe') {
    const { audio } = await json();
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    return send(res, 200, { text: await transcribe(user.id, audio, stop.signal) });
  }
  if (route === 'GET images/progress') return send(res, 200, { text: painting });
  if (route === 'GET images') return send(res, 200, listImages(user.id));
  if (route === 'POST images/add') { const { data, prompt } = await json(); return send(res, 200, addPicture(user.id, data, prompt)); }
  if (route === 'POST images/improve') {
    const text = String((await json()).text || '').trim().slice(0, 1500);
    if (!text) throw new HttpError(400, 'Describe the picture first.');
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    const better = await improve(user.id, text, stop.signal);
    if (!better) throw new HttpError(503, 'No free AI can do that right now. Try again shortly.');
    return send(res, 200, { text: better });
  }
  if (route === 'POST images') {
    const body = await json();
    const refs = refsFrom(user.id, (Array.isArray(body.refs) ? body.refs : []).flatMap((r) => (Number.isSafeInteger(r) ? [r] : okImages([r]))));
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    painting = '';
    return send(res, 200, await makeImage(user.id, body, stop.signal, { refs, progress: (t) => { painting = t; } }));
  }
  if (a === 'images' && b && M === 'GET' && c === 'file') {
    const f = imageFile(user.id, Number(b));
    return send(res, 200, f.bytes, { 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=31536000, immutable' });
  }
  if (a === 'images' && b && M === 'DELETE') { deleteImage(user.id, Number(b)); return send(res, 200, {}); }
  throw new HttpError(404, 'Not found.');
}

const page = (title, text) => `<!doctype html><meta charset="utf-8"><title>Sapphire</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 "Segoe UI",system-ui,sans-serif;background:linear-gradient(150deg,#1a0f33,#3a1a78 60%,#5a2bc0);color:#fff;text-align:center}img{width:84px}h1{font-size:24px;margin:18px 0 6px}p{margin:0;color:#d5c8f5}</style><main><img src="/icon-192.png" alt=""><h1>${title}</h1><p>${text}</p></main>`;

async function handle(req, res) {
  const port = req.socket.localPort;
  const host = req.headers.host;
  // Refuse other host names so a website can't reach the app through DNS tricks.
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, 'Forbidden');
  const origin = `http://${host}`;
  const url = new URL(req.url, origin);
  const p = url.pathname;
  if (p.startsWith('/preview/') && req.method === 'GET') {
    const [, , token, ...rest] = p.split('/');
    return servePreview(res, origin, token, rest.join('/'));
  }
  if (p.startsWith('/open/') && req.method === 'GET') {
    if (!isKey(p.slice(6))) return send(res, 403, 'Forbidden');
    return send(res, 302, '', { Location: '/', 'Set-Cookie': `sapphire_key=${p.slice(6)}; Path=/; HttpOnly; SameSite=Strict` });
  }
  const signIn = { '/auth/chatgpt/callback': plans.chatgptCallback, '/auth/openrouter/callback': plans.openrouterCallback }[p];
  if (signIn && req.method === 'GET') {
    const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" };
    try { await signIn(url.searchParams); return send(res, 200, page("You're signed in", 'You can close this tab and go back to Sapphire.'), headers); } catch (e) {
      return send(res, e.status || 500, page("Sign-in didn't work", e.status ? e.message : 'Go back to Sapphire and try again.'), headers);
    }
  }
  if (p.startsWith('/api/')) {
    if (req.method !== 'GET' && req.headers.origin !== origin) throw new HttpError(403, 'Blocked: this request came from somewhere else.');
    return api(req, res, url, origin);
  }
  if (req.method !== 'GET') throw new HttpError(405, 'Not allowed.');
  const file = path.join(PUBLIC_DIR, p === '/' ? 'index.html' : decodeURIComponent(p));
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
  send(res, 200, fs.readFileSync(file), { 'Content-Type': mimeOf(file), 'Content-Security-Policy': p.startsWith('/viewer/') ? viewerCsp(origin) : CSP, 'Cache-Control': 'no-cache' });
}

/** Starts the app's private server on this computer only. `open` is the address that lets the app's window in.
    The installed app passes `install`, which turns on updates. */
export function start(port = 0, { install, shrink } = {}) {
  TOOLS.shrink = shrink || null;
  if (install) updates.startUpdates({ install, auto: () => JSON.parse(theUser()?.prefs || '{}').updates !== false });
  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      if (res.headersSent) return res.end();
      if (!e.status && !res.destroyed) console.error(e); // stopped by the user is no error
      send(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong. Try again.', need: e.need });
    });
  });
  server.requestTimeout = 0;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${server.address().port}`;
      resolve({ server, port: server.address().port, url, open: `${url}/open/${KEY.toString('base64url')}` });
    });
  });
}
