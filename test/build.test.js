// Build: edits, answers that stop halfway, and testing and repairing an app before the user gets it.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { app, ask, client, fresh, setup } from './helper.js';
import { behave, seen } from './mock.js';
import { applyAnswer, applyEdit, cutOffAt, join, missingFiles, readQuestions, remarks, settle } from '../server/build.js';
import { buildRank } from '../server/providers.js';
import { beingWritten, splitBuild, toCopy } from '../public/answer.js';

const file = (path, text) => `<file path="${path}">\n${text}\n</file>`;
const edit = (path, ...pairs) => `<edit path="${path}">\n${pairs.map(([a, b]) => `<find>\n${a}\n</find>\n<replace>\n${b}\n</replace>`).join('\n')}\n</edit>`;
const SHOT = [{ name: 'wide', url: 'data:image/jpeg;base64,/9j/4AAQ' }];

/* A stand-in for the hidden window: what is wrong depends on what the app's files say. */
let opened = [];
let judge = () => [];
const windows = [];
setup.apps = { isOpen: (id) => windows.includes(id), open: async (id, name) => { windows.push(id); windows.name = name; }, close: async (id) => { if (windows.includes(id)) windows.splice(windows.indexOf(id), 1); }, changed: (id) => { windows.changed = id; } };
let pictures = 0;
setup.tester = {
  picture: async (url) => { pictures++; assert.ok(!(await (await fetch(url)).text()).includes('my secret')); return Buffer.from('jpeg'); },
  look: async (url) => {
    const page = await (await fetch(url)).text();
    const js = await (await fetch(new URL('app.js', url))).text();
    opened.push({ page, js });
    return { problems: judge(js, page), shots: SHOT, pressed: 2 };
  },
};
beforeEach(() => { opened = []; judge = () => []; behave.say = null; seen.length = 0; });

const isLook = (sys) => sys.startsWith('You check an app');
const isFix = (q) => q.startsWith('Sapphire ran the app');
const isPlan = (sys) => sys.includes('do NOT write files');
const PAGE = '<!doctype html><html><head><title>T</title></head><body><script src="app.js"></script></body></html>';
/** Answers for each step of a build. */
const script = ({ app: first, fix = [], look = 'OK', change }) => (q, sys) => {
  if (isLook(sys)) return look;
  if (isFix(q)) return fix.length > 1 ? fix.shift() : fix[0];
  if (isPlan(sys)) return 'A plan.';
  return change && !q.includes('and now build it') && sys.includes('Current project files') ? change : first;
};
const build = async (c, body) => ask(c, { mode: 'build', text: 'a counter app', ...body });
const filesOf = async (c, id) => Object.fromEntries((await c('GET', `/api/chats/${id}`)).json.files.map((f) => [f.path, f.content]));

test('an edit replaces one exact piece, also when the spaces are a little off', () => {
  assert.equal(applyEdit('a\nb\nc', 'b', '$& and $1').content, 'a\n$& and $1\nc');
  assert.equal(applyEdit('a\r\nb\r\nc', 'a\nb', 'x').content, 'x\nc');
  assert.equal(applyEdit('if (x) {\n    go();\n    stop();\n}', 'go();\nstop();', 'go();\n  wait();\nstop();').content, 'if (x) {\n    go();\n      wait();\n    stop();\n}');
  assert.match(applyEdit('a\na', 'a', 'b').error, /more than once/);
  assert.match(applyEdit('a', 'zzz', 'b').error, /not in the file/);
  assert.match(applyEdit('a', '  ', 'b').error, /empty/);
});

