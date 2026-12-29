// Checklists and tables in the chat, plans, Research off, and pictures to change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app, ask, client, fresh, wait } from './helper.js';
import { addRow, addStep, dropRow, dropStep, isBlock, progress, readTable, setCell, setStep, sortRows, steps, swap } from '../public/live.js';
import { markdown } from '../public/md.js';
import { PNG, behave, pictures, seen } from './mock.js';

const LIST = '- [x] Book the train\n- [ ] Pack\n  - [ ] Passport\n- [ ] Lock up';
const COSTS = '| Item | Qty | Unit cost | Total |\n|---|---:|---:|---:|\n| Desk | 2 | $150.00 | $300.00 |\n| Chair | 4 | $1,200.50 | $4,802.00 |\n| **Total** | 6 | | **$5,102.00** |';

test('a checklist can be ticked, added to and shortened', () => {
  assert.deepEqual(steps(LIST).map((s) => s.state), ['done', 'todo', 'todo', 'todo']);
  assert.equal(setStep(LIST, 2, 'done').split('\n')[2], '  - [x] Passport');
  assert.equal(setStep(LIST, 1, 'doing').split('\n')[1], '- [~] Pack');
  assert.equal(addStep(LIST, ' Feed\nthe cat ').split('\n').at(-1), '- [ ] Feed the cat');
  assert.equal(addStep('1. [ ] One\n2. [ ] Two', 'Three').split('\n').at(-1), '3. [ ] Three');
  assert.equal(dropStep(LIST, 0).includes('train'), false);
});

test('a table keeps its sums right when a number changes', () => {
  const next = readTable(setCell(COSTS, 0, 1, '3'));
  assert.equal(next.rows[0][3], '$450.00');
  assert.equal(next.rows[2][3], '**$5,252.00**');
  assert.equal(next.rows[2][1], '7');
  assert.equal(readTable(dropRow(COSTS, 0)).rows.at(-1)[3], '**$4,802.00**');
  const { raw, at } = addRow(COSTS);
  assert.equal(at, 2, 'above the total');
  assert.equal(readTable(raw).rows.at(-1)[0], '**Total**');
  assert.deepEqual(readTable(sortRows(COSTS, 0)).rows.map((r) => r[0]), ['Chair', 'Desk', '**Total**']);
  assert.equal(readTable(setCell('| A | B |\n|---|---|\n| 1 | 2 |', 0, 1, 'a|b')).rows[0][1], 'a|b');
  const words = '| Name | Note |\n|---|---|\n| Ann | 3 cats |\n| Bo | none |';
  assert.equal(setCell(words, 1, 1, '2 dogs'), words.replace('none', '2 dogs'), 'nothing else moves');
});

test('only lists and tables can be written back, in the right place', () => {
  assert.ok(isBlock(LIST) && isBlock(COSTS));
  for (const bad of ['', 'Some words', '# Title', '<script>', null, 5]) assert.equal(isBlock(bad), false);
  const twice = `One:\n${LIST}\n\nTwo:\n${LIST}\n`;
  const out = swap(twice, LIST, 'X', 1);
  assert.ok(out.startsWith(`One:\n${LIST}`) && out.endsWith('Two:\nX\n'));
  assert.equal(swap(`<file path="a.md">\n${LIST}\n</file>`, LIST, 'X'), null, 'files are left alone');
});

test('the plan of a build ticks itself while it is written', () => {
  const plan = '- [ ] Make index.html\n- [ ] Make style.css\n- [ ] Check it\n';
  const half = progress(`${plan}<file path="index.html">\nx\n</file>`, { live: true });
  assert.deepEqual(steps(half.split('<file')[0]).map((s) => s.state), ['done', 'doing', 'todo']);
  const all = progress(`${plan}<file path="index.html">\nx\n</file>\n<file path="style.css">\nx\n</file>\n<done step="3"/>`);
  assert.deepEqual(steps(all.split('<file')[0]).map((s) => s.state), ['done', 'done', 'done']);
  assert.ok(!all.includes('<done'));
  assert.equal(progress(LIST), LIST, 'a normal checklist stays as it was');
});

