// Changing messages, earlier answers, files in a chat, long chats, formulas.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { app, ask, client, db, events, fresh, setup, wait } from './helper.js';
import { behave, seen } from './mock.js';

const { thinkSplitter } = await import('../server/providers.js');
const { docsBlock, okDocs, pickDocs } = await import('../server/docs.js');
const { markdown } = await import('../public/md.js');
const { math } = await import('../public/math.js');

const told = [];
setup.notify = (x) => told.push(x);
afterEach(() => { Object.assign(behave, { say: null, cut: false, spent: false }); });

let n = 0;
const numbered = () => { n = 0; behave.say = (q) => `Answer ${++n} to ${q.split('\n')[0]}`; };
const chatOf = async (c, id) => (await c('GET', `/api/chats/${id}`)).json;
const said = (chat) => chat.messages.map((m) => m.content);
const page = (color) => `<file path="index.html">\n<!doctype html><title>Page</title><body style="background:${color}">Hi</body>\n</file>`;

test('answering again keeps the earlier answers, and each can be brought back', async () => {
  const c = await fresh(); numbered();
  const first = await ask(c, { text: 'one' });
  const id = first.find((e) => e.type === 'chat').data.id;
  const second = (await ask(c, { chatId: id, redo: true })).at(-1).data;
  const third = (await ask(c, { chatId: id, redo: true })).at(-1).data;
  assert.equal(third.turns.length, 3);
  assert.equal(third.turns[1], second.id);
  assert.deepEqual(said(await chatOf(c, id)), ['one', 'Answer 3 to one']);

  const back = await c('PATCH', `/api/chats/${id}/messages/${third.id}`, { show: third.turns[0] });
  assert.equal(back.json.message.content, 'Answer 1 to one');
  assert.deepEqual(said(await chatOf(c, id)), ['one', 'Answer 1 to one']);
  // The AIs get the one that is shown, and only that one.
  await ask(c, { chatId: id, text: 'two' });
  assert.ok(JSON.stringify(seen.at(-1).messages).includes('Answer 1 to one'));
  assert.ok(!JSON.stringify(seen.at(-1).messages).includes('Answer 3 to one'));
  assert.equal((await c('PATCH', `/api/chats/${id}/messages/${third.turns[0]}`, { show: 999999 })).status >= 400, true);
  // What is only an earlier answer isn't found by searching.
  assert.equal((await c('GET', '/api/chats?q=Answer%203%20to')).json.length, 0);
});

test('when nothing new comes, the answer that was there stays', async () => {
  const c = await fresh(); numbered();
  const id = (await ask(c, { text: 'one' })).find((e) => e.type === 'chat').data.id;
  const was = await chatOf(c, id);
  await c('PATCH', '/api/prefs', { open: 'off' });
  const end = (await ask(c, { chatId: id, redo: true })).at(-1);
  assert.equal(end.type, 'done');
  assert.equal(end.data.back, was.messages[1].id);
  assert.ok(end.data.error);
  assert.deepEqual(said(await chatOf(c, id)), ['one', 'Answer 1 to one']);
});

test('changing a message replaces it and everything after it', async () => {
  const c = await fresh(); numbered();
  const start = (await ask(c, { text: 'one' })).find((e) => e.type === 'chat').data;
  await ask(c, { chatId: start.id, text: 'two' });
  const list = (await chatOf(c, start.id)).messages;
  assert.equal(start.asked, list[0].id);
  const ev = await ask(c, { chatId: start.id, text: 'better', edit: list[2].id });
  assert.equal(ev.at(-1).type, 'done');
  assert.deepEqual(said(await chatOf(c, start.id)), ['one', 'Answer 1 to one', 'better', 'Answer 3 to better']);
  const again = await ask(c, { chatId: start.id, text: 'new start', edit: list[0].id });
  assert.equal(again.find((e) => e.type === 'chat').data.title, 'New start');
  assert.deepEqual(said(await chatOf(c, start.id)), ['new start', 'Answer 4 to new start']);
  // An answer, or a message of another chat, can't be changed.
  const answer = (await chatOf(c, start.id)).messages[1].id;
  assert.equal((await c('POST', '/api/ask', { mode: 'chat', model: 'auto', chatId: start.id, text: 'x', edit: answer })).status >= 400, true);
  assert.equal((await chatOf(c, start.id)).messages.length, 2);
});

