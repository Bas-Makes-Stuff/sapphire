import { h, icon, call, money, toast, ask, glide, dropDialog } from './ui.js';
import { S, prefs, savePrefs, applyLook, loadModels, refresh, drawShell, enter, runSetup } from './app.js';
import { restoreButton } from './backup.js';
import { startTour } from './tour.js';
import { colorPicker } from './welcome.js';
import { accentOf } from './look.js';
import { connect, web } from './connect.js';
import { versionRow } from './update.js';
import { openRepo } from './github.js';

const TABS = { answers: ['chat', 'Answers'], models: ['key', 'AI models'], connectors: ['github', 'Connectors'], fusion: ['merge', 'Fusion'], memory: ['memory', 'Memory'], look: ['look', 'Look'], general: ['gear', 'General'] };

export function openSettings(tab = 'answers') {
  if (!Object.hasOwn(TABS, tab)) tab = 'answers';
  document.querySelector('dialog.settings')?.close();
  const pane = h('div.pane');
  const nav = h('nav.tabs-v', { 'aria-label': 'Settings' });
  const d = h('dialog.settings', { 'aria-label': 'Settings' }, nav, pane);
  // Leaving a text box saves it, so do that before its page goes away.
  const leave = () => { if (pane.contains(document.activeElement)) document.activeElement.blur(); };
  d.addEventListener('close', () => { dropDialog(d); refresh(); });
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  let now;
  const show = (t) => {
    leave();
    const keep = t === now ? pane.scrollTop : 0;
    pane.classList.toggle('arrive', t !== now);
    nav.replaceChildren(h('h2', 'Settings'), ...Object.entries(TABS).map(([id, [ic, label]]) => h(`button.nav${id === t ? '.on' : ''}`, { type: 'button', 'aria-current': id === t ? 'page' : null, onclick: () => show(id) }, icon(ic), label)));
    glide(nav, 'settings', { on: '.nav.on', jump: !now });
    pane.replaceChildren();
    PAGES[t](pane, () => { leave(); d.close(); }, () => { if (now === t) show(t); });
    pane.scrollTop = keep;
    now = t;
  };
  document.body.append(d);
  d.showModal();
  show(tab);
}

