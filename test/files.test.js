// Files next to a chat with their versions, compacting, project files and skills.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app, ask, fresh } from './helper.js';
import { behave, seen } from './mock.js';
import { adopt } from '../server/files.js';
import { cutUp, searchWords } from '../server/knowledge.js';
import { count, sideBySide, words } from '../public/diff.js';
import { isSecret, worthReading } from '../public/readable.js';

test('two versions are compared by line and by word', () => {
  const rows = sideBySide('a\nold line here\nc', 'a\nnew line here\nc\nd');
  assert.deepEqual(rows.map((r) => r.kind), ['same', 'change', 'same', 'change']);
  assert.deepEqual(count(rows), { added: 2, removed: 1 });
  assert.deepEqual(words('old line here', 'new line here'), [[['old', true], [' line here', false]], [['new', true], [' line here', false]]]);
  assert.deepEqual(count(sideBySide('', 'x')), { added: 1, removed: 0 });
});

test('a whole diagram or table in an answer becomes a file, example code does not', () => {
  const flow = '```mermaid\nflowchart TD\n  A --> B\n  B --> C\n```';
  assert.match(adopt(`Look:\n${flow}`, []), /<file path="diagram\.mmd">\nflowchart TD/);
  assert.match(adopt(flow, [{ path: 'steps.mmd', content: 'flowchart TD\n  A --> B' }]), /path="steps\.mmd"/, 'a changed copy is the next version');
  for (const t of ['```js\nlet a = 1;\n```', '```html\n<b>hi</b>\n```', `<file path="a.md">\n${flow}\n</file>`]) assert.equal(adopt(t, []), t);
});

test('every change to a file is kept, and older versions open closed off', async () => {
  const c = await fresh();
  behave.say = 'Sure.\n<file path="page.html">\n<h1>One</h1>\n</file>';
  const ev = await ask(c, { text: 'make a page' });
  behave.say = null;
  const { id } = ev[0].data;
  assert.equal(ev.at(-1).data.versions['page.html'], 1);
  assert.equal((await c('PUT', `/api/chats/${id}/files`, { path: 'page.html', content: '<h1>Two</h1>' })).json.n, 2);
  assert.equal((await c('PUT', `/api/chats/${id}/files`, { path: 'page.html', content: '<h1>Two</h1>' })).json.n, 2, 'the same again is no new version');
  assert.equal((await c('PUT', `/api/chats/${id}/files`, { path: '../out.html', content: 'x' })).status, 400);
  const all = (await c('GET', `/api/chats/${id}/versions?path=page.html`)).json;
  assert.deepEqual(all.map((v) => [v.n, v.by === 'you']), [[1, false], [2, true]]);

  const { url } = (await c('POST', `/api/chats/${id}/preview`, { path: 'page.html', version: 1 })).json;
  const page = await fetch(app.url + url);
  assert.match(await page.text(), /One/);
  const rules = page.headers.get('content-security-policy');
  assert.ok(rules.startsWith('sandbox') && !rules.includes('allow-same-origin') && !rules.includes('https:'), 'a page in a chat can not reach the internet');
  const viewer = (await fetch(`${app.url}/viewer/diagram.html`)).headers.get('content-security-policy');
  assert.ok(viewer.startsWith('sandbox') && !viewer.includes('allow-same-origin') && !viewer.includes('connect-src'));
});

test('compacting swaps the earlier turns for a summary, and can be undone', async () => {
  const c = await fresh();
  let id;
  for (const text of ['My shop sells bikes. ', 'The budget is 400 euros. ', 'What about lights? ', 'And locks? ']) id = (await ask(c, { chatId: id, text: text.repeat(40) }))[0].data.id;
  behave.say = 'Bike shop, budget 400 euros.';
  const done = await c('POST', `/api/chats/${id}/compact`, { model: 'auto' });
  behave.say = null;
  assert.equal(done.status, 200);
  assert.ok(done.json.after < done.json.before);
  seen.length = 0;
  await ask(c, { chatId: id, text: 'so what do you advise me to buy first?' });
  const sent = JSON.stringify(seen.at(-1).messages);
  assert.ok(sent.includes('Bike shop, budget 400 euros.') && !sent.includes('My shop sells bikes. My shop'));
  assert.equal((await c('GET', `/api/chats/${id}`)).json.messages.length, 10, 'nothing is lost');
  assert.ok((await c('GET', `/api/chats/${id}/context`)).json.sent > 0);
  await c('DELETE', `/api/chats/${id}/compact`);
  assert.equal((await c('GET', `/api/chats/${id}/context`)).json.summary, '');
  const short = (await ask(c, { text: 'hello there my friend' }))[0].data.id;
  assert.equal((await c('POST', `/api/chats/${short}/compact`, { model: 'auto' })).status, 409);
});

test('only the parts of a project file that fit a question go along', async () => {
  assert.ok(isSecret('.env') && isSecret('keys/server.pem') && !isSecret('src/app.js'));
  assert.ok(worthReading('src/app.js', 10) && !worthReading('node_modules/a/index.js', 10) && !worthReading('package-lock.json', 10));
  assert.deepEqual(cutUp('a.txt', 'one\fpage two').map((p) => p.place), ['page 1', 'page 2']);
  assert.ok(searchWords('What are the contracts about?').includes('"contrac"*') && !searchWords('What are the contracts?').includes('"the"'));

  const c = await fresh();
  const { id } = (await c('POST', '/api/projects', { name: 'Shop' })).json;
  const filler = Array.from({ length: 60 }, (_, i) => `## Part ${i}\n${`Plain words about topic ${i}. `.repeat(20)}`).join('\n\n');
  const add = await c('POST', `/api/projects/${id}/knowledge`, { name: 'handbook.md', kind: 'file', files: [{ path: 'handbook.md', text: `${filler}\n\n## Returns\nA zebra helmet can be returned within 45 days.` }, { path: '.env', text: 'KEY=1' }] });
  assert.equal(add.json.files, 1);
  seen.length = 0;
  const end = (await ask(c, { projectId: id, text: 'How long can a customer return a zebra helmet?' })).at(-1).data;
  const sent = JSON.stringify(seen.at(-1).messages);
  assert.ok(sent.includes('within 45 days') && !sent.includes('KEY=1') && sent.length < 40000);
  const hit = end.passages.find((p) => p.place === 'Returns');
  assert.match((await c('GET', `/api/projects/${id}/passages/${hit.id}`)).json.text, /45 days/);
  assert.equal((await c('POST', `/api/projects/${id}/knowledge`, { name: 'scan.pdf', kind: 'pdf', files: [{ path: 'scan.pdf', text: ' ' }] })).status, 400);
});

test('skills: three to start with, your own, and used for a question', async () => {
  const c = await fresh();
  assert.deepEqual((await c('GET', '/api/skills')).json.map((s) => s.name), ['Code review', 'Spec writer', 'UX critique']);
  assert.equal((await c('POST', '/api/skills', { name: 'Empty' })).status, 400);
  const mine = (await c('POST', '/api/skills', { name: 'Pirate', prompt: 'Answer like a pirate captain.', web: false })).json;
  seen.length = 0;
  await ask(c, { text: 'How do I tie a good strong knot?', skill: mine.id });
  assert.ok(JSON.stringify(seen.at(-1).messages).includes('Answer like a pirate captain.'));
  assert.equal((await c('PATCH', `/api/skills/${mine.id}`, { name: 'Captain' })).json.prompt, mine.prompt);
  await c('DELETE', `/api/skills/${mine.id}`);
  assert.equal((await c('GET', '/api/skills')).json.length, 3);
});
