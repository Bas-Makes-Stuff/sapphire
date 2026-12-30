/* Build: how an app is written, opened, looked at and repaired before the user gets it.
   The AI writes whole files or small edits. Sapphire puts those together, opens the app in a window nobody sees, and
   sends what is wrong back to the AI. When a new app works, another AI looks at pictures of it. */
import { runFirst } from './providers.js';
import { isPaid } from './spend.js';

const FORM = `Write a new file, or one that changes almost completely, in this exact form, with no code fences around it:
<file path="index.html">
the complete file
</file>

Change a file that already exists with an edit. Each <find> holds a piece copied exactly from the file as it is now, spaces included, and long enough to occur only once. Use as many pairs as you need:
<edit path="app.js">
<find>
the old lines
</find>
<replace>
the new lines
</replace>
</edit>

Remove a file with <delete path="old.js"/>. Never shorten a file with "rest stays the same".`;

export const BUILD = `You are the builder inside Sapphire, a desktop app. You turn requests into complete, working apps and scripts that feel like a finished product.

${FORM}

How to work:
- Decide first what the best version of this is for the person who asked: the main thing they do in it, what it shows before there is any data, and what happens when something goes wrong. Build that, not a demo of it.
- For anything visual, make a web app whose start page is index.html, with plain HTML, CSS and JavaScript in separate files with relative paths. It runs in a live preview with no build step and no server, in a sandbox: localStorage works, IndexedDB, cookies, pop-up windows and other pages of the web do not. Use a library only when the app truly needs one, such as for 3D or maps, from cdn.jsdelivr.net with a fixed version.
- For scripts (Python, PowerShell, Node and so on), write the script file, and say in one line how to run it.
- Everything on the screen works. No buttons that do nothing, no placeholders, no TODOs, no made-up facts, reviews or numbers passed off as real. Keep what the user enters in localStorage, and let them undo or confirm before something is deleted.
- Check your own code before you finish: every id and class the script uses exists, every file that is linked is written, nothing runs before the page is there, and no name is used that was never defined.
- Never put API keys or passwords in the code.

Design:
- Give it a look that belongs to its subject, with one clear idea behind the colors, the type and the shapes. Avoid what every generated page looks like: a purple gradient, a centered title above three equal cards, emoji as icons, everything in rounded boxes with a shadow.
- Set colors, sizes and spacing once as CSS variables. Few colors, one accent, clear steps in text size, generous and even spacing, lines of text no longer than 70 characters. Use system fonts, and draw icons as inline SVG.
- Text is easy to read on its background. Hover, focus and pressed are visible, everything works with the keyboard, and fields have labels.
- It fits a phone of 360 pixels wide and a wide screen, without scrolling sideways. A game or tool fits in the window without scrolling.
- Motion is short and has a reason, and stops for people who prefer less of it.

When changing an app that is there already:
- The user may already keep things in it, and those stay in localStorage after your change. Keep the same keys and shape, or convert old data when it must change. Never lose or reset it.
- Change what was asked and leave the rest as it is, the look included. Use edits, so the user does not wait for files that stay the same.
- When something doesn't work, find the cause in the code first and fix that, not the symptom.

What you say outside the files:
- When a new app takes three or more steps, start with a checklist: a bold line that names what you are building, then one line "- [ ] step" for each step, naming the files it makes. Right after you finish a step, write <done step="1"/> with its number on a line of its own. No checklist for a change.
- Besides the checklist, write at most three short sentences: what you made and anything the user must know. Do not explain the code unless asked.`;

/** What each of the other AIs thinks about first, so their plans add something to each other. */
const VIEWS = [
  'Look at it as the product designer: what the user does step by step, which features make it really useful, how the data is kept, and every state of the screen (empty, busy, wrong input, finished).',
  'Look at it as the visual designer and the tester: a look that fits this subject (colors as codes, type, layout on a phone and a wide screen), and the mistakes that are easily made in an app like this, with how to prevent them.',
];
export const planOrder = (i) => `For this step do NOT write files. Reply with a short plan for the best version of what was asked. ${VIEWS[i % VIEWS.length]} Be concrete and choose, don't list options. Under 250 words.`;