test('an answer is put into the files, and what does not fit is told', () => {
  const before = new Map([['app.js', 'let a = 1;\nlet b = 2;\n'], ['old.css', 'x']]);
  const { files, broken } = applyAnswer(before, `Done.\n${edit('app.js', ['let a = 1;', 'let a = 5;'], ['let b = 2;', ''])}\n${file('./new.js', '```js\n1\n```')}\n<delete path="old.css"/>\n${edit('gone.js', ['a', 'b'])}\n${edit('app.js', ['nope', 'x'])}`);
  assert.deepEqual([...files], [['app.js', 'let a = 5;\n\n'], ['new.js', '1']]);
  assert.equal(before.get('app.js'), 'let a = 1;\nlet b = 2;\n', 'the old files are left alone');
  assert.equal(broken.length, 2);
  assert.match(broken[0], /gone\.js.*no file with that name/s);
  assert.match(broken[1], /app\.js.*not in the file/s);
  assert.equal(applyAnswer(before, file('../../evil.js', 'x')).files.has('../../evil.js'), false);
});

test('an answer that stopped halfway is joined with the rest', () => {
  assert.equal(cutOffAt(`Hi\n${file('a.js', '1')}`), -1);
  const half = `Hi\n${file('a.js', '1')}\n<file path="b.js">\nconst total = 1 +`;
  assert.equal(half.slice(cutOffAt(half)).split('\n')[0], '<file path="b.js">');
  assert.equal(join(half, ' 2;\n</file>'), `${half} 2;\n</file>`);
  assert.equal(join(half, 'const total = 1 + 2;\n</file>'), `${half} 2;\n</file>`, 'a repeated piece is not doubled');
  assert.equal(join(half, 'Sure:\n<file path="b.js">\nall new\n</file>'), `Hi\n${file('a.js', '1')}\n<file path="b.js">\nall new\n</file>`);
});

test('a page that asks for a file nobody wrote is noticed without opening it', () => {
  const page = '<link rel="stylesheet" href="css/a.css"><script src="./app.js?v=1"></script><img src="data:x"><script src="https://cdn.example/x.js"></script><!-- <img src="no.png"> --><a href="other.html">';
  assert.deepEqual(missingFiles(new Map([['index.html', page], ['app.js', '']])), ['index.html loads css/a.css, but there is no such file.']);
});

test('what an answer shows: edits as changes, whole files as lines, and the file being written', () => {
  const b = splitBuild(`Made it blue.\n${edit('app.js', ['a', 'b'], ['c', 'd'])}\n${edit('app.js', ['e', 'f'])}\n${file('x.css', '1\n2')}\n<edi`);
  assert.equal(b.prose, 'Made it blue.');
  assert.deepEqual(b.files, [{ path: 'app.js', lines: 12, changes: 3, open: false }, { path: 'x.css', lines: 2, changes: undefined, open: false }]);
  assert.equal(toCopy(edit('app.js', ['old', 'new'])), 'new');
  assert.deepEqual(beingWritten('Hi <file path="a.js">\nlet a'), { path: 'a.js', text: 'let a' });
  assert.equal(settle(`x\n${file('a.js', '1')}`, { files: [{ path: 'a.js', content: '$1' }, { path: 'b.js', content: '2' }] }), `x\n${file('a.js', '$1')}\n${file('b.js', '2')}`);
  assert.deepEqual(remarks('OK, looks fine.'), []);
  assert.deepEqual(remarks('Some words\n- The title overlaps the menu\n2. The button is cut off'), ['The title overlaps the menu', 'The button is cut off']);
});

test('the best builders come first', () => {
  const rank = (model, r = 90) => buildRank({ model, rank: r });
  const order = ['gpt-6.3-astra', 'claude-opus-5-6', 'claude-fable-5-2', 'gemini-helium', 'gemini-4-hydrogen', 'glm-5.3'].map((x) => rank(x));
  assert.deepEqual(order, order.toSorted((a, b) => b - a));
  assert.equal(rank('anthropic/claude-opus-5.6'), rank('opus'), 'the same AI through another service');
  assert.equal(rank('somebody-new', 80), 74);
});

