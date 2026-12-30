import { h, call, still } from './ui.js';
import { applyLook, enter } from './app.js';
import { restoreButton } from './backup.js';
import { ACCENTS, accentOf } from './look.js';
import { sapphOrGem } from './sapph.js';

/* ---------- colors ---------- */

// Everyday color words that look better here than their exact web versions.
const WORDS = {
  purple: 'purple', amethyst: 'purple', violet: 'purple', magenta: 'violet', blue: 'sapphire', sapphire: 'sapphire', pink: 'rose', rose: 'rose', teal: 'aurora', aurora: 'aurora', orange: 'ember', ember: 'ember',
  red: '#dc2626', yellow: '#eab308', green: '#16a34a', brown: '#8b5a2b', mint: '#2fb98a', emerald: '#059669', ruby: '#be123c', cherry: '#c81e4a', lilac: '#a66fd6', ocean: '#0369a1', sky: '#0ea5e9', sunset: '#f4603a', peach: '#f0835f',
  grape: '#6b21a8', lemon: '#d9a406', forest: '#1f6f43', sand: '#b08d57', wine: '#7f1d3f', gray: '#64748b', grey: '#64748b', black: '#3f3f46', white: '#94a3b8', silver: '#8392a5',
};
// Words the browser accepts as colors although nobody means them as one.
const NOT_COLORS = new Set('canvas canvastext linktext visitedtext activetext buttonface buttontext buttonborder field fieldtext highlight highlighttext selecteditem selecteditemtext mark marktext graytext accentcolor accentcolortext currentcolor transparent inherit initial unset revert background menu menutext window windowtext windowframe scrollbar infotext infobackground captiontext appworkspace'.split(' '));