/* ---------- asking before building ---------- */

const ASK = `Someone wants an app or script built. Before the builder starts, you may ask them one or two short questions.
Ask only when the answer changes what gets built a lot and the builder can't sensibly guess it: what it is really for, who uses it, or which of two very different things they mean. Never ask about details, technology, code, colors in general, or anything they already said. Most requests that name a well-known kind of app, such as a calculator, a habit tracker or a snake game, need no question.
Every question gets two to four short answers to click, the most likely first, each a real choice. Use everyday words and the language of the user.
Reply with JSON only: {"questions":[{"question":"...","answers":["...","..."]}]}, or {"questions":[]} when it is clear enough.`;
const line = (t, most) => (typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, most) : '');
export function readQuestions(reply) {
  let list;
  try { list = JSON.parse(/\{[\s\S]*\}/.exec(reply)[0]).questions; } catch { return []; }
  return (Array.isArray(list) ? list : []).map((x) => ({ question: line(x?.question, 160), answers: [...new Set((Array.isArray(x?.answers) ? x.answers : []).map((a) => line(a, 70)).filter(Boolean))].slice(0, 4) }))
    .filter((x) => x.question && x.answers.length > 1).slice(0, 2);
}
/** What has to be known before a new app is built. Nothing when the idea is clear, or when no AI answers soon. */
export async function questionsFor(ctx, asked, helpers, tellPaid) {
  if (!ctx.mayAsk || ctx.files.length || ctx.history.length > 1 || asked.length > 500 || !helpers.length) return [];
  ctx.emit('stage', { id: 'ask', label: 'Reading your idea' });
  try {
    const { text } = await runFirst(ctx.userId, helpers.slice(0, 2), [{ role: 'system', content: ASK }, { role: 'user', content: asked }], {
      effort: 'low', signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(12e3)]), onModel: (x) => tellPaid(ctx, x), onUse: (u) => ctx.emit('use', u), onCost: (c) => ctx.emit('cost', c),
    });
    return readQuestions(text);
  } catch (e) { if (ctx.signal.aborted) throw e; return []; } finally { ctx.emit('stage', { id: 'ask', label: 'Read your idea', done: true }); }
}
export const inWords = (list, before = 'Before I build this') => `${before}:\n\n${list.map((x, i) => `${i + 1}. ${x.question} (${x.answers.join(', ')})`).join('\n')}`;

/* ---------- files and edits in an answer ---------- */

export function safePath(p) {
  const s = String(p || '').replace(/\\/g, '/').replace(/^\.?\/+/, '').trim();
  if (!s || s.length > 180 || /[\0-\x1f<>:"|?*]/.test(s) || s.split('/').some((x) => !x || x === '.' || x === '..')) return null;
  return s;
}

const BLOCK = /<file\s+path="([^"]+)"\s*>\r?\n?([\s\S]*?)\r?\n?<\/file>|<edit\s+path="([^"]+)"\s*>([\s\S]*?)<\/edit>|<delete\s+path="([^"]+)"\s*\/?>/g;
const PAIR = /<find>[ \t]*\r?\n?([\s\S]*?)\r?\n?[ \t]*<\/find>\s*<replace>[ \t]*\r?\n?([\s\S]*?)(?:\r?\n[ \t]*)?<\/replace>/g;
// Tolerate a model that adds a code fence inside the block anyway.
const unfenced = (t) => t.replace(/^```[\w+-]*\r?\n([\s\S]*?)\r?\n```\s*$/, '$1');

export function parseFiles(text) {
  const files = [];
  const deletes = [];
  for (const [, file, body, , , gone] of text.matchAll(BLOCK)) {
    const path = safePath(file ?? gone);
    if (path) { if (file) files.push({ path, content: unfenced(body) }); else deletes.push(path); }
  }
  return { files, deletes };
}

