// Research: opening pages, choosing what fits, new before old, filling gaps, checking and asking first.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { fresh, ask, app, events } from './helper.js';
import { behave, opened, pages, seen } from './mock.js';

const { readHtml, dayOf } = await import('../server/html.js');
const { PAGES, isPublic, mayOpen, readPages } = await import('../server/pages.js');
const { choose, correct, newness, pieces, readPlan, realCites, resting, searchFor } = await import('../server/research.js');

const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const filler = (about, n = 6) => Array.from({ length: n }, (_, i) => `<p>${about} paragraph ${i} tells a little more about this subject, in enough words to look like a real article that somebody wrote.</p>`).join('');
const page = (title, body, { date } = {}) => `<!doctype html><html><head><title>${title} | The Site</title><meta property="og:site_name" content="The Site">${date ? `<meta property="article:published_time" content="${date}">` : ''}</head>
<body><header><a href="/">Home</a></header><nav><ul><li><a href="/a">Menu one</a></li><li><a href="/b">Menu two</a></li></ul></nav><div class="cookie-banner">We use cookies, accept them all</div><main><h1>${title}</h1>${body}</main><footer>Footer words</footer><script>var secret = "<p>script words</p>";</script></body></html>`;
const textOf = (ev) => ev.findLast((e) => e.type === 'done').data.content;
const clean = () => { for (const k of ['plan', 'wrong', 'found', 'say']) behave[k] = null; pages.clear(); resting.clear(); opened.length = 0; seen.length = 0; };

test('the text of a page comes without menus, cookie notes and scripts', () => {
  const r = readHtml(page('Heat pumps &amp; cost', `<h2>Price in 2026</h2><p>A pump costs &euro;4,000 to&nbsp;&#8364;9,000.</p><table><tr><th>Type</th><th>Price</th></tr><tr><td>Hybrid</td><td>4000</td></tr></table><ul><li>First</li><li>Second <b>point</b></li></ul>${filler('Pump')}`, { date: '2026-11-02T10:00:00Z' }));
  assert.equal(r.title, 'Heat pumps & cost | The Site');
  assert.equal(r.site, 'The Site');
  assert.equal(r.date, '2026-11-02');
  assert.match(r.text, /## Price in 2026\n[\s\S]*A pump costs €4,000 to €9,000\./);
  assert.match(r.text, /Hybrid \| 4000/);
  assert.match(r.text, /- First\n[\s\S]*- Second point/);
  assert.doesNotMatch(r.text, /Menu one|cookies|Footer|script words|secret/);
});

test('odd pages still give their text', () => {
  const words = 'These are the words of the article that somebody wanted to read. '.repeat(12);
  assert.match(readHtml(`<div class="with-sidebar page"><p>${words}</p></div>`).text, /words of the article/, 'a wrapper that is named after a side bar');
  assert.match(readHtml(`<nav><a href="/">x</a><p>${words}</p>`).text, /words of the article/, 'a menu that never ends');
  assert.match(readHtml(`<p title="a > b">${words}</p><p>1 < 2 and 3 > 2</p>`).text, /1 < 2 and 3 > 2/);
  for (const bad of ['', '<', '<<<>>>', '<!--', '<script>', '<p class="', `<${'a'.repeat(50000)}`, '<main><main></article>', '&#xffffffff; &#0; &bogus;']) assert.equal(typeof readHtml(bad).text, 'string');
  const t = Date.now();
  readHtml('<a href="'.repeat(60000));
  readHtml('<div class="menu">'.repeat(60000));
  assert.ok(Date.now() - t < 3500, `hostile pages take ${Date.now() - t} ms`);
  assert.equal(dayOf('not a date'), undefined);
  assert.equal(dayOf('2999-01-01'), undefined, 'a date that has yet to come is wrong');
});

test('only public addresses are opened', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.169.254', '100.64.1.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '2002:7f00:1::', '2001:db8::1', 'nonsense']) assert.equal(isPublic(ip), false, ip);
  for (const ip of ['93.184.215.14', '1.1.1.1', '2606:4700:4700::1111', '2a00:1450:400e::8a']) assert.equal(isPublic(ip), true, ip);
  for (const u of ['file:///c:/x', 'http://localhost/', 'http://127.1/', 'http://2130706433/', 'http://[::1]/', 'http://192.168.1.1/', 'http://router.local/', 'http://example.com:8080/', 'http://me:pw@example.com/', 'http://intranet/', 'ftp://example.com/', 'nope']) assert.equal(mayOpen(u), false, u);
  assert.equal(mayOpen('https://example.com/a?b=c'), true);
  const { via } = PAGES;
  PAGES.via = null;
  opened.length = 0;
  try { assert.equal((await readPages([`${app.url}/api/state`, via.replace('127.0.0.1', 'localhost')], { ms: 2000 })).size, 0); } finally { PAGES.via = via; }
  assert.equal(opened.length, 0);
});