/** Finds a color in what someone typed: "purple", "i like dark green", "#12b886". */
function colorFrom(text) {
  const t = text.toLowerCase();
  const hex = /#([0-9a-f]{6}|[0-9a-f]{3})\b/.exec(t)?.[1];
  const asPrefs = (v) => (v[0] === '#' ? { accent: 'custom', color: v } : { accent: v });
  if (hex) return asPrefs(`#${hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex}`);
  const words = t.match(/[a-z]+/g) || [];
  for (const w of [...words.slice(1).map((x, i) => words[i] + x), ...words]) {
    if (Object.hasOwn(WORDS, w)) return asPrefs(WORDS[w]);
    if (NOT_COLORS.has(w) || !CSS.supports('color', w)) continue;
    const g = document.createElement('canvas').getContext('2d');
    g.fillStyle = w;
    if (/^#[0-9a-f]{6}$/.test(g.fillStyle)) return asPrefs(g.fillStyle);
  }
  return null;
}

/** Color dots, a swatch to pick any color and a box to type one. Calls onPick with the new settings. */
export function colorPicker(now, onPick) {
  let mine = accentOf(now);
  const dots = h('div.dots', { role: 'group', 'aria-label': 'Colors' });
  const note = h('p.hint', { role: 'status' });
  const box = h('input.input', { placeholder: 'Or type any color', 'aria-label': 'Type any color', maxlength: 60, autocomplete: 'off', value: mine.id === 'custom' ? mine.first : '' });
  const swatch = h('input.swatch', { type: 'color', 'aria-label': 'Pick any color', title: 'Pick any color', onchange: () => { box.value = swatch.value; note.textContent = ''; pick({ accent: 'custom', color: swatch.value }); } });
  const draw = () => { swatch.value = mine.first; for (const b of dots.children) b.setAttribute('aria-pressed', String(b.dataset.id === mine.id)); };
  // A new color brings its own second one for the gradient.
  const pick = (p) => { mine = accentOf(p); draw(); onPick({ ...p, color2: '' }); };
  dots.append(...Object.entries(ACCENTS).map(([id, [label, color]]) => h('button', { type: 'button', 'data-id': id, style: `--dot:${color}`, onclick: () => { box.value = ''; note.textContent = ''; pick({ accent: id }); } }, h('i'), h('span', label))));
  let wait;
  box.addEventListener('input', () => {
    clearTimeout(wait);
    note.textContent = '';
    const p = colorFrom(box.value);
    if (p) { pick(p); return; }
    if (box.value.trim().length > 2) wait = setTimeout(() => { note.textContent = "I don't know that color. Try a name like mint or dark red, or a code like #12b886."; }, 900);
  });
  draw();
  return h('div.colors', dots, h('div.color-line', swatch, box), note);
}

/* ---------- first start ---------- */

/** The setup that greets a new user. `had` fills it in again when it is run later from Settings. */
export function welcome(done, had) {
  const old = had?.prefs || {};
  const me = { name: had?.name || '', prefs: { theme: old.theme || 'dark', accent: accentOf(old).id, ...(old.color ? { color: old.color } : {}), ...(['all', 'off'].includes(old.open) ? { open: old.open } : {}) } };
  const look = () => applyLook({ ...old, ...me.prefs });
  const holder = h('div.wel-step');
  const gem = h('div.wel-gem');
  const dots = h('div.wel-dots', { 'aria-hidden': 'true' });
  const back = h('button.btn.small.wel-back', { type: 'button', onclick: () => go(at - 1) }, 'Back');
  const root = h('main.wel', gem, holder, dots, back);
  let at = 0;
  let turn = 0;

  const next = (label, props = {}) => h('button.btn.main.wel-next', { type: 'submit', ...props }, label);
  const page = (title, text, onNext, ...kids) => h('form.wel-page', { novalidate: true, onsubmit: (e) => { e.preventDefault(); onNext(); } }, h('h1', title), text && h('p.wel-text', text), kids);

  const PAGES = [
    () => page("Hi, I'm Sapph.", 'Welcome to Sapphire. I ask several AIs at once and give you the one best answer.', () => go(1), next("Let's get started"),
      had ? null : h('p.hint', 'Coming from another computer? ', restoreButton('Restore a backup', enter, 'link'))),
    () => {
      const ok = next('Continue', { disabled: !me.name.trim() });
      const box = h('input.wel-name', { 'aria-label': 'Your name', placeholder: 'Your name', maxlength: 60, autocomplete: 'off', spellcheck: 'false', value: me.name, oninput: () => { me.name = box.value; ok.disabled = !box.value.trim(); } });
      return page("What's your name?", null, () => { me.name = me.name.trim(); if (me.name) go(2); }, box, ok);
    },
    () => page(`Nice to meet you, ${me.name}. What's your favorite color?`, 'Buttons and highlights take it on. I stay blue.', () => go(3), colorPicker(me.prefs, (p) => { me.prefs = { theme: me.prefs.theme, ...(me.prefs.open ? { open: me.prefs.open } : {}), ...p }; look(); }), next('Continue')),
    () => {
      const cards = h('div.wel-themes', { role: 'group', 'aria-label': 'Theme' });
      const draw = () => { for (const b of cards.children) b.setAttribute('aria-pressed', String(b.dataset.id === me.prefs.theme)); };
      cards.append(...Object.entries({ dark: 'Dark', light: 'Light', system: 'Match my computer' }).map(([id, label]) => h('button', { type: 'button', 'data-id': id, onclick: () => { me.prefs.theme = id; draw(); look(); } }, h(`i.mini.${id}`, h('b'), h('b'), h('b')), h('span', label))));
      draw();
      return page('Dark or light?', null, () => go(4), cards, next('Continue'));
    },
    () => {
      const cards = h('div.wel-choice', { role: 'group', 'aria-label': 'Which AIs answer' });
      const ok = next('Continue', { disabled: !me.prefs.open });
      const draw = () => { for (const b of cards.children) b.setAttribute('aria-pressed', String(b.dataset.id === me.prefs.open)); ok.disabled = !me.prefs.open; };
      const card = (id, title, text) => h('button', { type: 'button', 'data-id': id, onclick: () => { me.prefs.open = id; draw(); } }, h('b', title), h('span', text));
      cards.append(card('all', 'Nemotron, for free', 'Works right away, without an account. NVIDIA may keep what you write and learn from it, so leave private things out.'),
        card('off', 'My own AIs', 'Your ChatGPT plan, a key, or an AI that runs on this computer. Sapphire asks when it needs one.'));
      draw();
      return page('Who should answer?', 'You can change this any time. Web searches go to a search service.', () => go(5), cards, ok);
    },
    () => {
      const err = h('p.error', { role: 'alert', hidden: true });
      const ok = next('Open Sapphire');
      const fail = (x) => { root.classList.remove('leave'); err.textContent = x.message; err.hidden = false; ok.disabled = false; };
      return page(`You're all set, ${me.name}.`, 'I will show you around in four short stops. You can skip that.', async () => {
        ok.disabled = true;
        err.hidden = true;
        try {
          const user = await call('POST', 'user', me);
          root.classList.add('leave');
          setTimeout(() => done(user).catch(fail), still() ? 0 : 380);
        } catch (x) { fail(x); }
      }, err, ok);
    },
  ];

  function go(n) {
    const mine = ++turn;
    at = n;
    root.dataset.step = String(n);
    gem.replaceChildren(sapphOrGem(n === PAGES.length - 1 ? 'happy' : 'calm'));
    back.classList.toggle('hide', !n);
    back.inert = !n;
    dots.replaceChildren(...PAGES.map((_, i) => h(`i${i === n ? '.on' : i < n ? '.past' : ''}`)));
    const before = holder.firstElementChild;
    const put = () => {
      if (mine !== turn) return;
      const el = PAGES[n]();
      holder.replaceChildren(el);
      (el.querySelector('.wel-name') || el.querySelector('.wel-next')).focus({ focusVisible: false });
    };
    if (!before || still()) { put(); return; }
    before.inert = true;
    before.classList.add('out');
    setTimeout(put, 190);
  }
  look();
  go(0);
  // Focus needs the page to be on screen first.
  requestAnimationFrame(() => holder.querySelector('.wel-next')?.focus({ focusVisible: false }));
  return root;
}