const indent = (l) => /^[ \t]*/.exec(l)[0];
/** Replaces one piece of a file. When the spaces at the start of the lines are off, the lines themselves still have to match. */
export function applyEdit(content, find, to) {
  const text = content.replace(/\r\n/g, '\n');
  const from = find.replace(/\r\n/g, '\n');
  const put = to.replace(/\r\n/g, '\n');
  if (!from.trim()) return { error: 'its <find> is empty' };
  const n = text.split(from).length - 1;
  if (n === 1) return { content: text.replace(from, () => put) };
  if (n > 1) return { error: 'its <find> occurs more than once' };
  const lines = text.split('\n');
  const want = from.replace(/^\s*\n|\n\s*$/g, '').split('\n');
  const at = lines.flatMap((_, i) => (want.every((w, k) => lines[i + k] !== undefined && lines[i + k].trim() === w.trim()) ? [i] : []));
  if (at.length !== 1) return { error: at.length ? 'its <find> occurs more than once' : 'its <find> is not in the file' };
  const [was, now] = [indent(want[0]), indent(lines[at[0]])];
  const fresh = put.replace(/^\s*\n|\n\s*$/g, '').split('\n').map((l) => (l.trim() && l.startsWith(was) ? now + l.slice(was.length) : l));
  lines.splice(at[0], want.length, ...(put.trim() ? fresh : []));
  return { content: lines.join('\n') };
}

/** Puts an answer into the files of an app. `broken` tells which edits didn't fit. */
export function applyAnswer(before, text) {
  const files = new Map(before);
  const broken = [];
  for (const [, file, body, edit, pairs, gone] of text.matchAll(BLOCK)) {
    const path = safePath(file ?? edit ?? gone);
    if (!path) continue;
    if (file) files.set(path, unfenced(body));
    else if (gone) files.delete(path);
    else if (!files.has(path)) broken.push(`The edit of ${path} did not work: there is no file with that name. Write the file in full.`);
    else {
      const list = [...pairs.matchAll(PAIR)];
      if (!list.length) broken.push(`The edit of ${path} did not work: it has no <find> and <replace>.`);
      for (const [, find, to] of list) {
        const r = applyEdit(files.get(path), find, to);
        if (r.error) broken.push(`An edit of ${path} did not work: ${r.error}. It looked for:\n${find.slice(0, 300)}`);
        else files.set(path, r.content);
      }
    }
  }
  return { files, broken };
}
/** What is different between two states of an app. */
export const difference = (before, after) => ({
  files: [...after].filter(([p, t]) => before.get(p) !== t).map(([path, content]) => ({ path, content })),
  deletes: [...before.keys()].filter((p) => !after.has(p)),
});

const same = (a, b) => { const d = difference(a, b); return !d.files.length && !d.deletes.length; };