test('in Build the files go along with the answer, and back with an earlier message', async () => {
  const c = await fresh();
  let color = 'red';
  behave.say = () => page(color);
  const build = (body) => ask(c, { mode: 'build', ...body });
  const id = (await build({ text: 'make a red page with the word hi on it and nothing else' })).find((e) => e.type === 'chat').data.id;
  const now = async () => /background:(\w+)/.exec((await chatOf(c, id)).files[0].content)[1];
  assert.equal(await now(), 'red');
  await wait(5); color = 'blue'; await build({ chatId: id, text: 'make it blue' });
  assert.equal(await now(), 'blue');
  await wait(5); color = 'green'; const end = (await build({ chatId: id, redo: true })).at(-1).data;
  assert.equal(await now(), 'green');
  await c('PATCH', `/api/chats/${id}/messages/${end.id}`, { show: end.turns[0] });
  assert.equal(await now(), 'blue');
  const second = (await chatOf(c, id)).messages[2].id;
  await wait(5); color = 'pink'; await build({ chatId: id, text: 'make it pink', edit: second });
  assert.equal(await now(), 'pink');
  assert.equal((await chatOf(c, id)).messages.length, 4);
  assert.ok(told.some((x) => x.chat === id), 'the desktop hears that an app is ready');
});

test('files in a chat go along with every question after them', async () => {
  const c = await fresh(); numbered();
  const id = (await ask(c, { text: 'what is the code?', docs: [{ name: 'Letter.pdf', text: 'The code is 7788.' }] })).find((e) => e.type === 'chat').data.id;
  assert.match(seen.at(-1).messages[0].content, /<files_from_the_user>\n\[Letter\.pdf\]\nThe code is 7788\./);
  await ask(c, { chatId: id, text: 'and again?' });
  assert.match(seen.at(-1).messages[0].content, /The code is 7788/);
  const m = (await chatOf(c, id)).messages[0];
  assert.deepEqual(m.docs, [{ name: 'Letter.pdf', size: 17 }]);
  // Changing the message keeps its file without sending it again.
  await ask(c, { chatId: id, text: 'what does it say?', docs: [{ name: 'Letter.pdf' }], edit: m.id });
  assert.match(seen.at(-1).messages[0].content, /The code is 7788/);
  const last = (await chatOf(c, id)).messages[0];
  await ask(c, { chatId: id, text: 'without it', docs: [], edit: last.id });
  assert.ok(!seen.at(-1).messages[0].content.includes('7788'));
  assert.equal((await c('POST', '/api/ask', { mode: 'chat', model: 'auto', text: 'x', docs: [{ name: '.env', text: 'KEY=1' }] })).status, 400);
});

test('of a long file the parts that fit the question go along', () => {
  let text = '';
  for (let i = 1; i < 900; i++) text += `Chapter ${i}. This part is about topic number ${i} and says ordinary things about it, at some length.\n\n${i === 612 ? 'The zebra lives in Utrecht and is called Marius.\n\n' : ''}`;
  const message = { docs: okDocs([{ name: 'Book.txt', text }, { name: 'note.txt', text: 'Short.' }]) };
  const block = docsBlock(pickDocs([message], 'where does the zebra live?', 12000));
  assert.match(block, /Marius/);
  assert.match(block, /Book\.txt, only the parts/);
  assert.match(block, /\[note\.txt\]\nShort\./);
  assert.ok(block.length < 14000);
  // About all of it: from the start to the end.
  const all = docsBlock(pickDocs([message], 'summarize this', 12000));
  assert.match(all, /Chapter 1\./);
  assert.match(all, /Chapter 89\d\./);
  // Two with the same name: the newest one.
  assert.equal(pickDocs([{ docs: [{ name: 'a', text: 'old' }] }, { docs: [{ name: 'a', text: 'new' }] }], 'x', 100)[0].text, 'new');
});