test('an app that breaks is repaired before the user gets it', async () => {
  const c = await fresh();
  judge = (js) => (js.includes('boom()') ? ['Error when the app starts: ReferenceError: boom is not defined (app.js, line 1)'] : []);
  behave.say = script({ app: `Here it is.\n${file('index.html', PAGE)}\n${file('app.js', 'boom();\nlet n = 0;')}`, fix: [edit('app.js', ['boom();', 'const ok = 1;'])] });
  const ev = await build(c);
  const end = ev.at(-1).data;
  assert.equal(end.error, undefined);
  assert.deepEqual(end.check.fixed, ['Error when the app starts: ReferenceError: boom is not defined (app.js, line 1)']);
  assert.deepEqual([end.check.left, end.check.tested, end.check.looked], [[], true, true]);
  const now = await filesOf(c, ev[0].data.id);
  assert.equal(now['app.js'], 'const ok = 1;\nlet n = 0;');
  assert.ok(end.content.includes('const ok = 1;') && !end.content.includes('boom()'), 'the answer shows the repaired file');
  assert.deepEqual(end.versions, { 'index.html': 1, 'app.js': 1 }, 'the broken one never becomes a version');
  assert.equal(ev.filter((e) => e.type === 'draft').length, 2, 'the app can be seen before and after the repair');
  const fix = seen.find((b) => JSON.stringify(b.messages.at(-1)).includes('Sapphire ran the app'));
  assert.ok(JSON.stringify(fix).includes('boom is not defined') && fix.messages[0].content.includes('boom();'), 'the AI gets the problem and the newest files');
  assert.ok(opened[0].page.includes('sapphirePreview'), 'opened the same way as the preview');
});

test('what cannot be repaired is told, and the best version stays', async () => {
  const c = await fresh();
  judge = (js) => (js.includes('fine') ? [] : js.includes('worse') ? ['one', 'two'] : ['one']);
  behave.say = script({ app: `${file('index.html', PAGE)}\n${file('app.js', 'let first;')}`, fix: [file('app.js', 'worse')] });
  const ev = await build(c);
  const end = ev.at(-1).data;
  assert.deepEqual([end.check.fixed, end.check.left], [[], ['one']]);
  assert.equal((await filesOf(c, ev[0].data.id))['app.js'], 'let first;');
  assert.ok(!seen.some((b) => isLook(b.messages[0].content)), 'no look at an app that is broken');
});

test('a new app is looked at, and a nicer look never costs a working app', async () => {
  const c = await fresh();
  const base = `${file('index.html', PAGE)}\n${file('app.js', 'let plain;')}`;
  behave.say = script({ app: base, look: '- The title is cut off on the phone', fix: [edit('app.js', ['let plain;', 'let pretty;'])] });
  let ev = await build(c);
  assert.deepEqual(ev.at(-1).data.check.polished, ['The title is cut off on the phone']);
  assert.equal((await filesOf(c, ev[0].data.id))['app.js'], 'let pretty;');
  assert.ok(seen.some((b) => isLook(b.messages[0].content) && b.messages[1].content.some((p) => p.type === 'image_url')), 'the pictures go along');

  judge = (js) => (js.includes('pretty') ? ['broken now'] : []);
  behave.say = script({ app: base, look: '- The title is cut off on the phone', fix: [edit('app.js', ['let plain;', 'let pretty;']), 'I cannot.'] });
  ev = await build(c);
  const { check } = ev.at(-1).data;
  assert.deepEqual([check.polished, check.fixed, check.left], [undefined, [], []]);
  assert.equal((await filesOf(c, ev[0].data.id))['app.js'], 'let plain;');

  // The same when the AI stops answering halfway.
  behave.say = script({ app: base, look: '- The title is cut off on the phone', fix: [edit('app.js', ['let plain;', 'let pretty;']), ''] });
  ev = await build(c);
  assert.deepEqual([ev.at(-1).data.check.halted, ev.at(-1).data.check.left], [true, []]);
  assert.equal((await filesOf(c, ev[0].data.id))['app.js'], 'let plain;');
});

test('an AI that changes nothing has solved nothing', async () => {
  const c = await fresh();
  const base = `${file('index.html', PAGE)}\n${file('app.js', 'let plain;')}`;
  behave.say = script({ app: `${base}\n${edit('app.js', ['not there', 'x'])}`, fix: ['Nothing to do.'] });
  let { check } = (await build(c)).at(-1).data;
  assert.equal(check.left.length, 1);
  behave.say = script({ app: base, look: '- The title is cut off on the phone', fix: ['Nothing to do.'] });
  ({ check } = (await build(c)).at(-1).data);
  assert.deepEqual([check.polished, check.left], [undefined, []]);
});