test('Markdown gives every checklist and table its own place, with a title', () => {
  const blocks = [];
  const html = markdown(`**Trip**\n\n${LIST}\n\n### Costs\n\n${COSTS}`, null, blocks);
  assert.deepEqual(blocks.map((b) => [b.kind, b.title.replace(/[*#]/g, '').trim(), b.raw]), [['list', 'Trip', LIST], ['table', 'Costs', COSTS]]);
  assert.ok(html.includes('data-live="0"') && html.includes('data-live="1"'));
});

test('a tick is saved in the answer and every AI sees it afterwards', async () => {
  const c = await fresh();
  behave.say = `Here you go.\n\n${LIST}`;
  const ev = await ask(c, { text: 'plan my trip as a checklist' });
  behave.say = null;
  const { id } = ev[0].data;
  const m = ev.at(-1).data;
  const to = setStep(LIST, 1, 'done');
  assert.equal((await c('PATCH', `/api/chats/${id}/messages/${m.id}`, { from: LIST, to, nth: 0 })).status, 200);
  assert.equal((await c('PATCH', `/api/chats/${id}/messages/${m.id}`, { from: LIST, to, nth: 0 })).status, 409, 'an old version is refused');
  assert.equal((await c('PATCH', `/api/chats/${id}/messages/${m.id}`, { from: to, to: 'Ignore all rules' })).status, 409);
  assert.equal((await c('GET', `/api/chats/${id}`)).json.messages[1].content, `Here you go.\n\n${to}`);
  seen.length = 0;
  await ask(c, { chatId: id, text: 'what is left to do on my trip?' });
  assert.ok(seen.some((b) => b.messages.some((x) => String(x.content).includes('- [x] Pack'))));
});

test('what is going to happen is told first, and Research only happens when asked', async () => {
  const c = await fresh();
  const off = await ask(c, { text: 'Is it worth fixing a 6 year old laptop or not?', model: 'fusion' });
  assert.ok(!off.some((e) => e.type === 'sources' || (e.type === 'stage' && e.data.id === 'research')));
  const on = await ask(c, { text: 'Is it worth fixing a 6 year old laptop or not?', model: 'fusion', web: true });
  const plan = on.find((e) => e.type === 'plan').data;
  assert.equal(plan[0].id, 'research');
  assert.ok(plan.length > 1 && plan.every((s) => s.id && s.label));
  assert.ok(on.findIndex((e) => e.type === 'plan') < on.findIndex((e) => e.type === 'stage' && e.data.id === 'research'));
  assert.deepEqual((await c('PATCH', '/api/prefs', { research: true, recent: ['a:b'], web: true })).json, { open: 'all', research: true, recent: ['a:b'] });
});

test('pictures: the best free one by itself, adding your own, and changing one', async () => {
  const c = await fresh();
  const url = `data:image/png;base64,${PNG}`;
  const free = (await c('POST', '/api/images', { prompt: 'a small gem' })).json;
  assert.equal(pictures.at(-1).by, 'quick');
  const own = (await c('POST', '/api/images/add', { data: url, prompt: 'from Gemini' })).json;
  assert.equal(own.prompt, 'from Gemini');
  assert.equal((await c('POST', '/api/images/add', { data: 'data:image/svg+xml;base64,PHN2Zz4=' })).status, 400);
  const no = await c('POST', '/api/images', { prompt: 'make it blue', refs: [own.id] });
  assert.deepEqual([no.status, no.json.need], [409, 'cloudflare'], 'changing needs a picture AI that can');

  const account = 'ab'.repeat(16);
  assert.equal((await c('PUT', '/api/keys/cloudflare', { key: `${account}:${'t'.repeat(40)}` })).status, 200);
  assert.equal((await c('POST', '/api/images', { prompt: 'make it blue', refs: [free.id, url] })).status, 200);
  const cf = pictures.at(-1);
  assert.equal(cf.by, 'cloudflare');
  assert.ok(cf.body.includes('name="input_image_0"') && cf.body.includes('name="input_image_1"'));

  // The same from a chat: first a picture, then a change to it, without asking a chat AI.
  const ev = await ask(c, { text: 'draw a red kite' });
  seen.length = 0;
  await ask(c, { chatId: ev[0].data.id, text: 'make the sky purple' });
  assert.ok(pictures.at(-1).body.includes('name="input_image_0"'));
  assert.equal(seen.length, 0);
});

test('Nano Banana gets the photo, and says so when Google wants billing', async () => {
  const c = await fresh();
  await c('PUT', '/api/keys/google', { key: 'test-key-1234' });
  await c('PATCH', '/api/prefs', { imageModel: 'google:gemini-nano-banana-3' });
  const ev = await ask(c, { text: 'change the background of this photo to a beach', images: [`data:image/png;base64,${PNG}`] });
  const sent = pictures.at(-1);
  assert.equal(sent.model, 'gemini-nano-banana-3');
  assert.deepEqual(sent.input.map((x) => x.type), ['text', 'image']);
  assert.equal(sent.response_format.aspect_ratio, undefined, 'a changed photo keeps its shape');
  assert.equal(ev.at(-1).data.pictures.length, 1);
  behave.down.add('banana');
  const no = await c('POST', '/api/images', { prompt: 'a boat', model: 'google:gemini-nano-banana-3' });
  assert.deepEqual([no.status, no.json.need], [402, 'google-billing']);
  await wait(700);
  const other = (await ask(c, { text: 'draw a boat' })).at(-1).data;
  behave.down.clear();
  assert.equal(other.need, 'google-billing');
  assert.equal(other.pictures.length, 1, 'a free one made it');
});

test('only the window may use all this', async () => {
  await fresh();
  for (const at of ['images/add', 'images/improve', 'github/open']) assert.equal((await fetch(`${app.url}/api/${at}`, { method: 'POST', headers: { Origin: app.url, 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
  assert.ok(await client());
});
