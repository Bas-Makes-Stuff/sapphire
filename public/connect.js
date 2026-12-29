import { h, icon, call, copy, still, dropDialog } from './ui.js';
import { S, savePrefs, loadModels, refresh } from './app.js';
import { openSettings } from './settings.js';

export const web = (href, label) => h('a.btn.small', { href, target: '_blank', rel: 'noreferrer' }, icon('open'), label);

// What a key from these services looks like, so a freshly copied one can be recognised.
const LOOKS = { google: /^(AIza[\w-]{35}|AQ\.[\w.-]{20,300})$/, groq: /^gsk_\w{30,}$/ };

/** Asks to connect one AI, right where it is needed. Runs `then` once it works. `why` names what needs it. */
export function connect(id, { why, then } = {}) {
  const p = S.providers.find((x) => x.id === id);
  if (!p) return;
  let ok = false;
  const err = h('p.error', { role: 'alert', hidden: true });
  const d = h('dialog.connect', { 'aria-label': `Connect ${p.name}` });
  const fail = (x) => { err.textContent = x.message; err.hidden = false; };
  const finish = () => (then ? then() : refresh());
  const done = async (note) => {
    await loadModels().catch(() => {});
    if (!d.open) { finish(); return; }
    ok = true;
    d.replaceChildren(h('div.yes', h('span.ring', icon('check')), h('h2', p.plan === 'open' ? 'All set' : `${p.name} is connected`), note && h('p.hint', note), note && h('button.btn.main', { type: 'button', onclick: () => d.close() }, 'Got it')));
    d.querySelector('button')?.focus();
    if (!note) setTimeout(() => d.close(), still() ? 700 : 1200);
  };
  /** A button that shows it is busy and puts itself back when it fails. */
  const act = (label, busy, fn) => {
    const b = h('button.btn.main', { type: 'submit' }, label);
    const run = async (work) => {
      if (b.disabled) return;
      err.hidden = true; b.disabled = true; b.textContent = busy;
      try { await work(b); } catch (x) { fail(x); b.disabled = false; b.textContent = label; }
    };
    return { b, run, form: (e) => { e.preventDefault(); run(fn); } };
  };
  const page = (title, text, { b, form }, ...kids) => h('form', { novalidate: true, onsubmit: form },
    h('h2', title), text && h('p.hint', text), kids, err, h('div.row.end', h('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel'), b));

  /** Signs in through the normal browser and waits until that is done. */
  const viaBrowser = async (b, id, body = {}) => {
    const { url, flow } = await call('POST', `plans/${id}`, body);
    window.open(url, '_blank');
    b.textContent = 'Finish in your browser';
    for (;;) {
      await new Promise((r) => { setTimeout(r, 1500); });
      if (!d.open) return false;
      if ((await call('POST', `plans/${id}-poll`, { flow })).connected) return true;
    }
  };

  const PAGES = {
    openrouter: () => page('Connect OpenRouter', `${why ? `${why} needs an OpenRouter account. ` : ''}Sign in once in your browser and press Authorize. There is no key to copy.`,
      act('Continue with OpenRouter', 'Opening your browser…', async (b) => { if (await viaBrowser(b, 'openrouter')) await done(); }),
      h('p.hint', 'Free: 50 requests a day with its free AIs. With credit on your account: hundreds more, including Gemini and GPT. Sapphire only uses paid ones when you pick them yourself.'),
      h('p.hint', 'Already have a key? ', h('button.link', { type: 'button', onclick: () => { d.replaceChildren(PAGES.key()); d.querySelector('input').focus(); } }, 'Use it instead'))),
    kilo: () => page('Turn on the free AIs?', 'Nemotron, Particle-1, Beam and others answer without an account. Their makers may keep what you write and learn from it, so leave private things out.',
      act('Turn on', 'Turning on…', async () => {
        await savePrefs({ open: 'all' });
        await loadModels();
        if (!S.models.some((x) => x.provider === 'kilo' && x.ready)) throw new Error("The free AIs can't be reached right now. Check your internet connection.");
        await done();
      }),
      !S.models.some((x) => x.ready) && h('p.hint', 'Rather use your own? ', h('button.link', { type: 'button', onclick: () => { d.close(); openSettings('models'); } }, 'Connect one'))),
    cloudflare: () => {
      const field = (label, placeholder, type) => h('input.input', { type, autocomplete: 'off', spellcheck: 'false', placeholder, 'aria-label': label });
      const account = field('Account ID', 'Account ID', 'text');
      const token = field('API token', 'API token', 'password');
      return page('Connect Cloudflare', `${why ? `${why} needs a free Cloudflare account. ` : ''}Makes FLUX.2 pictures, about 95 a day free, without a payment card.`,
        act('Connect', 'Checking…', async () => {
          const [a, t] = [account.value.trim(), token.value.trim()];
          if (!/^[0-9a-f]{32}$/i.test(a)) { account.focus(); throw new Error('Paste the Account ID first. It has 32 letters and numbers.'); }
          if (!t) { token.focus(); throw new Error('Paste the API token too.'); }
          await call('PUT', 'keys/cloudflare', { key: `${a.toLowerCase()}:${t}` });
          await done();
        }),
        h('ol', h('li', 'Open Workers AI and sign in or make an account.'), h('li', 'Choose Use REST API, then Create a Workers AI API Token, and copy the token.'), h('li', 'Copy the Account ID on the same page.')),
        h('div.row', web(p.keyUrl, 'Open Workers AI')), account, token, h('p.hint', 'Encrypted on this computer and only sent to Cloudflare.'));
    },
    ollama: () => page('Run AIs on this computer', 'Install Ollama and download a model in it. Sapphire finds it by itself.',
      act('Check again', 'Checking…', async () => {
        await loadModels();
        if (!S.providers.find((x) => x.id === 'ollama').connected) throw new Error("Sapphire can't find Ollama yet. Is it running, with a model in it?");
        await done();
      }), h('div.row', web(p.keyUrl, 'Get Ollama'))),
    chatgpt: () => {
      const signIn = async (b, other) => {
        if (!(await viaBrowser(b, 'chatgpt', { other }))) return;
        await done(p.known ? null : 'Questions you ask ChatGPT in Sapphire count towards your plan. You can see and limit that in your ChatGPT settings.');
      };
      const go = act('Continue with ChatGPT', 'Opening your browser…', (b) => signIn(b, false));
      return page('Use your ChatGPT plan', `${why ? `${why} needs a ChatGPT Plus or Pro plan. ` : ''}${p.note}`, go,
        p.known && h('div.row', h('button.btn.small', { type: 'button', onclick: () => go.run((b) => signIn(b, true)) }, 'Use another account')));
    },
    claudeplan: () => {
      const cmd = (text) => h('button.cmd', { type: 'button', title: 'Copy', onclick: () => copy(text, 'Copied. Paste it there and press Enter.') }, h('code', text), icon('copy'));
      const win = S.info.platform === 'win32';
      return page('Use your Claude plan', `${why ? `${why} needs a Claude Pro or Max plan. ` : ''}For your own use on your own computer only. Anthropic doesn't let apps offer Claude plans to other people.`,
        act('Check and connect', 'Checking…', async () => { await call('POST', 'plans/claude', {}); await done(); }),
        h('ol', h('li', `Install Claude Code, Anthropic's own program. Open ${win ? 'PowerShell' : 'Terminal'} and paste:`, cmd(win ? 'irm https://claude.ai/install.ps1 | iex' : 'curl -fsSL https://claude.ai/install.sh | bash')),
          h('li', `Open a new ${win ? 'PowerShell' : 'Terminal'} window, paste this and sign in with your Claude account:`, cmd('claude auth login')), h('li', 'Come back here.')),
        h('div.row', web('https://code.claude.com/docs/en/setup', 'Help with installing')));
    },
    key: () => {
      const free = p.plan === 'free';
      const looks = LOOKS[p.id];
      let fresh;
      const input = h('input.input', { type: 'password', autocomplete: 'off', placeholder: looks ? 'Or paste your key here' : 'Paste your key here', 'aria-label': `${p.name} key` });
      const get = web(p.keyUrl, free ? 'Get a free key' : 'Get a key');
      if (looks) {
        // Looks at the clipboard only after the user went to get a key, and only keeps something that is one.
        const grab = async () => {
          if (!d.open || input.value) return;
          const t = (await navigator.clipboard.readText().catch(() => '')).trim();
          if (looks.test(t) && !input.value) { input.value = fresh = t; input.form.requestSubmit(); }
        };
        get.addEventListener('click', () => { addEventListener('focus', grab); d.addEventListener('close', () => removeEventListener('focus', grab)); });
      }
      return page(`Connect ${p.name}`, `${why ? `${why} needs ${free ? 'a free' : 'a'} key. ` : ''}${p.note}`,
        act('Connect', 'Checking…', async (b) => {
          const key = input.value.trim();
          if (!key) { input.focus(); throw new Error('Paste your key first.'); }
          // A key Google just made can take a minute before it works.
          for (let tries = p.id === 'google' && key === fresh ? 7 : 0; ; tries--) {
            try { await call('PUT', `keys/${p.id}`, { key }); break; } catch (x) { if (tries < 1 || !d.open) throw x; }
            b.textContent = 'Waiting for Google…';
            await new Promise((r) => { setTimeout(r, 10e3); });
            if (!d.open) return;
          }
          await done();
        }),
        looks && h('p.hint', `${p.id === 'google' ? 'Google has no sign-in for other apps, but its key is free. ' : ''}Sign in there, create a key and press Copy. Sapphire picks it up when you come back.`),
        h('div.row', get, p.app && web(p.app, 'Open its free app')), input,
        h('p.hint', 'Encrypted on this computer and only sent to this service.'));
    },
  };
  d.append((PAGES[p.id] || PAGES.key)());
  d.addEventListener('close', () => { dropDialog(d); if (ok) finish(); });
  document.body.append(d);
  d.showModal();
  (d.querySelector('input') || d.querySelector('.btn.main'))?.focus({ focusVisible: false });
}