test('a change uses edits, asks one AI, and can point at a part of the app', async () => {
  const c = await fresh();
  const first = `${file('index.html', PAGE)}\n${file('app.js', 'let color = "red";')}`;
  behave.say = script({ app: first, change: `Blue now.\n${edit('app.js', ['"red"', '"blue"'])}` });
  const { id } = (await build(c))[0].data;
  seen.length = 0;
  const point = { at: 'body > button#go', text: 'Go', html: '<button id="go">Go</button>' };
  const ev = await build(c, { chatId: id, text: 'make this blue', point });
  assert.equal(seen.length, 1, 'no plans and no look for a small change');
  assert.ok(seen[0].messages.at(-1).content.includes('<button id="go">'));
  assert.equal((await filesOf(c, id))['app.js'], 'let color = "blue";');
  assert.deepEqual(ev.at(-1).data.files, ['app.js']);
  assert.deepEqual(ev.at(-1).data.versions, { 'app.js': 2 });
  const { messages } = (await c('GET', `/api/chats/${id}`)).json;
  assert.deepEqual(messages.at(-2).point, point);
  assert.equal(messages.at(-2).content, 'make this blue');

  // Back to the first build, and forward again.
  const back = await c('POST', `/api/chats/${id}/back`, { message: messages[1].id });
  assert.equal(back.json.find((f) => f.path === 'app.js').content, 'let color = "red";');
  const again = await c('POST', `/api/chats/${id}/back`, { message: messages.at(-1).id });
  assert.equal(again.json.find((f) => f.path === 'app.js').content, 'let color = "blue";');
  assert.equal((await c('POST', `/api/chats/${id}/back`, { message: 999999 })).status, 404);
});

test('an edit that does not fit goes back to the AI', async () => {
  const c = await fresh();
  const first = `${file('index.html', PAGE)}\n${file('app.js', 'let a = 1;')}`;
  behave.say = script({ app: first });
  const { id } = (await build(c))[0].data;
  behave.say = script({ app: first, change: edit('app.js', ['let z = 1;', 'let z = 2;']), fix: [edit('app.js', ['let a = 1;', 'let a = 2;'])] });
  const end = (await build(c, { chatId: id, text: 'use 2' })).at(-1).data;
  assert.deepEqual([end.check.fixed, end.check.left], [[], []], 'a slip of the AI is no problem of the app');
  assert.ok(seen.some((b) => JSON.stringify(b.messages.at(-1)).includes('An edit of app.js did not work')));
  assert.equal((await filesOf(c, id))['app.js'], 'let a = 2;');
});

test('an answer that stops in the middle of a file is finished', async () => {
  const c = await fresh();
  behave.say = (q, sys) => {
    if (isLook(sys)) return 'OK';
    if (isPlan(sys)) return 'A plan.';
    if (q.startsWith('Your answer stopped')) return '1 + 1;\n</file>';
    return `${file('index.html', PAGE)}\n<file path="app.js">\nconst sum = `;
  };
  const ev = await build(c);
  assert.equal((await filesOf(c, ev[0].data.id))['app.js'], 'const sum = 1 + 1;');
  assert.equal(ev.at(-1).data.content.match(/<file /g).length, 2);
});

test('a script or a plain answer is not opened', async () => {
  const c = await fresh();
  behave.say = script({ app: `Run it with python.\n${file('sort.py', 'print(1)')}` });
  let end = (await build(c, { text: 'a script that sorts' })).at(-1).data;
  assert.deepEqual([end.check.tested, opened.length, end.files], [false, 0, ['sort.py']]);
  behave.say = script({ app: 'What should it look like?' });
  end = (await build(c, { text: 'an app' })).at(-1).data;
  assert.deepEqual([end.check, end.files, opened.length], [undefined, undefined, 0]);
});