/** What stays in the chat history for the model: file bodies are sent separately. */
export const stripFiles = (text) => text.replace(/<file\s+path="([^"]+)"\s*>[\s\S]*?(<\/file>|$)/g, '[wrote $1]').replace(/<edit\s+path="([^"]+)"\s*>[\s\S]*?(<\/edit>|$)/g, '[changed $1]');

/** The answer as it is kept: with every file the way it ended up, also when it was repaired after it was written. */
export function settle(text, { files }) {
  let out = text;
  for (const f of files) {
    const whole = new RegExp(`(<file\\s+path="(?:\\./)?${f.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*>)[\\s\\S]*?</file>`, 'g');
    if (whole.test(out)) out = out.replace(whole, (_, open) => `${open}\n${f.content}\n</file>`);
    else if (!out.includes(`<edit path="${f.path}"`)) out += `\n<file path="${f.path}">\n${f.content}\n</file>`;
  }
  return out;
}

/* ---------- answers that stop halfway ---------- */

/** Where the file or edit starts that never ended, or -1. */
export function cutOffAt(text) {
  const open = /<(file|edit)\s+path="[^"]*"?\s*>?/g;
  for (let m; (m = open.exec(text));) {
    const end = text.indexOf(`</${m[1]}>`, m.index);
    if (end < 0) return m.index;
    open.lastIndex = end;
  }
  return -1;
}
export const GO_ON = 'Your answer stopped in the middle of a file. Continue at exactly the next character, as if nothing happened: no introduction, no code fence, nothing repeated. Then write the files that are still missing.';
/** Joins the rest of an answer to its start, also when the AI repeats a bit or begins the file again. */
export function join(text, more) {
  const rest = more.replace(/^\s*```[\w+-]*\r?\n/, '');
  const at = cutOffAt(text);
  const open = at >= 0 && /^<(?:file|edit)\s+path="[^"]*"\s*>/.exec(text.slice(at))?.[0];
  const again = open ? rest.indexOf(open) : -1;
  if (again >= 0 && again < 400) return text.slice(0, at) + rest.slice(again);
  for (let n = Math.min(600, text.length, rest.length); n > 11; n--) if (text.endsWith(rest.slice(0, n))) return text + rest.slice(n);
  return text + rest;
}

/* ---------- testing, repairing and looking ---------- */

/** Files a page asks for that nobody wrote. Works without opening the app. */
export function missingFiles(files) {
  const out = new Set();
  for (const [path, text] of files) {
    if (!/\.html?$/i.test(path)) continue;
    for (const [, , to] of text.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(script|link|img|audio|video|source|iframe)\b[^>]*?\s(?:src|href)=["']([^"'{}$]+)["']/gi)) {
      if (/^([a-z][\w+.-]*:|\/\/|#)/i.test(to)) continue;
      let want;
      try { want = decodeURIComponent(new URL(to, `http://x/${path}`).pathname.slice(1)); } catch { continue; }
      if (want && !files.has(want)) out.add(`${path} loads ${to}, but there is no such file.`);
    }
  }
  return [...out];
}

const START = 'index.html';
/** Opens an app and says what is wrong with it. */
async function check(ctx, { files, broken }) {
  const seen = ctx.test && files.has(START) ? await ctx.test(files).catch((e) => { if (ctx.signal.aborted) throw e; console.error(e); return null; }) : null;
  return { broken, problems: [...new Set([...broken, ...missingFiles(files), ...(seen?.problems || [])])].slice(0, 8), shots: seen?.shots || [], pressed: seen?.pressed || 0, tested: Boolean(seen) };
}

const said = (list) => list.map((x, i) => `${i + 1}. ${x}`).join('\n');
const MEND = (list, seen) => `Sapphire ran the app you just wrote and found this:\n${said(list)}\n${seen ? 'The pictures show how it looks now.\n' : ''}\nThe files you see in the system message are the newest ones. Find the cause of each problem in the code and repair it, without taking anything away and without changing what works. Answer only with edits, or whole files where an edit gets too complicated.`;
const LOOK = `You check an app another AI just made, before the user sees it. You get pictures of it, first on a wide screen, then on a phone, and sometimes one after a few buttons were pressed. Compare them with what the user asked for.
Name only what a user would notice and mind: something they asked for that is missing, parts that overlap, are cut off, empty or out of line, text that is hard to read, a layout that falls apart on the phone, a look that is unfinished or doesn't fit the subject. Say for each one what is wrong, where, and what it should be instead.
The app was opened a second ago, so an empty list or a start screen is normal. Don't ask for new features, and don't mention what you can't see in the pictures.
Reply with "OK" when it is good. Otherwise reply only with a list of at most five lines, each starting with "- ", the worst first.`;
export const remarks = (text) => (/^\W*(ok|good|fine|looks good)\b/i.test(text.trim()) ? [] : [...text.matchAll(/^\s*(?:[-*•]|\d+[.)])\s+(.{12,500})/gm)].map((m) => m[1].trim()).slice(0, 5));

const picture = (s) => s.url;
/** The same mistake, also when it moved to another line. */
const alike = (p) => p.replace(/line \d+/g, '');
/** For looking at pictures: a free AI before a plan, and a plan before one that costs money. */
const cheapest = (list) => { const cost = (x) => (isPaid(x) ? 2 : x.plan ? 1 : 0); return list.toSorted((a, b) => cost(a) - cost(b) || b.rank - a.rank); };

