import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PUBLIC_DIR, encrypt } from './config.js';
import { all, get, run, today, transaction } from './db.js';
import { PROVIDERS, buildRank, offered, openProviders, modelsFor, testKey, forgetList, forSmallJobs, openrouterUsage } from './providers.js';
import * as plans from './plans.js';
import { answer, measure, RULES } from './engine.js';
import { realCites } from './research.js';
import { applyAnswer, difference, parseFiles, safePath, settle, stripFiles } from './build.js';
import { smallJob } from './job.js';
import { filesOf, filesByAge, filesAt, madeSince, backTo, saveFile, removeFile, versionsOf, versionOf, adopt } from './files.js';
import { historyOf, messagesOf, compact, uncompact, tidy, tidied, addUse, useOfProject } from './context.js';
import { okDocs, pickDocs } from './docs.js';
import * as knowledge from './knowledge.js';
import * as github from './github.js';
import { isBlock, progress, swap } from '../public/live.js';
import { imageFile, deleteImage } from './pictures.js';
import { transcribe, voiceService } from './voice.js';
import { appNow } from './guide.js';
import { zip } from './zip.js';
import * as memory from './memory/store.js';
import { learn } from './memory/extract.js';
import * as updates from './updates.js';
import * as backup from './backup.js';
import * as apps from './apps.js';
import { mergePrefs } from './prefs.js';
import { spending, limitNote } from './spend.js';
import { HttpError, ProviderError } from './errors.js';