test('an AI that reaches its limit while repairing leaves the app that is there', async () => {
  const c = await fresh();
  judge = () => ['always wrong'];
  behave.say = (q, sys) => {
    if (isFix(q)) return '';
    return isPlan(sys) ? 'A plan.' : `${file('index.html', PAGE)}\n${file('app.js', 'let a;')}`;
  };
  const ev = await build(c);
  const end = ev.at(-1).data;
  assert.equal(end.error, undefined);
  assert.deepEqual([end.check.halted, end.check.left], [true, ['always wrong']]);
  assert.equal((await filesOf(c, ev[0].data.id))['app.js'], 'let a;');
});

test('the preview keeps what the app saved, and nothing can break out of it', async () => {
  const c = await fresh();
  behave.say = script({ app: `${file('index.html', PAGE)}\n${file('app.js', 'let a;')}` });
  const { id } = (await build(c))[0].data;
  const nasty = '</script><script>alert(1)</script>';
  assert.equal((await c('PUT', `/api/apps/${id}/data`, { data: { notes: nasty, bad: 5 } })).status, 200);
  const { url } = (await c('POST', `/api/chats/${id}/preview`, {})).json;
  const page = await (await fetch(app.url + url)).text();
  assert.ok(page.includes('"notes":"\\u003c/script>') && !page.includes(nasty) && !page.includes('"bad"'));
  const code = /<script>([\s\S]*?)<\/script>/.exec(page)[1];
  assert.doesNotThrow(() => new Function(code), 'the part every page starts with is good code');
  assert.equal((await (await client())('GET', '/api/state')).status, 200);
});

const QUESTIONS = '{"questions":[{"question":"Who is it for?","answers":["Just me","My team",""]},{"question":"What matters most?","answers":["Speed","Looks"]},{"question":"Third?","answers":["a","b"]}]}';
const isAsk = (sys) => sys.startsWith('Someone wants an app');

test('a vague idea gets questions once, and the answers lead to the app', async () => {
  const c = await fresh();
  const make = script({ app: `${file('index.html', PAGE)}\n${file('app.js', 'let a;')}` });
  behave.say = (q, sys) => (isAsk(sys) ? QUESTIONS : make(q, sys));
  let ev = await build(c, { text: 'an app for work' });
  const { id } = ev[0].data;
  const end = ev.at(-1).data;
  assert.deepEqual(end.questions, [{ question: 'Who is it for?', answers: ['Just me', 'My team'] }, { question: 'What matters most?', answers: ['Speed', 'Looks'] }]);
  assert.match(end.content, /1\. Who is it for\? \(Just me, My team\)/, 'an AI can read them back');
  assert.deepEqual([end.files, opened.length, seen.length], [undefined, 0, 1]);
  assert.deepEqual((await c('GET', `/api/chats/${id}`)).json.messages[1].questions, end.questions, 'still there after a restart');
  assert.deepEqual((await c('GET', '/api/apps')).json, []);

  seen.length = 0;
  ev = await build(c, { chatId: id, text: 'Who is it for? My team' });
  assert.ok(!seen.some((b) => isAsk(b.messages[0].content)), 'never twice');
  assert.ok(seen.some((b) => JSON.stringify(b.messages).includes('an app for work') && JSON.stringify(b.messages).includes('My team')));
  assert.deepEqual(ev.at(-1).data.files, ['index.html', 'app.js']);
});

test('no questions when the idea is long, or when the reply makes no sense', async () => {
  const c = await fresh();
  const make = script({ app: `${file('index.html', PAGE)}\n${file('app.js', 'let a;')}` });
  behave.say = (q, sys) => (isAsk(sys) ? QUESTIONS : make(q, sys));
  assert.ok((await build(c, { text: `an app for work ${'with details '.repeat(50)}` })).at(-1).data.files);
  for (const bad of ['', 'Sure!', '{"questions":5}', '{"questions":[{"question":"One answer?","answers":["a"]}]}']) {
    behave.say = (q, sys) => (isAsk(sys) ? bad : make(q, sys));
    assert.ok((await build(c, { text: 'an app for work' })).at(-1).data.files, bad);
  }
  assert.deepEqual(readQuestions('Here: {"questions":[{"question":"Q?","answers":["a","a","b",3]}]} ok'), [{ question: 'Q?', answers: ['a', 'b'] }]);
});