/** Tests an app, lets the AI that wrote it repair what is wrong, and has a new one looked at.
    `system` makes the instructions around a set of files. Every better state is sent as 'built', so stopping loses nothing. */
export async function finish(ctx, { text, by, helpers, reviewers, system, fresh, tellPaid }) {
  const before = new Map(ctx.files.map((f) => [f.path, f.content]));
  const report = { fixed: [], left: [], tested: false, pressed: 0 };
  let state = applyAnswer(before, text);
  let good = null; // the last state without a problem, to go back to when making it nicer breaks it
  const show = () => ctx.emit('built', { ...difference(before, state.files), all: state.files });
  if (same(before, state.files) && !state.broken.length) return null; // only words
  const stage = (label, done) => ctx.emit('stage', { id: 'check', label, done });
  const use = { signal: ctx.signal, patient: true, onUse: (u) => ctx.emit('use', u), onCost: (c) => ctx.emit('cost', c), onModel: (x) => tellPaid(ctx, x) };

  const mend = async (list, shots) => {
    // An AI that can't see gets the words only.
    const see = by.vision && shots.length > 0;
    const { text: out } = await runFirst(ctx.userId, [by, ...helpers.filter((x) => x.id !== by.id && (!see || x.vision))], [
      { role: 'system', content: system([...state.files].map(([path, content]) => ({ path, content }))) }, ...ctx.history,
      { role: 'assistant', content: stripFiles(text).trim() || 'Done.' }, { role: 'user', content: MEND(list, see), ...(see ? { images: shots.map(picture) } : {}) },
    ], { ...use, effort: ctx.effort || 'high' });
    return applyAnswer(state.files, out);
  };
  /** Repairs until nothing is wrong or it stops getting better. Gives back what is still wrong. */
  const repair = async (now, rounds) => {
    report.left = now.problems;
    for (let i = 0; i < rounds && now.problems.length; i++) {
      stage(`Fixing ${now.problems.length === 1 ? 'a problem' : `${now.problems.length} problems`} it found`);
      const next = await mend(now.problems, now.shots);
      if (same(state.files, next.files)) break; // it changed nothing, so nothing is solved
      stage('Testing it again');
      const then = await check(ctx, next);
      const solved = now.problems.filter((p) => !then.problems.some((q) => alike(q) === alike(p)));
      if (!solved.length || then.problems.length > now.problems.length) break;
      report.fixed.push(...solved.filter((p) => !now.broken.includes(p))); // a slip of the AI itself says nothing about the app
      report.left = then.problems;
      state = next;
      now = then;
      show();
    }
    return now;
  };

  show();
  try {
    const app = state.files.has(START);
    if (ctx.test && app) stage('Testing it');
    let now = await check(ctx, state);
    Object.assign(report, { tested: now.tested, pressed: now.pressed });
    now = await repair(now, fresh ? 3 : 2);
    if (fresh && !now.problems.length && now.shots.length && reviewers.length) {
      stage('Looking at the result');
      const asked = ctx.history.filter((x) => x.role === 'user').map((x) => x.content).join('\n\n').slice(-6000);
      const { text: view } = await runFirst(ctx.userId, cheapest(reviewers), [{ role: 'system', content: LOOK }, { role: 'user', content: `The user asked for:\n${asked}`, images: now.shots.map(picture) }], { ...use, effort: 'medium' });
      const list = remarks(view);
      report.looked = true;
      if (list.length) {
        stage('Polishing it');
        const next = await mend(list, now.shots);
        if (next.broken.length || !same(state.files, next.files)) {
          stage('Testing it again');
          const then = await check(ctx, next);
          good = { state, fixed: [...report.fixed] };
          state = next;
          await repair(then, 1);
          if (!report.left.length) { report.polished = list; good = null; show(); }
        }
      }
    }
  } catch (e) {
    if (ctx.signal.aborted) throw e;
    report.halted = true; // the AI reached a limit, for example. What is there already stays.
  }
  if (good) { state = good.state; Object.assign(report, { fixed: good.fixed, left: [] }); show(); }
  stage(report.tested ? 'Tested' : 'Checked', true);
  ctx.emit('check', report);
  return report;
}