const MIME = {
  html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8', xml: 'application/xml', csv: 'text/csv; charset=utf-8', woff2: 'font/woff2',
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

/** Stops the work when the page that asked for it goes away or cancels. */
function untilClosed(res) {
  const stop = new AbortController();
  res.on('close', () => stop.abort());
  return stop.signal;
}
/** Answers with a stream of events. Gives back the way to send one. */
function eventsTo(res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  return (type, data) => { if (!res.destroyed && !res.writableEnded) res.write(`data: ${JSON.stringify({ type, data })}\n\n`); };
}
/** What the user reads when something fails. An error nobody expected also goes to the log. */
function told(e) {
  if (e instanceof ProviderError || e instanceof HttpError) return e.message;
  console.error(e);
  return 'Something went wrong. Try again.';
}

/* ---------- previews of built apps ----------
   Each preview gets an unguessable address and runs in a sandbox with no access
   to Sapphire's session, chats or keys. */
const previews = new Map(); // token -> { chatId, closed, older: { path, content }, files, store, missing }
const drafts = new Map(); // chat -> the files of an app that is still being tested

/* What every page in the preview starts with. It gives the app a storage of its own, which Sapphire keeps in its library,
   tells about mistakes, and lets the user point at a part of the app. */
const shim = (store) => `<script>(()=>{const tell=d=>parent.postMessage({sapphirePreview:true,...d},'*');const mem=(first,changed)=>{const m=new Map(Object.entries(first));return{getItem:k=>m.has(String(k))?m.get(String(k)):null,setItem:(k,v)=>{k=String(k);v=String(v);let n=k.length+v.length;for(const[a,b]of m)if(a!==k)n+=a.length+b.length;if(n>5e6)throw new DOMException('The storage of this app is full.','QuotaExceededError');m.set(k,v);changed(m)},removeItem:k=>{m.delete(String(k));changed(m)},clear:()=>{m.clear();changed(m)},key:i=>[...m.keys()][i]??null,get length(){return m.size}}};let t;const keep=m=>{clearTimeout(t);t=setTimeout(()=>tell({store:Object.fromEntries(m)}),60)};const saved=${JSON.stringify(store || {}).replace(/</g, '\\u003c')};for(const n of['localStorage','sessionStorage']){try{window[n].length}catch{Object.defineProperty(window,n,{value:n==='localStorage'?mem(saved,keep):mem({},()=>{})})}}const wrong=t=>tell({error:String(t).slice(0,600)});addEventListener('error',e=>wrong(e.message?e.message+(e.filename?' ('+e.filename.split('/').pop()+':'+e.lineno+')':''):'Could not load '+(e.target&&(e.target.src||e.target.href)||'a file').split('/').pop()),true);addEventListener('unhandledrejection',e=>wrong(e.reason&&e.reason.message||e.reason));${POINT}})()</script>`;

/** Pointing at a part of the app: it gets a frame under the mouse, and a click tells which one it was instead of using it. */
const POINT = `
let frame, on = false, last;
const stop = () => { on = false; frame?.remove(); frame = null; document.documentElement.style.cursor = ''; };
const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + [...e.classList].slice(0, 2).map((c) => '.' + c).join('');
addEventListener('message', (e) => {
  if (e.source !== parent || e.data?.sapphirePoint === undefined) return;
  if (!e.data.sapphirePoint) { stop(); return; }
  on = true;
  document.documentElement.style.cursor = 'crosshair';
  if (frame) return;
  frame = document.createElement('div');
  frame.style.cssText = 'all:initial;position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #2b6be0;background:rgb(43 107 224/.16);border-radius:6px;display:none';
  document.documentElement.append(frame);
});
addEventListener('mousemove', (e) => {
  if (!on) return;
  last = document.elementFromPoint(e.clientX, e.clientY);
  if (!last) return;
  const r = last.getBoundingClientRect();
  Object.assign(frame.style, { display: 'block', left: r.left - 2 + 'px', top: r.top - 2 + 'px', width: r.width + 'px', height: r.height + 'px' });
}, true);
for (const n of ['pointerdown', 'pointerup', 'mousedown', 'mouseup']) addEventListener(n, (e) => { if (on) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
addEventListener('click', (e) => {
  if (!on) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const x = last || e.target;
  const up = [];
  stop();
  for (let p = x; p && p !== document.documentElement && up.length < 4; p = p.parentElement) up.unshift(name(p));
  tell({ point: { at: up.join(' > '), text: (x.innerText || x.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ').slice(0, 60), html: x.outerHTML.slice(0, 700) } });
}, true);
addEventListener('keydown', (e) => { if (on && e.key === 'Escape') { stop(); tell({ point: null }); } }, true);
`;

function servePreview(res, origin, token, rest) {
  const p = previews.get(token);
  const file = decodeURIComponent(rest || 'index.html') || 'index.html';
  const row = p?.older?.path === file ? p.older : p?.files ? p.files.has(file) && { content: p.files.get(file) } : p && get('SELECT content FROM files WHERE chat_id=? AND path=?', p.chatId, file);
  if (!row) { p?.missing?.add(file); return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' }); }
  const SHIM = shim(p.store);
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
/** Removes the old pictures in a chat, or only those after one message. */
const dropPictures = (user, chat, after = 0) => { for (const m of messagesOf(chat.id, true)) if (m.id > after) for (const p of m.pictures || []) deleteImage(user.id, p.id); };
const titleFrom = (t) => { const s = t.replace(/\s+/g, ' ').trim().replace(/^\p{Ll}/u, (c) => c.toUpperCase()); return (s.length > 52 ? `${s.slice(0, 52).replace(/\s\S*$/, '')}…` : s) || 'New chat'; };
const okImages = (list) => (Array.isArray(list) ? list : []).slice(0, 4).filter((u) => typeof u === 'string' && u.length < 9e6 && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(u));

/** What goes along with a question in this chat: the messages that fit, the summary of the rest, files, memories, the project and what it knows. */
function bagFor(user, chat, prefs, { upTo, files } = {}) {
  const full = prefs.usage === 'full';
  const messages = messagesOf(chat.id).filter((x) => !upTo || x.id <= upTo);
  const past = historyOf(chat, messages, full);
  const mine = past.history.filter((x) => x.role === 'user').map((x) => x.content);
  const now = mine.at(-1) || '';
  // A short follow-up says little by itself, so look with the question before it too.
  const look = now.length < 60 && mine.length > 1 ? `${now}\n${mine.at(-2).slice(0, 300)}` : now;
  const names = chat.project_id ? knowledge.names(chat.project_id) : [];
  // In a research chat the pages of the last report stay at hand for questions about it.
  const report = chat.mode === 'research' && messages.findLast((x) => x.read && x.sources);
  const earlier = report && report.sources.length <= 40 ? { day: new Date(report.created).toDateString(), sources: report.sources.map((s, i) => ({ ...s, text: (report.read[i] || '').slice(0, 1200) })) } : undefined;
  if (report && !earlier) for (const x of past.history) if (x.role === 'assistant') x.content = realCites(x.content, 0);
  return {
    messages, past, ctx: {
      mode: chat.mode, prefs, name: user.name, history: past.history, summary: chat.summary, project: projectFor(chat, full ? 6000 : 2500), sources: [], earlier,
      files: files || (chat.mode === 'build' ? filesOf(chat.id) : filesByAge(chat.id)), docs: pickDocs(messages, look, full ? 120000 : 24000),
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
  return Object.entries(PROVIDERS).filter(([id]) => offered(id)).map(([id, p]) => ({
    id, name: p.name, plan: p.plan, kind: p.kind || 'chat', note: p.note, keyUrl: p.keyUrl, app: p.app, hint: saved[id], used: used[id] || 0, known: id === 'chatgpt' && Object.hasOwn(saved, 'chatgpt-client'),
    connected: p.plan === 'open' ? on.includes(id) : id === 'ollama' ? models.some((x) => x.provider === 'ollama') : Boolean(saved[id]),
  }));
}

/** Puts one of the drafts Fusion got in the place of the combined answer, or the combined answer back. */
function keepAnswer(chat, m, id) {
  const { fused = m.content, kept: _, ...meta } = JSON.parse(m.meta);
  const draft = id && meta.panel?.find((x) => x.id === id)?.text;
  // Drafts for a build are plans, and files belong to the answer that made them.
  if (id && (!draft || chat.mode === 'build' || /<file\s/.test(fused + draft))) throw new HttpError(409, "That answer can't be kept.");
  const now = draft ? { content: draft, fused, kept: id } : { content: fused };
  const { content, ...more } = now;
  run('UPDATE messages SET content=?, meta=? WHERE id=?', content, JSON.stringify({ ...meta, ...more }), m.id);
  return now;
}

/* What is being learned in the background, by the answer it follows. */
const learning = new Map(); // answer -> { chat, done }
/** Waits a moment for what other chats are still teaching. In the same chat the words themselves are sent along. */
const settled = (chat, ms) => Promise.race([Promise.allSettled([...learning.values()].filter((x) => x.chat !== chat).map((x) => x.done)), new Promise((r) => { setTimeout(r, ms).unref(); })]);

/** Opens an app nobody saw yet in the hidden window of the desktop app, and tells what went wrong there. */
async function tryOut(files, origin, signal, data) {
  const seen = await openOnce(files, origin, signal);
  if (seen.problems.length || !Object.keys(data).length) return seen;
  // It works when it is empty. It also has to work with what the user already has in it. Those pictures and words stay here.
  const { problems } = await openOnce(files, origin, signal, data);
  const mine = (p) => p.replace(/pressing ".*?"(?=:)/s, 'pressing a button').replace(/(\.\.\.)?"[^]*"(\.\.\.)?(?= is not valid JSON)/, 'The text');
  return { ...seen, problems: problems.map((p) => `With the data that is already in the app, from before this change: ${mine(p)}`) };
}
async function openOnce(files, origin, signal, store) {
  const token = crypto.randomBytes(18).toString('base64url');
  const missing = new Set();
  previews.set(token, { files, missing, store });
  try {
    const seen = await desktop.tester.look(`${origin}/preview/${token}/index.html`, signal);
    return { ...seen, problems: [...[...missing].filter((f) => !/favicon|\.map$/.test(f)).map((f) => `The app asks for ${f}, but there is no such file.`), ...seen.problems] };
  } finally { previews.delete(token); }
}
/** The part of the app the user pointed at. */
const pointOf = (p) => (p && typeof p.at === 'string' && typeof p.html === 'string' ? { at: p.at.slice(0, 300), text: String(p.text || '').slice(0, 60), html: p.html.slice(0, 700) } : undefined);

const nothingSaid = (images, docs) => (docs.length ? `What is in ${docs.length === 1 ? 'this file' : 'these files'}?` : images.length === 1 ? 'Look at this picture.' : 'Look at these pictures.');

/** `job` tells the page when an answer that was stopped is saved. */
async function streamAnswer(user, body, res, job) {
  const prefs = JSON.parse(user.prefs || '{}');
  const text = String(body.text || '').trim();
  const images = okImages(body.images);
  let chat = body.chatId ? chatOf(user, body.chatId) : null;
  const mode = chat ? chat.mode : MODES.includes(body.mode) ? body.mode : 'chat';
  const edit = body.edit ? get("SELECT id, created, content, meta FROM messages WHERE id=? AND chat_id=? AND role='user'", Number(body.edit), chat?.id ?? 0) : null;
  if (body.edit && !edit) throw new HttpError(404, 'That message is gone.');
  const docs = okDocs(body.docs, edit && JSON.parse(edit.meta).docs);
  if (!body.redo && !text && !images.length && !docs.length) throw new HttpError(400, 'Type a message first.');
  if (text.length > 200000) throw new HttpError(400, 'That message is too long.');
  const now = Date.now();
  let redo; // the question that is answered again
  let asked; // the number of the message
  if (body.redo) {
    if (!chat) throw new HttpError(400, 'Nothing to redo.');
    redo = get("SELECT id, created FROM messages WHERE chat_id=? AND role='user' ORDER BY id DESC LIMIT 1", chat.id);
    if (!redo) throw new HttpError(400, 'Nothing to redo.');
    // The answer there is stays until the new one is, and the AIs get the files as they were when the question was asked.
    if (madeSince(chat.id, redo.created)) redo.files = filesAt(chat.id, redo.created);
  } else {
    if (!chat) {
      const temporary = body.temporary === true;
      const project = body.projectId && !temporary ? projectOf(user, body.projectId).id : null;
      const r = run('INSERT INTO chats(user_id,title,mode,created,updated,project_id,temporary) VALUES(?,?,?,?,?,?,?)', user.id, titleFrom(text || docs[0]?.name || 'Picture'), mode, now, now, project, temporary ? 1 : 0);
      chat = chatOf(user, r.lastInsertRowid);
    }
    if (edit) {
      // The changed message takes the place of the old one and of everything after it.
      transaction(() => {
        dropPictures(user, chat, edit.id - 1);
        if (madeSince(chat.id, edit.created)) backTo(chat.id, edit.created);
        run('DELETE FROM messages WHERE chat_id=? AND id>=?', chat.id, edit.id);
        if (chat.summary_to >= edit.id) uncompact(chat.id);
        if (chat.title === titleFrom(edit.content)) run('UPDATE chats SET title=? WHERE id=?', titleFrom(text || edit.content), chat.id);
      });
      desktop.apps?.changed(chat.id);
      chat = chatOf(user, chat.id);
    }
    asked = Number(run('INSERT INTO messages(chat_id,role,content,meta,created) VALUES(?,?,?,?,?)', chat.id, 'user', text || nothingSaid(images, docs), JSON.stringify({ ...(images.length ? { images } : {}), ...(docs.length ? { docs } : {}), point: mode === 'build' ? pointOf(body.point) : undefined }), now).lastInsertRowid);
  }

  const tell = eventsTo(res);
  const signal = untilClosed(res);
  ending.set(chat.id, { signal, done: new Promise((r) => { job.over = () => { ending.delete(chat.id); r(); }; }) });
  const spentBefore = spending(user.id);
  const saved = { text: '', think: '', panel: [], sources: [], model: null, stage: null, cost: 0, in: 0, out: 0 };
  const emit = (type, data) => {
    if (type === 'use') { saved.in += data.in; saved.out += data.out; return; }
    if (type === 'read') { saved.read = data; return; } // the words behind each source, kept with the answer
    if (type === 'built') { saved.built = data; drafts.set(chat.id, data.all); tell('draft', [...data.all].map(([path, content]) => ({ path, content }))); return; }
    if (type === 'text') saved.text += data;
    else if (type === 'whole') saved.text = data;
    else if (type === 'check') saved.check = data;
    else if (type === 'questions') saved.questions = data;
    else if (type === 'cut') saved.cut = data;
    else if (type === 'think') saved.think += data;
    else if (type === 'sources') saved.sources = data;
    else if (type === 'model') { saved.model = data; }
    else if (type === 'cost') saved.cost += data;
    else if (type === 'paid') saved.paid = data;
    else if (type === 'panel') saved.panel = data;
    else if (type === 'panelist') saved.panel = saved.panel.map((x) => (x.id === data.id ? { ...x, ...data } : x));
    else if (type === 'stage' && data.id === 'research') saved.stage = data;
    tell(type, data);
  };
  emit('chat', { asked, id: chat.id, title: chat.title, mode: chat.mode, project_id: chat.project_id, temporary: chat.temporary });

  // A temporary chat neither reads from memory nor writes to it.
  const remembers = prefs.memory !== false && !chat.temporary;
  if (remembers) await settled(chat.id, 1500);
  if (tidied(chat.id)) { await Promise.race([tidied(chat.id), new Promise((r) => { setTimeout(r, 2500).unref(); })]); chat = get('SELECT * FROM chats WHERE id=?', chat.id) || chat; }

  // A project that belongs to a repository gets its newest code first.
  const project = chat.project_id ? projectOf(user, chat.project_id) : null;
  if (project?.repo) {
    const stage = (label, done) => emit('stage', { id: 'github', label, done });
    try { if (await github.refresh(user.id, project, { signal, onRead: () => stage(`Reading the newest code of ${project.repo}`) })) stage(`Read the newest code of ${project.repo}`, true); } catch { stage('', true); /* then the copy from last time will do */ }
  }
  const { messages, past, ctx } = bagFor(user, chat, prefs, { upTo: redo?.id, files: redo?.files });
  if (project?.repo && text && mode !== 'research') ctx.github = await github.forQuestion(user.id, project, text, ctx.knowledge?.passages || [], { full: prefs.usage === 'full', signal }).catch(() => null);

  const started = Date.now();
  const problem = messages.findLast((x) => x.role === 'assistant')?.error;
  const model = String(body.model || 'fusion');
  let need;
  let offer;
  let notes = [];
  let error;
  try {
    const known = await modelsFor(user.id);
    const out = await answer({
      ...ctx, userId: user.id, model, appNow: () => appNow({ version: updates.VERSION, platform: process.platform, prefs, providers: providersFor(user, known), models: known, mode, model, problem }), effort: body.effort, web: mode === 'research' || Boolean(body.web),
      signal, emit, test: mode === 'build' && desktop.tester ? (files) => tryOut(files, `http://127.0.0.1:${res.socket.localPort}`, signal, apps.dataOf(chat.id)) : undefined, mayAsk: !body.redo,
    });
    notes = out.notes;
    offer = out.offer;
    if (past.dropped) notes = [...notes, `${past.dropped} older ${past.dropped === 1 ? 'message' : 'messages'} did not fit`];
  } catch (e) {
    if (!signal.aborted) {
      error = told(e);
      need = e.need;
    }
  }
  drafts.delete(chat.id);
  const warning = limitNote(spentBefore, spending(user.id));
  if (warning) notes = [...notes, warning];
  addUse(chat.id, saved);
  const before = redo && all("SELECT id, content FROM messages WHERE chat_id=? AND id>? AND role='assistant'", chat.id, redo.id);
  // Nothing new came out of it, so the answer that was there stays.
  if (before?.some((x) => x.content) && !saved.text) {
    if (!signal.aborted) emit('done', { back: before.at(-1).id, error, need });
  // The chat may have been deleted while the answer was being written.
  } else if (get('SELECT id FROM chats WHERE id=?', chat.id) && (saved.text || !signal.aborted)) {
    if (mode !== 'build' && !signal.aborted) saved.text = adopt(saved.text, ctx.files);
    saved.text = progress(saved.text); // ticks the steps the AI finished
    let { files, deletes } = parseFiles(saved.text);
    if (mode === 'build') {
      // Stopped or broken off before it was put together: what is complete still counts.
      if (!saved.built) { const had = new Map(ctx.files.map((f) => [f.path, f.content])); saved.built = difference(had, applyAnswer(had, saved.text).files); }
      ({ files, deletes } = saved.built);
      saved.text = settle(saved.text, saved.built);
    }
    const meta = {
      model: saved.model?.name, think: saved.think || undefined, sources: saved.sources.length ? saved.sources : undefined,
      panel: saved.panel.length ? saved.panel : undefined, queries: saved.stage?.queries, notes: notes.length ? notes : undefined, cost: saved.cost || undefined, paid: saved.paid, check: saved.check, questions: saved.questions, cut: saved.cut, error, need, offer,
      stopped: signal.aborted || undefined, ms: Date.now() - started, files: files.length ? files.map((f) => f.path) : undefined,
      tokens: saved.in ? { in: saved.in, out: saved.out } : undefined, passages: ctx.knowledge?.passages.length ? ctx.knowledge.passages.map(({ id, file, place }) => ({ id, file, place })) : undefined,
    };
    const id = transaction(() => {
      for (const x of before || []) if (x.content) run("UPDATE messages SET role='old' WHERE id=?", x.id); else run('DELETE FROM messages WHERE id=?', x.id);
      if (redo?.files) backTo(chat.id, redo.created, files.map((f) => f.path));
      if (files.length) meta.versions = Object.fromEntries(files.map((f) => [f.path, saveFile(chat.id, f.path, f.content, saved.model?.name || 'AI')]));
      for (const p of deletes) removeFile(chat.id, p, saved.model?.name || 'AI');
      run('UPDATE chats SET updated=? WHERE id=?', Date.now(), chat.id);
      return Number(run('INSERT INTO messages(chat_id,role,content,meta,created) VALUES(?,?,?,?,?)', chat.id, 'assistant', saved.text, JSON.stringify({ ...meta, read: saved.read }), Date.now()).lastInsertRowid);
    });
    if (files.length || deletes.length || redo?.files) desktop.apps?.changed(chat.id);
    if (!signal.aborted && !error) tidy({ user, prefs, chatId: chat.id, model });
    if (!signal.aborted && (mode !== 'chat' || meta.ms > 25e3)) desktop.notify?.({ chat: chat.id, title: chat.title, text: error ? 'It ran into a problem.' : meta.questions ? 'There is a question for you.' : mode === 'research' ? 'Your report is ready.' : mode === 'build' ? 'Your app is ready.' : 'Your answer is ready.' });
    if (remembers && !body.redo && text && !signal.aborted) {
      learning.set(id, { chat: chat.id, done: learn({ userId: user.id, message: text, source: saved.model?.name || null, models: () => (error ? [] : forSmallJobs(user.id, saved.model?.id)) }).catch((e) => { console.error(e); return []; }) });
      setTimeout(() => learning.delete(id), 12e4).unref();
    }
    emit('done', { id, content: saved.text, ...meta, turns: before?.length ? turnsOf(messagesOf(chat.id, true)).get(id) : undefined });
  }
  res.end();
}

/* ---------- settings ---------- */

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

const ending = new Map(); // chat -> the answer being written there
let writing = 0; // answers being written right now
let desktop = {}; // what the app around this server can do: the shortcut for Quick ask, trying out apps from Build, and windows for them

/** The address of an app or page. A new one ends the one before it. */
function previewAt(chat, file, version) {
  if (previews.size > 200) previews.clear();
  const token = crypto.randomBytes(18).toString('base64url');
  for (const [t, p] of previews) if (p.chatId === chat.id) previews.delete(t);
  const older = version ? versionOf(chat.id, String(file), Number(version)) : undefined;
  const build = chat.mode === 'build';
  previews.set(token, { chatId: chat.id, closed: !build, files: drafts.get(chat.id), store: build && older == null ? apps.dataOf(chat.id) : undefined, older: older == null ? undefined : { path: String(file), content: older } });
  return `/preview/${token}/${encodeURI(file || 'index.html')}`;
}
/** A picture of the app as it starts, without what the user keeps in it. */
async function takePicture(chat, origin) {
  const token = crypto.randomBytes(18).toString('base64url');
  previews.set(token, { chatId: null, files: new Map(filesOf(chat.id).map((f) => [f.path, f.content])) });
  try { return await desktop.tester.picture(`${origin}/preview/${token}/index.html`); } finally { previews.delete(token); }
}
/** The answers to one question that was asked more than once, by each of them, oldest first. */
function turnsOf(messages) {
  const out = new Map();
  let group = [];
  for (const m of messages) if (m.role === 'user') group = []; else { group.push(m.id); if (group.length > 1) for (const id of group) out.set(id, group); }
  return out;
}
/** A message as the page gets it: without the words of its sources and files. */
const lean = ({ read: _, docs, ...x }) => ({ ...x, ...(docs ? { docs: docs.map((d) => ({ name: d.name, size: d.text.length })) } : {}) });
/** Shows another answer to the same question. The files go back to how they were after that one. */
function showTurn(chat, m, id) {
  const every = messagesOf(chat.id, true);
  const turns = turnsOf(every).get(m.id);
  const other = turns?.includes(id) && every.find((x) => x.id === id);
  if (!other) throw new HttpError(404, 'That answer is gone.');
  const last = every.findLast((x) => x.role !== 'old').id === m.id;
  if (!last && chat.mode === 'build') throw new HttpError(409, 'The app was changed after this answer.');
  transaction(() => {
    run("UPDATE messages SET role='old' WHERE id=?", m.id);
    run("UPDATE messages SET role='assistant' WHERE id=?", id);
    if (last && madeSince(chat.id, every.findLast((x) => x.role === 'user').created)) backTo(chat.id, other.created);
  });
  desktop.apps?.changed(chat.id);
  return { message: { ...lean(other), role: 'assistant', turns }, files: filesOf(chat.id) };
}
/** Puts all files back to how they were after one answer. */
function goBack(chat, messageId) {
  const m = get("SELECT id, created FROM messages WHERE id=? AND chat_id=? AND role='assistant'", Number(messageId), chat.id);
  if (!m) throw new HttpError(404, 'That answer is gone.');
  transaction(() => {
    backTo(chat.id, m.created);
  });
  return filesOf(chat.id);
}

async function api(req, res, url, origin) {
  const parts = url.pathname.split('/').slice(2);
  const [a, b, c, d] = parts;
  const M = req.method;
  const route = `${M} ${a}${b ? `/${b}` : ''}`;
  const json = () => readJson(req);

  if (!fromApp(req)) throw new HttpError(401, 'Open Sapphire from its own window.');
  if (route === 'GET state') return send(res, 200, { user: publicUser(theUser()) || null, platform: process.platform, rules: RULES, quick: desktop.quick?.state(), apps: Boolean(desktop.apps) });
  if (route === 'POST user') {
    const body = await json();
    const name = cleanName(body.name);
    const old = theUser();
    const prefs = JSON.stringify(mergePrefs(old?.prefs, body.prefs));
    if (old) run('UPDATE users SET name=?, prefs=? WHERE id=?', name, prefs, old.id);
    else run('INSERT INTO users(name,prefs,created) VALUES(?,?,?)', name, prefs, Date.now());
    desktop.quick?.set(JSON.parse(prefs).quick !== false);
    return send(res, 200, publicUser(theUser()));
  }
  if (route === 'POST backup') {
    const added = await backup.restore(req, theUser);
    desktop.quick?.set(JSON.parse(theUser().prefs).quick !== false);
    return send(res, 200, { added, user: publicUser(theUser()) });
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
  if (route === 'GET backup') {
    res.writeHead(200, { 'Content-Type': 'application/gzip', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="Sapphire ${today()}.sapphire"` });
    return backup.write(user, updates.VERSION, res).catch(() => res.destroy()); // the download was stopped
  }
  if (route === 'GET spending') return send(res, 200, spending(user.id));
  if (route === 'POST quick') {
    const { open, hide } = await json();
    if (hide) desktop.quick?.hide();
    if (Number.isSafeInteger(open)) desktop.quick?.open(open);
    return send(res, 200, {});
  }
  if (route === 'GET models') {
    const models = await modelsFor(user.id);
    const providers = providersFor(user, models);
    return send(res, 200, { models: models.map((x) => ({ ...x, build: buildRank(x) })), providers, voice: voiceService(user.id) });
  }
  if (route === 'GET openrouter') return send(res, 200, await openrouterUsage(user.id).catch(() => ({})));
  if (a === 'keys' && b && Object.hasOwn(PROVIDERS, b) && b !== 'ollama' && PROVIDERS[b].plan !== 'open') {
    if (M === 'PUT' && PROVIDERS[b].plan !== 'plan') {
      const key = String((await json()).key || '').trim();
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
    if (prefs.quick !== JSON.parse(user.prefs).quick) desktop.quick?.set(prefs.quick !== false);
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
      ? all(`SELECT id,title,mode,pinned,updated,project_id FROM chats c WHERE user_id=? AND temporary=0 AND (title LIKE ? ESCAPE '\\' OR EXISTS(SELECT 1 FROM messages m WHERE m.chat_id=c.id AND m.role<>'old' AND m.content LIKE ? ESCAPE '\\')) ORDER BY pinned DESC, updated DESC LIMIT 200`, user.id, like, like)
      : all('SELECT id,title,mode,pinned,updated,project_id FROM chats WHERE user_id=? AND temporary=0 ORDER BY pinned DESC, updated DESC LIMIT 20000', user.id));
  }
  if (a === 'memory') {
    const id = Number(b);
    if (M === 'GET' && !b) return send(res, 200, memory.list(user.id));
    if (M === 'GET' && b === 'new') return send(res, 200, (await learning.get(Number(c))?.done) || []);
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
          const signal = untilClosed(res);
          const mine = get("SELECT 1 FROM keys WHERE user_id=? AND provider='github'", user.id);
          if (mine && !p.repo) return send(res, 200, await github.open(user.id, body.repo, p.id, signal));
          return send(res, 200, knowledge.add(p.id, mine ? await github.read(user.id, body.repo, signal) : await knowledge.fromGithub(body.repo, signal)));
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
  if (route === 'GET apps') return send(res, 200, apps.list(user.id));
  if (a === 'apps' && b) {
    const chat = chatOf(user, b);
    if (M === 'GET' && c === 'picture') {
      const jpeg = desktop.tester?.picture && await apps.pictureOf(chat.id, () => takePicture(chat, origin));
      if (!jpeg) throw new HttpError(404, 'There is no picture of this app.');
      return send(res, 200, Buffer.from(jpeg), { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
    }
    if (M === 'PUT' && c === 'data') { apps.keepData(chat.id, (await json()).data); return send(res, 200, {}); }
    // An open window would save the old data again, so that closes first.
    if (M === 'DELETE' && c === 'data') { await desktop.apps?.close(chat.id); apps.clearData(chat.id); return send(res, 200, {}); }
    if (M === 'PATCH' && !c) { apps.rename(chat.id, cleanName((await json()).name)); return send(res, 200, {}); }
    if (M === 'POST' && c === 'close') { await json(); await desktop.apps?.close(chat.id); return send(res, 200, {}); }
    if (M === 'POST' && c === 'open' && desktop.apps) {
      await json();
      const { name } = apps.one(chat.id);
      apps.used(chat.id);
      await desktop.apps.open(chat.id, name);
      return send(res, 200, {});
    }
    throw new HttpError(404, 'Not found.');
  }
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
    if (M === 'GET' && !c) {
      // An answer that was just stopped is saved first.
      const end = ending.get(chat.id);
      if (end?.signal.aborted) await Promise.race([end.done, new Promise((r) => { setTimeout(r, 4000).unref(); })]);
      const every = messagesOf(chat.id, true);
      const turns = turnsOf(every);
      return send(res, 200, { ...chatOf(user, b), messages: every.filter((x) => x.role !== 'old').map((x) => ({ ...lean(x), turns: turns.get(x.id) })), files: filesOf(chat.id), kept: Object.keys(apps.dataOf(chat.id)).length > 0, windowed: Boolean(desktop.apps?.isOpen(chat.id)) });
    }
    if (M === 'GET' && c === 'sources') {
      const m = messagesOf(chat.id).find((x) => x.id === Number(d));
      const n = Number(url.searchParams.get('n')) - 1;
      if (!m?.sources?.[n]) throw new HttpError(404, 'That source is gone.');
      return send(res, 200, { ...m.sources[n], text: m.read?.[n] || '', day: m.created });
    }
    if (M === 'GET' && c === 'zip') {
      const name = chat.title.replace(/[^\w -]+/g, '').trim() || 'project';
      return send(res, 200, zip(filesOf(chat.id)), { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${name}.zip"` });
    }
    if (M === 'POST' && c === 'preview') {
      const { path: file, version } = await json();
      return send(res, 200, { url: previewAt(chat, file, version) });
    }
    if (M === 'PATCH' && c === 'messages') {
      const { from, to, nth, keep, show } = await json();
      const m = get("SELECT id, content, meta FROM messages WHERE id=? AND chat_id=? AND role='assistant'", Number(d), chat.id);
      if (!m) throw new HttpError(404, 'That answer is gone.');
      if (show !== undefined) return send(res, 200, showTurn(chat, m, Number(show)));
      if (keep !== undefined) return send(res, 200, keepAnswer(chat, m, keep));
      const next = isBlock(from) && isBlock(to) ? swap(m.content, from, to, Number(nth) || 0) : null;
      if (next === null) throw new HttpError(409, 'That was changed in the meantime.');
      run('UPDATE messages SET content=? WHERE id=?', next, m.id);
      return send(res, 200, {});
    }
    if (M === 'POST' && c === 'back') { const files = goBack(chat, (await json()).message); desktop.apps?.changed(chat.id); return send(res, 200, files); }
    if (M === 'GET' && c === 'versions') return send(res, 200, versionsOf(chat.id, url.searchParams.get('path') || ''));
    if (M === 'PUT' && c === 'files') {
      const { path: name, content } = await json();
      const file = safePath(name);
      if (!file || typeof content !== 'string') throw new HttpError(400, 'That file name does not work.');
      if (content.length > 2e6) throw new HttpError(413, 'That is too long.');
      const n = saveFile(chat.id, file, content, 'you');
      desktop.apps?.changed(chat.id);
      return send(res, 200, { path: file, n });
    }
    if (M === 'GET' && c === 'context') {
      const { past, ctx } = bagFor(user, chat, JSON.parse(user.prefs || '{}'));
      return send(res, 200, {
        parts: ctx.history.length ? measure(ctx) : null, size: past.size, room: past.room, dropped: past.dropped, can: past.can, summary: chat.summary, summary_to: chat.summary_to,
        sent: chat.tokens_in, got: chat.tokens_out, cost: chat.cost, tidying: Boolean(tidied(chat.id)), project: chat.project_id ? useOfProject(chat.project_id) : null,
      });
    }
    if (M === 'POST' && c === 'compact') {
      const { model } = await json();
      return send(res, 200, await compact({ user, prefs: JSON.parse(user.prefs || '{}'), chat, messages: messagesOf(chat.id), model: String(model || 'fusion'), signal: untilClosed(res) }));
    }
    if (M === 'GET' && c === 'compact') { await tidied(chat.id); const now = chatOf(user, b); return send(res, 200, { summary: now.summary, summary_to: now.summary_to }); }
    if (M === 'DELETE' && c === 'compact') { uncompact(chat.id, true); return send(res, 200, {}); }
    if (M === 'PATCH') {
      const p = await json();
      if (typeof p.title === 'string' && p.title.trim()) run('UPDATE chats SET title=? WHERE id=?', p.title.trim().slice(0, 120), chat.id);
      if (p.project !== undefined) run('UPDATE chats SET project_id=? WHERE id=?', p.project === null ? null : projectOf(user, p.project).id, chat.id);
      if (typeof p.pinned === 'boolean') run('UPDATE chats SET pinned=? WHERE id=?', p.pinned ? 1 : 0, chat.id);
      return send(res, 200, {});
    }
    if (M === 'DELETE') {
      await desktop.apps?.close(chat.id);
      dropPictures(user, chat);
      run('DELETE FROM chats WHERE id=?', chat.id);
      return send(res, 200, {});
    }
  }
  if (route === 'POST ask') {
    const body = await json();
    const job = {};
    writing++;
    try { return await streamAnswer(user, body, res, job); } finally { writing--; job.over?.(); }
  }

  if (route === 'POST transcribe') {
    const { audio } = await json();
    return send(res, 200, { text: await transcribe(user.id, audio, untilClosed(res)) });
  }
  // Pictures from before 2.0 still show in the chats they were made in.
  if (a === 'images' && b && M === 'GET' && c === 'file') {
    const f = imageFile(user.id, Number(b));
    return send(res, 200, f.bytes, { 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=31536000, immutable' });
  }
  throw new HttpError(404, 'Not found.');
}

const page = (title, text) => `<!doctype html><meta charset="utf-8"><title>Sapphire</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 "Segoe UI",system-ui,sans-serif;background:#0c0c0e;color:#f4f4f6;text-align:center}img{width:84px}h1{font-size:24px;margin:18px 0 6px}p{margin:0;color:#a9a9ae}</style><main><img src="/icon-192.png" alt=""><h1>${title}</h1><p>${text}</p></main>`;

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
export function start(port = 0, { install, quick, tester, apps: windows, notify } = {}) {
  desktop = { quick, tester, apps: windows, notify };
  quick?.set(Boolean(theUser()) && JSON.parse(theUser().prefs).quick !== false);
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