test('packed pages, redirects and other alphabets are read, and slow or broken ones are left behind', async () => {
  clean();
  const at = (n) => `https://a.example/${n}`;
  const body = page('Packed', filler('Zipped'));
  pages.set(at('gzip'), (res) => { res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' }); res.end(zlib.gzipSync(body)); });
  pages.set(at('br'), (res) => { res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'br' }); res.end(zlib.brotliCompressSync(body)); });
  pages.set(at('moved'), (res) => { res.writeHead(301, { Location: '/new' }); res.end(); });
  pages.set(at('new'), page('Moved here', filler('Moved')));
  pages.set(at('loop'), (res) => { res.writeHead(302, { Location: '/loop' }); res.end(); });
  pages.set(at('latin'), (res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=iso-8859-1' }); res.end(Buffer.from(page('Café', filler('Crème brûlée')), 'latin1')); });
  pages.set(at('slow'), () => {});
  pages.set(at('broken'), (res) => { res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' }); res.end('not gzip'); });
  pages.set(at('video'), (res) => { res.writeHead(200, { 'Content-Type': 'video/mp4' }); res.end('x'); });
  pages.set(at('empty'), '<html><body><div id="root"></div></body></html>');
  pages.set(at('pdf'), (res) => { res.writeHead(200, { 'Content-Type': 'application/pdf' }); res.end('%PDF-1.4 broken'); });
  const got = await readPages([...pages.keys()], { ms: 2500 });
  assert.deepEqual([...got.keys()].map((u) => u.split('/').pop()).sort(), ['br', 'gzip', 'latin', 'moved', 'new']);
  assert.match(got.get(at('moved')).text, /Moved paragraph/);
  assert.match(got.get(at('latin')).text, /Crème brûlée/);
});

test('nothing is kept from an earlier question: every page is opened again', async () => {
  clean();
  pages.set('https://a.example/live', page('Live', filler('Old words')));
  await readPages(['https://a.example/live'], { ms: 2000 });
  pages.set('https://a.example/live', page('Live', filler('New words')));
  assert.match((await readPages(['https://a.example/live'], { ms: 2000 })).get('https://a.example/live').text, /New words/);
  assert.equal(opened.length, 2);
});

const found = (url, text, more = {}) => ({ title: url, url, text: text.slice(0, 200), page: more.page === false ? undefined : { text }, queries: new Set([0]), place: 0, ...more });
const long = (words, about) => `${Array.from({ length: 12 }, (_, i) => `Something else entirely number ${i} about gardens, music and long walks along the sea with friends.`).join('\n\n')}\n\n## ${about}\n${words}`;

test('the part of a page that fits the question is used, not its start', () => {
  const [s] = choose([found('https://a.example/x', long('The battery lasts 1200 cycles before it drops to 80 percent.', 'Battery life'))], 'How many cycles does the battery last?', { keep: 5, room: 900 });
  assert.match(s.text, /Battery life: The battery lasts 1200 cycles/);
  assert.ok(s.text.length <= 900);
  assert.ok(pieces('a'.repeat(5000)).every((p) => p.length <= 1000), 'one endless word is cut too');
});

test('new pages win, and outdated ones are dropped when there are enough new ones', () => {
  const t = (n) => `The newest phone costs ${n} euro in the shop today, says the maker of the phone. ${'Different words here for every page. '.repeat(n % 7)}`;
  const at = (n, days) => found(`https://s${n}.example/`, t(n), { date: daysAgo(days) });
  const list = [at(701, 1500), at(702, 3), at(703, 20), at(704, 9), at(705, 900)];
  const got = choose(list, 'What does the newest phone cost?', { keep: 5, room: 5000, recent: 'month' });
  assert.deepEqual(got.map((s) => s.url).sort(), ['https://s702.example/', 'https://s703.example/', 'https://s704.example/']);
  assert.equal(choose(list.slice(0, 2), 'phone', { keep: 5, room: 5000, recent: 'month' }).length, 2, 'with too few new ones an old page is better than nothing');
  assert.equal(choose(list.slice(0, 2), 'phone', { keep: 5, room: 5000, recent: 'month' })[0].url, 'https://s702.example/');
  assert.ok(newness(daysAgo(5), 'week') > newness(undefined, 'week') && newness(undefined, 'week') > newness(daysAgo(300), 'week'));
});

test('the site of the thing itself goes before others that write about it', () => {
  const t = (n) => `Node.js version 26 is the newest one, says page ${n}. ${'Other words. '.repeat(n)}`;
  assert.equal(choose([found('https://blog.example/', t(1)), found('https://nodejs.org/', t(2)), found('https://more.example/', t(3))], 'What is the newest version of Node.js?', { keep: 5, room: 3000 })[0].url, 'https://nodejs.org/');
});

test('one site or one press release does not fill the list', () => {
  const story = 'The company said on Monday that the factory in the north will open again after a long repair, with two hundred people working there from the first of March and more to follow later this year when the second hall is ready for use.';
  const list = [...[1, 2, 3, 4].map((n) => found(`https://same.example/${n}`, `Factory page ${n}. ${'Own words number '.repeat(n)} about the factory.`)), found('https://b.example/', story), found('https://c.example/', `${story} Copied.`)];
  const got = choose(list, 'factory', { keep: 9, room: 9000 }).map((s) => s.url);
  assert.equal(got.filter((u) => u.includes('same.example')).length, 2);
  assert.equal(got.filter((u) => /[bc]\.example/.test(u)).length, 1);
});

test('answers of the planner and the checker are read with care', () => {
  assert.deepEqual(readPlan('Sure: {"queries":["a"," b ",3,"c"],"points":["p"],"recent":"month"}', 2).queries, ['a', 'b']);
  assert.equal(readPlan('{"queries":["a"],"recent":"constructor"}', 2).recent, null);
  assert.equal(readPlan('no json', 2), null);
  assert.equal(realCites('One [1]. Two [7]. Three [2, 9]. [4](http://x.y) `a`\n```\nb[8]\n```', 3), 'One [1]. Two. Three [2]. [4](http://x.y) `a`\n```\nb[8]\n```');
  const report = '# Title\n\nIt costs 40 euro [1].\n\n- It weighs 2 kilo [2]\n- It is blue [1]\n\n| A | 5 [2] |\n\nEnd.';
  const fix = (wrong) => correct(report, JSON.stringify({ wrong }), 2);
  assert.match(fix([{ line: 1, fix: 'It costs 60 euro [1].' }]).text, /^# Title\n\nIt costs 60 euro \[1\]\.\n/);
  assert.doesNotMatch(fix([{ line: 3, fix: '' }]).text, /blue/);
  assert.equal(fix([{ line: 4, fix: 'no table [2]' }, { line: 1, fix: 'It costs 60 euro.' }, { line: 2, fix: 'two\nlines [1]' }, { line: 99, fix: 'x [1]' }]).fixed, 0, 'what would break the report is not used');
  assert.equal(fix([1, 2, 3].map((line) => ({ line, fix: `Other [${1}]` }))), null, 'nearly everything wrong is a mistake of the checker');
  assert.equal(correct(report, 'hm', 2), null);
});

const world = () => {
  clean();
  behave.found = (q) => (/gap/.test(q) ? [{ title: 'Noise test', url: 'https://noise.example/test', text: 'Heat pump noise measured.' }]
    : [{ title: 'Pump prices', url: 'https://price.example/2026?utm_source=x', date: daysAgo(20), text: 'Heat pump prices.' }, { title: 'Pump prices', url: 'https://www.price.example/2026', text: 'The same page.' }, { title: 'Pump study', url: 'https://study.example/pumps', text: 'Heat pump study preview words.' }]);
  pages.set('https://price.example/2026?utm_source=x', page('Pump prices', `<p>A heat pump costs 5120 euro on average.</p>${filler('Price')}`, { date: daysAgo(20) }));
  pages.set('https://noise.example/test', page('Noise test', `<p>The heat pump made 41 decibel of noise.</p>${filler('Noise')}`));
  behave.plan = (q) => (q.includes('These pages were found') ? '{"queries":["heat pump noise gap"]}' : '{"points":["what it costs","how loud it is"],"queries":["heat pump price 2026","heat pump study"],"recent":"year"}');
};

test('a report opens the pages, fills the gaps, and is checked against them', async () => {
  world();
  const c = await fresh({ open: 'all' });
  behave.say = null;
  const lines = 'It costs 9999 euro [1].\n\nIt makes 41 decibel [2]. Nobody knows more [9].';
  behave.wrong = (q) => { assert.match(q, /1: It costs 9999 euro \[1\]\./); assert.match(q, /costs 5120 euro/); return '{"wrong":[{"line":1,"fix":"It costs 5120 euro on average [1]."}]}'; };
  const real = behave.say;
  behave.say = (q, sys) => (sys.startsWith('You plan web') ? behave.plan(q) : sys.startsWith('You check a report') ? behave.wrong(q) : lines);
  const ev = await ask(c, { text: 'Is a heat pump worth it?', mode: 'research' });
  behave.say = real;
  const end = ev.at(-1).data;
  assert.equal(end.error, undefined);
  assert.deepEqual(end.sources.map((s) => s.url).sort(), ['https://noise.example/test', 'https://price.example/2026?utm_source=x', 'https://study.example/pumps'], 'the same page under two addresses counts once');
  assert.equal(end.sources.filter((s) => s.read).length, 2, 'a page that could not be opened counts as a preview');
  assert.ok(end.queries.includes('heat pump noise gap'));
  const writer = seen.find((b) => /research writer/.test(b.messages[0].content)).messages[0].content;
  assert.match(writer, /A heat pump costs 5120 euro on average/);
  assert.match(writer, /opened just now/);
  assert.match(writer, /The report has to settle:\n- what it costs/);
  assert.match(writer, new RegExp(`Date of the page: ${daysAgo(20)}`));
  assert.match(textOf(ev), /It costs 5120 euro on average \[1\]\.\n\nIt makes 41 decibel \[2\]\. Nobody knows more\.$/);
  assert.ok(end.notes.some((n) => n === '2 lines checked against the sources, 1 corrected'), JSON.stringify(end.notes));
  assert.ok(ev.some((e) => e.type === 'stage' && e.data.label === 'Read 2 pages' && e.data.done));
  assert.ok(!ev.some((e) => e.type === 'read') && end.read === undefined, 'the words of the pages stay out of the message');

  const id = ev[0].data.id;
  const chat = (await c('GET', `/api/chats/${id}`)).json;
  assert.equal(chat.messages.at(-1).read, undefined);
  const n = end.sources.findIndex((s) => s.url.includes('price')) + 1;
  const shown = (await c('GET', `/api/chats/${id}/sources/${end.id}?n=${n}`)).json;
  assert.match(shown.text, /5120 euro/);
  assert.equal((await c('GET', `/api/chats/${id}/sources/${end.id}?n=44`)).status, 404);

  // A question about the report itself needs no new search. One about something else does, and the numbers keep their meaning.
  opened.length = 0; seen.length = 0;
  behave.plan = (q) => { assert.match(q, /There is a report already/); return '{"queries":[]}'; };
  const short = await ask(c, { chatId: id, text: 'Make it shorter' });
  assert.equal(opened.length, 0);
  assert.deepEqual(short.at(-1).data.sources.map((s) => s.url), end.sources.map((s) => s.url));
  assert.equal(seen.length, 2, 'the plan and the answer');
  behave.found = () => [{ title: 'Grants', url: 'https://grant.example/now', text: 'Heat pump grant.' }];
  pages.set('https://grant.example/now', page('Grants', `<p>The grant is 2100 euro.</p>${filler('Grant')}`));
  behave.plan = (q) => (q.includes('These pages') ? '{"queries":[]}' : '{"queries":["heat pump grant"]}');
  const next = (await ask(c, { chatId: id, text: 'And which grants are there now?' })).at(-1).data;
  assert.deepEqual(next.sources.map((s) => s.url), [...end.sources.map((s) => s.url), 'https://grant.example/now']);
  clean();
});

test('Research in a chat reads pages live too, and old numbers do not go along', async () => {
  world();
  const c = await fresh({ open: 'all' });
  const ev = await ask(c, { text: 'What does a heat pump cost?', web: true });
  assert.ok(opened.includes('https://price.example/2026?utm_source=x'));
  assert.equal(seen.length, 2, 'one small request to plan, one to answer');
  assert.match(seen.at(-1).messages[0].content, /costs 5120 euro on average/);
  const before = opened.length;
  behave.say = (q, sys) => (sys.startsWith('You plan web') ? '{"queries":["pump"]}' : 'It costs 5120 euro [1].');
  const id = ev[0].data.id;
  await ask(c, { chatId: id, text: 'Say that again please, what does it cost?', web: true });
  assert.ok(opened.length > before, 'the same question opens the pages again');
  await ask(c, { chatId: id, text: 'And in Belgium, what is it there?', web: false });
  assert.ok(seen.at(-1).messages.some((m) => m.role === 'assistant' && m.content === 'It costs 5120 euro.'));
  clean();
});

test('a new question is not mixed with the one before it, and a failed plan goes to the next AI', async () => {
  const q = (...list) => searchFor(list.map((content) => ({ role: 'user', content })));
  assert.equal(q('sapphire vs sapphire sheet', 'Perplexity vs Sapphire'), 'Perplexity vs Sapphire');
  assert.equal(q('What does a heat pump cost?', 'And in Belgium?'), 'What does a heat pump cost? And in Belgium?');
  world();
  const c = await fresh();
  for (const p of ['google', 'zai']) await c('PUT', `/api/keys/${p}`, { key: 'test-key-1234' });
  let plans = 0;
  behave.say = (t, sys) => (sys.startsWith('You plan web') ? (++plans === 1 ? 'Sorry, what?' : '{"queries":["heat pump price 2026"]}') : 'It costs 5120 euro [1].');
  const end = (await ask(c, { text: 'What does a heat pump cost these days?', web: true })).at(-1).data;
  assert.equal(plans, 2);
  assert.deepEqual(end.queries, ['heat pump price 2026']);
  clean();
});

test('when the web gives nothing, the answer has to say so', async () => {
  clean();
  behave.down.add('exa');
  const real = globalThis.fetch;
  globalThis.fetch = (u, o) => (/wikipedia|tavily/.test(String(u)) ? Promise.reject(new Error('offline')) : real(u, o));
  const c = await fresh({ open: 'all' });
  try {
    const ev = await ask(c, { text: 'Who runs the harbour of Rotterdam?', web: true });
    assert.equal(ev.at(-1).data.error, undefined);
    assert.match(seen.at(-1).messages[0].content, /could not look this up/);
    // The search service works again: nobody has to wait until its rest is over.
    assert.ok(resting.has('exa'));
    behave.down.clear();
    behave.found = () => [{ title: 'Harbour', url: 'https://harbour.example/', text: 'Who runs the harbour of Rotterdam.' }];
    assert.equal((await ask(c, { text: 'Who runs the harbour of Rotterdam now?', web: true })).at(-1).data.sources?.length, 1);
  } finally { globalThis.fetch = real; behave.down.clear(); clean(); }
});

test('a report asks first when the subject can go two ways, and only once', async () => {
  world();
  const c = await fresh({ open: 'all' });
  behave.plan = (q) => (q.includes('"questions"') ? '{"questions":[{"question":"For which house?","answers":["Old house","New house"]}],"queries":["x"],"points":[]}' : '{"queries":["heat pump"],"points":["cost"]}');
  const first = await ask(c, { text: 'heat pumps', mode: 'research' });
  const end = first.at(-1).data;
  assert.deepEqual(end.questions, [{ question: 'For which house?', answers: ['Old house', 'New house'] }]);
  assert.match(end.content, /^Before I start:/);
  assert.equal(opened.length, 0);
  assert.equal(seen.length, 1, 'planning and asking is one request');
  const next = (await ask(c, { chatId: first[0].data.id, text: 'For which house? Old house' })).at(-1).data;
  assert.equal(next.questions, undefined);
  assert.ok(next.sources.length);
  void events;
  clean();
});