const head = (pane, close, title, about) => pane.append(h('header', h('div', h('h3', title), about && h('p', about)), h('button.icon-btn', { type: 'button', 'aria-label': 'Close settings', onclick: close }, icon('x'))));
const opt = (title, about, control) => h('div.opt', h('div', h('b', title), about && h('small', about)), control);
const group = (title, ...kids) => h('section.group', title && h('h4', title), h('div.rows', kids));
function seg(key, options, fallback, after) {
  const el = h('div.seg', { role: 'group' });
  const draw = () => {
    el.replaceChildren(...Object.entries(options).map(([v, label]) => h('button', { type: 'button', 'aria-pressed': String((prefs()[key] ?? fallback) === v), onclick: async () => { const saved = savePrefs({ [key]: v }); draw(); await saved; after?.(v); } }, label)));
    glide(el, `seg ${key}`);
  };
  draw();
  return el;
}
function toggle(key, fallback, label, after) {
  const el = h('button.switch', { type: 'button', role: 'switch', 'aria-label': label, 'aria-checked': String(prefs()[key] ?? fallback) });
  el.onclick = () => { const v = el.getAttribute('aria-checked') !== 'true'; el.setAttribute('aria-checked', String(v)); savePrefs({ [key]: v }); after?.(v); };
  return el;
}
/** The color the styles make out of the first one when no second was picked, as the color box wants it. */
function turned(color) {
  const g = document.createElement('canvas').getContext('2d');
  g.fillStyle = `oklch(from ${color} l c calc(h + 45))`;
  g.fillRect(0, 0, 1, 1);
  return `#${[...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}
const choose = (key, options, label) => h('select.input.short', { 'aria-label': label, onchange: (e) => savePrefs({ [key]: e.target.value }) }, Object.entries(options).map(([v, t]) => h('option', { value: v, selected: (prefs()[key] || '') === v }, t)));
/** A text box that saves itself when you leave it. */
export function saving(label, value, save, { placeholder, max, tall } = {}) {
  const note = h('small.saved', { role: 'status' });
  const el = h(tall ? 'textarea.input' : 'input.input', { maxlength: max, placeholder, value: value || '', autocomplete: 'off', onchange: async () => { try { await save(el.value.trim()); note.textContent = 'Saved'; setTimeout(() => { note.textContent = ''; }, 1600); } catch (x) { toast(x.message); } } });
  return h('label.field', h('span', label, note), el);
}
const mine = (key, label, placeholder, max, tall) => saving(label, prefs()[key], (v) => savePrefs({ [key]: v }), { placeholder, max, tall });
/** The built-in rules every AI gets, open to read and change. */
function masterPrompt() {
  const box = h('details.why');
  const draw = () => {
    const own = prefs().rules;
    box.replaceChildren(h('summary', own ? 'Master prompt, changed by you' : 'Master prompt'), h('p.hint', 'The rules every AI gets first, in every chat. Your choices above win where they differ.'),
      saving('Rules', own || S.info.rules, async (v) => { await savePrefs({ rules: v === S.info.rules ? '' : v }); draw(); }, { max: 8000, tall: true }),
      own ? h('div', h('button.btn.small', { type: 'button', onclick: async () => { await savePrefs({ rules: '' }); draw(); } }, 'Restore the original')) : '');
  };
  draw();
  return box;
}
const LANGUAGES = ['English', 'Dutch', 'German', 'French', 'Spanish', 'Italian', 'Portuguese', 'Polish', 'Turkish', 'Ukrainian', 'Russian', 'Arabic', 'Hindi', 'Indonesian', 'Chinese', 'Japanese', 'Korean'];

const KINDS = { preference: 'Preference', fact: 'Fact', project: 'Project', constraint: 'Limit' };
const kindPicker = (now) => h('select.input', { 'aria-label': 'Kind' }, Object.entries(KINDS).map(([v, t]) => h('option', { value: v, selected: v === now }, t)));
/** Everything Sapphire remembers: add, change, delete or clear. */
function memoryList() {
  const box = h('section.group');
  const fail = (x) => toast(x.message);
  const form = (m, save, cancel) => {
    const text = h('input.input', { value: m?.content || '', maxlength: 300, autocomplete: 'off', placeholder: 'For example: I use TypeScript', 'aria-label': m ? 'Memory' : 'Add a memory' });
    const kind = kindPicker(m?.category || 'fact');
    return h('form.mem-form', { novalidate: true, onsubmit: async (e) => { e.preventDefault(); if (!text.value.trim()) { text.focus(); return; } try { await save({ content: text.value, category: kind.value }); await draw(); } catch (x) { fail(x); } } },
      text, kind, h(`button.btn.small${m ? '.main' : ''}`, { type: 'submit' }, m ? 'Save' : 'Add'), cancel && h('button.btn.small', { type: 'button', onclick: cancel }, 'Cancel'));
  };
  const row = (m) => {
    const el = h('div.opt.mem', h('div', h('p', m.content), h('small', [KINDS[m.category], m.source_model ? `learned with ${m.source_model}` : 'added by you', new Date(m.updated_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })].join(' · '))),
      h('div.row', h('button.icon-btn', { type: 'button', title: 'Edit', 'aria-label': `Edit: ${m.content}`, onclick: () => { const f = form(m, (v) => call('PATCH', `memory/${m.id}`, v), () => f.replaceWith(el)); el.replaceWith(f); f.querySelector('input').select(); } }, icon('pen')),
        h('button.icon-btn', { type: 'button', title: 'Delete', 'aria-label': `Delete: ${m.content}`, onclick: async () => { try { await call('DELETE', `memory/${m.id}`); await draw(); } catch (x) { fail(x); } } }, icon('trash'))));
    return el;
  };
  const draw = async () => {
    const list = await call('GET', 'memory');
    box.replaceChildren(h('div.list-head', h('h4', list.length ? `Saved memories (${list.length})` : 'Saved memories'),
      list.length ? h('button.btn.small', { type: 'button', onclick: async () => { if (!(await ask({ title: 'Forget everything?', text: `${list.length === 1 ? 'The saved memory is' : `All ${list.length} memories are`} gone for good. Your chats stay.`, ok: 'Forget everything', danger: true }))) return; try { await call('DELETE', 'memory'); await draw(); } catch (x) { fail(x); } } }, 'Clear all') : ''),
    form(null, (v) => call('POST', 'memory', v)),
    list.length ? h('div.rows', list.map(row)) : h('p.hint', 'Nothing yet. Tell any AI something lasting, like "I use TypeScript" or "Remember that I have a small garden".'));
  };
  draw().catch(fail);
  return box;
}

/** What the paid AIs cost this month, and where that stops. */
function spendingGroup(again) {
  const box = h('input.input.short', { type: 'number', min: 0, step: 'any', placeholder: 'No limit', value: prefs().limit, 'aria-label': 'Spending limit in dollars a month', onchange: async () => {
    const n = box.value.trim() === '' ? null : Number(box.value);
    if (n !== null && !(n >= 0 && n <= 100000)) { toast('Type an amount in dollars, or leave it empty for no limit.'); return; }
    await savePrefs({ limit: n });
    await loadModels().catch(() => {});
    again();
  } });
  const total = h('b', '…');
  const parts = h('small');
  const bar = h('div.meter-bar', { hidden: true }, h('i'));
  call('GET', 'spending').then((s) => {
    total.textContent = s.guessed && s.total >= 0.01 ? `About ${money(s.total)}` : money(s.total);
    parts.textContent = s.by.length ? s.by.map((x) => `${S.providers.find((p) => p.id === x.provider)?.name || x.provider} ${money(x.cost)}`).join(', ') : 'Nothing. Free AIs and plans are not counted.';
    bar.hidden = !(s.limit > 0);
    bar.firstChild.style.width = `${Math.min(1, s.total / s.limit) * 100}%`;
  }).catch((e) => { parts.textContent = e.message; });
  return group('Spending',
    opt('Limit a month, in dollars', 'When it is reached, Sapphire stops using paid AIs until next month.', box),
    h('div.opt.spent', h('div', h('b', 'Spent this month'), parts), total, bar),
    h('p.hint', 'OpenRouter reports what an answer cost. For the others it is worked out from their prices, so it can differ a little from your bill.'));
}

const PAGES = {
  memory(pane, close, again) {
    head(pane, close, 'Memory', 'What you tell one AI, all of them know.');
    pane.append(group(null, opt('Use memory', prefs().memory === false ? 'Off. Nothing is learned from your chats or sent along.' : 'Sapphire learns lasting facts from your chats and uses them in new ones.', toggle('memory', true, 'Use memory', again))),
      memoryList(), h('p.hint', 'Kept on this computer. What fits your question is sent along to the AIs that answer it. Passwords and card numbers in a chat are skipped. For a chat without memory, choose Temporary at the top of a new chat.'));
  },

  answers(pane, close) {
    head(pane, close, 'Answers', 'How every AI should answer you.');
    pane.append(
      group(null,
        opt('Length', null, seg('style', { direct: 'Direct', balanced: 'Balanced', detailed: 'Detailed' }, 'direct')),
        opt('Tone', null, choose('tone', { '': 'Standard', friendly: 'Friendly', professional: 'Professional', blunt: 'Brutally honest', playful: 'Playful', teacher: 'Patient teacher' }, 'Tone')),
        opt('Lists and headings', null, seg('layout', { less: 'Less', auto: 'Auto', more: 'More' }, 'auto')),
        opt('Language', null, choose('lang', { '': 'Automatic', ...Object.fromEntries(LANGUAGES.map((x) => [x, x])) }, 'Language')),
        opt('Emoji', null, toggle('emoji', false, 'Emoji')),
        opt('Start with Research on', 'Off: it only looks things up when you switch Research on in the message box.', toggle('research', false, 'Start with Research on', (v) => { S.web = v; }))),
      h('section.group', h('h4', 'About you'), h('p.hint', 'Sent along with your questions, so leave private things out.'),
        mine('job', 'What do you do?', 'For example: student, nurse, web developer', 200),
        mine('about', 'What should Sapphire know about you?', 'Interests, goals, what you already know', 2000, true),
        mine('instructions', 'Your own instructions', 'For example: use metric units, always show a code example', 4000, true),
        opt('Use my name', `Lets the AIs call you ${S.user.name}.`, toggle('useName', false, 'Use my name'))),
      masterPrompt());
  },

  models(pane, close, again) {
    head(pane, close, 'AI models', 'Sapphire works without an account. Connect your own for stronger AIs.');
    const off = (p, note, done) => h('button.btn.small', { type: 'button', onclick: async () => { if (!(await ask({ title: `Disconnect ${p.name}?`, text: note, ok: 'Disconnect', danger: true }))) return; try { const r = await call('DELETE', `keys/${p.id}`); await loadModels(); again(); done?.(r); } catch (x) { toast(x.message); } } }, 'Disconnect');
    const used = (p) => (p.used ? `, ${p.used} ${p.used === 1 ? 'request' : 'requests'} today` : '');
    const row = (p, note, ...acts) => h('div.opt', { id: `prov-${p.id}` }, h('div', h('b', p.name), h('small', note)), h('div.row', acts));
    const on = (p) => {
      if (p.id === 'chatgpt') return row(p, S.models.some((x) => x.provider === 'chatgpt') ? `Signed in as ${p.hint}${used(p)}` : `Signed in as ${p.hint}, but ChatGPT didn't send its models. Try again in a minute.`, web('https://chatgpt.com/settings/usage', 'Usage'), off(p, 'Sapphire signs out of ChatGPT and forgets the sign-in.', (r) => { if (!r.ended) toast("Removed here, but ChatGPT didn't confirm it. You can also disconnect Sapphire in ChatGPT's settings.", 7000); }));
      if (p.id === 'claudeplan') return row(p, `Through Claude Code on this computer${used(p)}`, web('https://claude.ai/settings/usage', 'Usage'), off(p, 'Sapphire stops using Claude Code. You stay signed in there.'));
      if (p.id === 'openrouter') {
        const el = row(p, 'Signed in', web('https://openrouter.ai/settings/credits', 'Credit'), off(p, 'The sign-in is removed from this computer. To end it at OpenRouter too, delete the key named Sapphire there.'));
        call('GET', 'openrouter').then((u) => { el.querySelector('small').textContent = [u.limit ? `${u.used} of ${u.limit} free requests used today` : `Signed in${used(p)}`, u.spent > 0 && `${money(u.spent)} spent this month`, u.left != null && `${money(u.left)} left on its limit`].filter(Boolean).join(', '); }).catch(() => {});
        return el;
      }
      if (p.id === 'ollama') return row(p, `Running on this computer${used(p)}`);
      return row(p, `${p.kind === 'chat' ? `${S.models.filter((x) => x.provider === p.id && x.ready).length} models, key` : 'Key'} ends in ${p.hint}${used(p)}`, off(p, 'The key is removed from this computer.'));
    };
    const add = (p) => row(p, p.note, h('button.btn.small', { type: 'button', 'aria-label': `Connect ${p.name}`, onclick: () => connect(p.id, { then: again }) }, ['chatgpt', 'openrouter'].includes(p.id) ? 'Sign in' : 'Connect'));
    const all = S.providers.filter((p) => p.plan !== 'open' && p.kind !== 'code');
    const more = (title, f) => { const list = all.filter((p) => !p.connected && f(p)); return list.length ? group(title, list.map(add)) : null; };

    const connected = all.filter((p) => p.connected);
    pane.append(...[
      group(null, opt('Nemotron, free without an account', 'NVIDIA may keep what you write and learn from it.', seg('open', { all: 'On', off: 'Off' }, 'off', async () => { await loadModels().catch((x) => toast(x.message)); again(); })),
        opt('Usage', 'Saver asks each AI less often and sends less text, so limits and plans last longer. Full gives them more to work with.', seg('usage', { save: 'Saver', full: 'Full' }, 'save'))),
      connected.length && group('Connected', connected.map(on)),
      spendingGroup(again),
      connected.some((p) => p.id === 'openrouter') && group('OpenRouter',
        opt('Private AIs only', "Skips AIs whose hosts keep or learn from what you write. That leaves out many free ones.", toggle('orPrivate', false, 'Private AIs only')),
        opt('Paid AIs', 'Which host answers when several offer the same AI.', seg('orSort', { '': 'Balanced', price: 'Cheapest', throughput: 'Fastest' }, ''))),
      more('Plans you already have', (p) => p.plan === 'plan'),
      more('Free', (p) => p.kind === 'chat' && (p.plan === 'free' || p.plan === 'local')),
      more('Pay per use', (p) => p.kind === 'chat' && p.plan === 'paid'),
      more('Search and dictation', (p) => ['search', 'voice'].includes(p.kind)),
      h('details.why', h('summary', 'Why not Google AI Pro or the GLM Coding Plan?'), h('p.hint', "Their makers don't allow those plans in other apps, and accounts have been blocked for it. Use a key instead.")),
    ].filter(Boolean));
  },

  connectors(pane, close, again) {
    head(pane, close, 'Connectors', 'Lets Sapphire work with your other accounts.');
    const p = S.providers.find((x) => x.id === 'github');
    pane.append(group(null, h('div.opt', h('div', h('b', p.name), h('small', p.connected ? `Connected as ${p.hint}` : p.note)), h('div.row', p.connected
      ? [web('https://github.com/settings/personal-access-tokens', 'Change access'), h('button.btn.small', { type: 'button', onclick: async () => { if (!(await ask({ title: 'Disconnect GitHub?', text: 'The token is removed from this computer. To end it for good, delete the token named Sapphire on GitHub too.', ok: 'Disconnect', danger: true }))) return; try { await call('DELETE', 'keys/github'); await loadModels(); again(); } catch (x) { toast(x.message); } } }, 'Disconnect')]
      : h('button.btn.small.main', { type: 'button', onclick: () => connect('github', { then: again }) }, 'Connect')))),
    group('What you can do with it', h('div.opt', h('div', h('b', 'Open a repository'), h('small', 'It becomes a project. Ask about its code, issues, pull requests and latest commits.')), p.connected ? h('button.btn.small', { type: 'button', onclick: () => { close(); openRepo(); } }, 'Open one') : null),
      opt('Save files', 'The GitHub button above a file or app makes a pull request, or saves straight to the main branch.'),
      opt('Issues and comments', 'Ask for one. You read it first and press the button to send it.')),
    h('p.hint', 'Reading happens by itself. Nothing on GitHub changes until you press a button for it. Your token is encrypted on this computer and only sent to GitHub. What you ask about a private repository does go to the AIs that answer, with the parts of the code that fit.'));
  },

  fusion(pane, close) {
    head(pane, close, 'Fusion', 'Asks the best three AIs you have, each from another company. The strongest checks the others and writes one answer. A small question takes just one.');
    const ready = S.models.filter((x) => x.ready).sort((a, b) => Boolean(b.plan) - Boolean(a.plan) || b.free - a.free || b.rank - a.rank);
    // The same AI can come from two services. Then the service is shown too.
    const base = (x) => x.model.split('/').pop().replace(/:free$/, '');
    const label = (x) => (ready.some((y) => y !== x && base(y) === base(x)) ? `${x.name} (${{ kilo: 'Kilo' }[x.provider] || S.providers.find((p) => p.id === x.provider)?.name || x.provider})` : x.name);
    const chosen = new Set((prefs().panel || []).filter((id) => ready.some((x) => x.id === id)));
    const boxes = h('div.checks', ready.map((x) => { const c = h('input', { type: 'checkbox', checked: chosen.has(x.id), onchange: () => { if (c.checked && chosen.size >= 3) { c.checked = false; toast('Three AIs is the most Fusion uses.'); return; } c.checked ? chosen.add(x.id) : chosen.delete(x.id); savePrefs({ panel: [...chosen] }); } }); return h('label', { title: x.model }, c, h('span', label(x)), x.free ? null : h(`span.tag${x.plan ? '.plan' : ''}`, x.plan ? 'Plan' : 'Paid')); }));
    const judge = h('select.input.short', { 'aria-label': 'Who writes the final answer', onchange: () => savePrefs({ judge: judge.value }) }, h('option', { value: '' }, 'Strongest available'), ready.map((x) => h('option', { value: x.id, selected: prefs().judge === x.id }, label(x))));
    pane.append(
      group(null,
        opt('Final answer written by', null, judge),
        opt('Switch when an AI can\'t answer', 'Another one takes its place, and only a paid one when you allow those below.', toggle('fallback', true, "Switch when an AI can't answer")),
        opt('Use my plans', 'Your ChatGPT or Claude plan, in Build. It goes before the same AI at OpenRouter or with a key, which only steps in when the plan is at its limit and paid AIs are on. A chat or Deep research only uses it when you pick it yourself, or when hardly anything else is connected.', toggle('plans', true, 'Use my plans')),
        opt('Use paid AIs', 'In Build the big ones, such as Claude and ChatGPT. In a chat one small one at most, for a hard question or when your other AIs are weak or at their limit. A note tells you each time credit may be used.', toggle('paid', false, 'Use paid AIs'))),
      h('section.group', h('h4', 'AIs that answer'), h('p.hint', 'Pick up to three yourself, or none to let Sapphire choose.'), ready.length ? boxes : h('p.note', 'Turn on or connect an AI first.')));
  },

  look(pane, close) {
    head(pane, close, 'Look');
    // The second color shows while it is being picked, and is saved after.
    const second = h('input.swatch', { type: 'color', 'aria-label': 'Second color', title: 'Pick the second color', oninput: () => applyLook({ ...prefs(), color2: second.value }), onchange: () => savePrefs({ color2: second.value }) });
    const blend = opt('Second color', null, h('div.blend', h('i'), second));
    const draw = () => { blend.hidden = !prefs().gradient; second.value = accentOf(prefs()).second || turned(accentOf(prefs()).first); };
    draw();
    pane.append(group(null, opt('Theme', null, seg('theme', { dark: 'Dark', light: 'Light', system: 'System' }, 'dark')), opt('Text size', null, seg('size', { small: 'Small', normal: 'Normal', large: 'Large' }, 'normal')), opt('Chat width', null, seg('width', { normal: 'Normal', wide: 'Wide' }, 'normal')),
      opt('Sapph', 'The gem that gives short tips and shows how things went. When it is off, you see the plain gem.', toggle('sapph', true, 'Show Sapph and tips'))),
      h('section.group', h('h4', 'Accent color'), colorPicker(prefs(), (p) => { savePrefs(p); draw(); }),
        h('div.rows', opt('Gradient', 'Main buttons blend into a second color. Everything else stays the same.', toggle('gradient', false, 'Gradient', draw)), blend)));
  },

  general(pane, close, again) {
    head(pane, close, 'General');
    const name = h('input.input.short', { value: S.user.name, maxlength: 60, autocomplete: 'name', 'aria-label': 'Name', onchange: async () => { try { S.user.name = (await call('PATCH', 'me', { name: name.value })).name; drawShell(); } catch (x) { toast(x.message); name.value = S.user.name; } } });
    pane.append(group(null, opt('Name', null, name),
      opt('Open Sapphire in', null, seg('startMode', { chat: 'Chat', research: 'Deep research', build: 'Build' }, 'chat')),
      opt('Enter sends the message', 'When off, use Ctrl or Command with Enter.', toggle('enterSends', true, 'Enter sends the message')),
      S.info.quick && opt('Quick ask', S.info.quick.on && !S.info.quick.works ? `Another program already uses ${S.info.quick.keys}, so this doesn't work now.` : `${S.info.quick.keys} opens a small Sapphire box over whatever you are doing.`, toggle('quick', true, 'Quick ask', async () => { S.info = await call('GET', 'state').catch(() => S.info); again(); }))),
    group('Start', opt('Welcome setup', 'Name, color, theme and who answers. Your chats and connected AIs stay.', h('button.btn.small', { type: 'button', onclick: runSetup }, 'Run again')),
      opt('Tour', 'The four places that matter, in a minute.', h('button.btn.small', { type: 'button', onclick: () => { close(); startTour(); } }, 'Take the tour'))),
    group('Backup', opt('Save a backup', 'All chats, projects, memory and settings in one file. Keys and sign-ins are never in it. Anyone with the file can read your chats.', h('a.btn.small', { href: '/api/backup', download: '' }, icon('save'), 'Save')),
      opt('Restore a backup', 'Adds what is in the file. Everything you have here stays.', restoreButton('Choose a file', async (user) => { close(); await enter(user); }))),
    group('Updates', versionRow(),
      opt('Automatic updates', S.info.platform === 'darwin' ? 'Sapphire tells you when there is a new version.' : 'New versions download in the background and install when you quit Sapphire.', toggle('updates', true, 'Automatic updates'))));
  },
};