test('an app keeps its data, also through a change, until the user clears it', async () => {
  const c = await fresh();
  const first = `${file('index.html', PAGE)}\n${file('app.js', 'let a = 1;')}`;
  behave.say = script({ app: first });
  const { id } = (await build(c))[0].data;
  const data = `/api/apps/${id}/data`;
  const kept = async () => /"list":"my secret"/.test(await (await fetch(app.url + (await c('POST', `/api/chats/${id}/preview`, {})).json.url)).text());
  assert.equal((await c('PUT', data, { data: { list: 'my secret' } })).status, 200);
  assert.ok(await kept());
  assert.equal((await c('PUT', data, { data: { list: 'x'.repeat(6e6) } })).status, 413);
  for (const bad of [null, 'x', ['a']]) assert.equal((await c('PUT', data, { data: bad })).status, 400);
  assert.ok(await kept(), 'too much or nonsense never wipes what is there');

  // A change is also tried with a copy of the data. The AI hears what broke, but not what the user wrote.
  opened = [];
  seen.length = 0;
  judge = (js, page) => (js.includes('a = 2') && page.includes('my secret') ? ['Error after pressing "my secret": SyntaxError: Unexpected token, ..."my secret"... is not valid JSON'] : []);
  behave.say = script({ app: first, change: edit('app.js', ['a = 1', 'a = 2']), fix: [edit('app.js', ['a = 2', 'a = 3'])] });
  const { check } = (await build(c, { chatId: id, text: 'use 2' })).at(-1).data;
  assert.equal(check.fixed.length, 1);
  assert.match(check.fixed[0], /^With the data that is already in the app, from before this change: Error after pressing a button: /);
  assert.ok(!JSON.stringify(seen).includes('my secret'));
  assert.ok(await kept(), 'trying it out changes nothing');

  assert.equal((await c('DELETE', data)).status, 200);
  assert.ok(!(await kept()));
});

test('My apps: every app with its name and picture, opened in a window of its own', async () => {
  const c = await fresh();
  behave.say = script({ app: `${file('index.html', PAGE.replace('<title>T<', '<title>Tom &amp; Co<'))}\n${file('app.js', 'let a = 1;')}`, change: edit('app.js', ['a = 1', 'a = 2']) });
  const { id } = (await build(c))[0].data;
  await build(c, { temporary: true });
  const list = async () => (await c('GET', '/api/apps')).json;
  assert.deepEqual((await list()).map((x) => [x.id, x.name, x.kept, x.used, 'page' in x]), [[id, 'Tom & Co', false, 0, false]]);

  await c('PUT', `/api/apps/${id}/data`, { data: { list: 'my secret' } });
  pictures = 0;
  const pic = () => c('GET', `/api/apps/${id}/picture`);
  assert.deepEqual([(await pic()).text, (await pic()).status, pictures], ['jpeg', 200, 1], 'taken once');

  assert.equal((await c('POST', `/api/apps/${id}/open`, {})).status, 200);
  assert.deepEqual([[...windows], windows.name], [[id], 'Tom & Co']);
  assert.ok((await list())[0].used > 0);
  assert.equal((await c('GET', `/api/chats/${id}`)).json.windowed, true);
  await build(c, { chatId: id, text: 'use 2' });
  assert.equal(windows.changed, id, 'the window hears about the change');
  await pic();
  assert.equal(pictures, 2, 'a changed app gets a new picture');

  await c('PATCH', `/api/apps/${id}`, { name: 'Notes' });
  assert.equal((await list())[0].name, 'Notes');
  await c('DELETE', `/api/chats/${id}`);
  assert.deepEqual([await list(), [...windows]], [[], []]);
  assert.equal((await c('POST', `/api/apps/${id}/open`, {})).status, 404);
  behave.say = 'What should it do?';
  const empty = (await build(c, { text: 'an app' }))[0].data.id;
  assert.equal((await c('POST', `/api/apps/${empty}/open`, {})).status, 409);
});