test('a long chat is summed up by a free AI before it forgets its start', async () => {
  const c = await fresh();
  behave.say = (q, sys) => (/shorten/i.test(sys) ? 'The code word is BANANA.' : 'Noted.');
  let id;
  for (let i = 0; i < 8; i++) {
    const ev = await ask(c, { chatId: id, text: `part ${i}. ${'I like green and the code word is BANANA. '.repeat(90)}` });
    id ||= ev.find((e) => e.type === 'chat').data.id;
  }
  const { json } = await c('GET', `/api/chats/${id}/compact`);
  assert.match(json.summary, /BANANA/);
  assert.ok(json.summary_to > 0);
  await ask(c, { chatId: id, text: 'what is the code word?' });
  assert.ok(seen.some((b) => JSON.stringify(b.messages).includes('The code word is BANANA.') && /what is the code word/.test(JSON.stringify(b.messages.at(-1)))));
});

test('an answer that reached its longest says so', async () => {
  const c = await fresh();
  behave.say = 'This is only the first half'; behave.cut = true;
  const end = (await ask(c, { text: 'write a very long story' })).at(-1).data;
  assert.equal(end.cut, true);
  behave.cut = false;
  assert.equal((await ask(c, { chatId: undefined, text: 'and a short one' })).at(-1).data.cut, undefined);
});

test('earlier answers survive a backup', async () => {
  const c = await fresh(); numbered();
  const id = (await ask(c, { text: 'keep me' })).find((e) => e.type === 'chat').data.id;
  await ask(c, { chatId: id, redo: true });
  const cookie = (await fetch(app.open, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
  const headers = { Origin: app.url, cookie };
  const file = Buffer.from(await (await fetch(`${app.url}/api/backup`, { headers })).arrayBuffer());
  db.exec('DELETE FROM users');
  assert.equal((await fetch(`${app.url}/api/backup`, { method: 'POST', headers, body: file })).status, 200);
  const d = await client();
  const chat = await chatOf(d, (await d('GET', '/api/chats')).json[0].id);
  assert.deepEqual(said(chat), ['keep me', 'Answer 2 to keep me']);
  assert.equal(chat.messages[1].turns.length, 2);
});

test('thoughts are kept apart from the answer, wherever the text is cut', () => {
  const whole = '<think>Let me see. a < b</think>\n\nThe answer is <b>4</b> and <think> stays.';
  for (let size = 1; size < 12; size++) {
    const split = thinkSplitter();
    let think = ''; let text = '';
    const pieces = whole.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g'));
    pieces.forEach((p, i) => { for (const x of split(p, i === pieces.length - 1)) { think += x.think || ''; text += x.text || ''; } });
    assert.equal(think.trim(), 'Let me see. a < b', `in pieces of ${size}`);
    assert.equal(text.trim(), 'The answer is <b>4</b> and <think> stays.', `in pieces of ${size}`);
  }
});

test('formulas and addresses with brackets show as they should', () => {
  assert.match(markdown('So \\(x^2\\) it is.'), /<msup><mi>x<\/mi>/);
  assert.match(markdown('\\[\n\\frac{1}{2}\n\\]'), /<div class="math"><math display="block">/);
  assert.match(math('\\begin{cases} 1 & x>0 \\\\ 0 & x<0 \\end{cases}', true), /<mtable/);
  // Money, code and what isn't known stay as they were.
  assert.equal(markdown('It costs $5 and $10.'), '<p>It costs $5 and $10.</p>');
  assert.match(markdown('`\\(x\\)`'), /<code>\\\(x\\\)<\/code>/);
  assert.match(markdown('\\(\\nonsense{x}\\)'), /nonsense/);
  assert.ok(!math('<img src=x onerror=alert(1)>', false)?.includes('<img'));
  assert.ok(!markdown('\\(\\text{<img src=x onerror=alert(1)>}\\)').includes('<img'));
  assert.match(markdown('[M](https://en.wikipedia.org/wiki/Mercury_(planet))'), /href="https:\/\/en\.wikipedia\.org\/wiki\/Mercury_\(planet\)"/);
  assert.match(markdown('(see https://a.example/x)'), /href="https:\/\/a\.example\/x"/);
  const began = performance.now();
  markdown(`${'\\('.repeat(4000)} ${'$x'.repeat(4000)} https://a.b/${'('.repeat(4000)}`);
  assert.ok(performance.now() - began < 1500, 'strange text does not hang the window');
});
