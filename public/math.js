/* Formulas as AIs write them (LaTeX), turned into the MathML every browser can show. What it doesn't know stays as it was written. */

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const words = (t) => Object.fromEntries(t.trim().split(/\s+/).map((x) => x.split(':')));

const LETTERS = words(`alpha:α beta:β gamma:γ delta:δ epsilon:ϵ varepsilon:ε zeta:ζ eta:η theta:θ vartheta:ϑ iota:ι kappa:κ lambda:λ mu:μ nu:ν xi:ξ pi:π rho:ρ sigma:σ tau:τ upsilon:υ phi:ϕ varphi:φ chi:χ psi:ψ omega:ω
  Gamma:Γ Delta:Δ Theta:Θ Lambda:Λ Xi:Ξ Pi:Π Sigma:Σ Upsilon:Υ Phi:Φ Psi:Ψ Omega:Ω infty:∞ partial:∂ nabla:∇ hbar:ℏ ell:ℓ emptyset:∅ varnothing:∅ Re:ℜ Im:ℑ aleph:ℵ degree:° prime:′ dots:… ldots:… cdots:⋯ vdots:⋮ ddots:⋱`);
const SIGNS = words(`times:× cdot:⋅ div:÷ pm:± mp:∓ leq:≤ le:≤ geq:≥ ge:≥ neq:≠ ne:≠ approx:≈ equiv:≡ sim:∼ simeq:≃ cong:≅ propto:∝ ll:≪ gg:≫ to:→ rightarrow:→ leftarrow:← longrightarrow:⟶ leftrightarrow:↔ Rightarrow:⇒ Leftarrow:⇐ Leftrightarrow:⇔ implies:⟹ iff:⟺ mapsto:↦ uparrow:↑ downarrow:↓
  in:∈ notin:∉ ni:∋ subset:⊂ supset:⊃ subseteq:⊆ supseteq:⊇ cup:∪ cap:∩ setminus:∖ land:∧ wedge:∧ lor:∨ vee:∨ neg:¬ lnot:¬ forall:∀ exists:∃ nexists:∄ mid:∣ parallel:∥ perp:⊥ angle:∠ circ:∘ bullet:∙ star:⋆ ast:∗ oplus:⊕ otimes:⊗ therefore:∴ because:∵ triangle:△ checkmark:✓
  int:∫ iint:∬ iiint:∭ oint:∮ lbrace:{ rbrace:} langle:⟨ rangle:⟩ lfloor:⌊ rfloor:⌋ lceil:⌈ rceil:⌉ vert:| lvert:| rvert:| Vert:‖ lVert:‖ rVert:‖`);
const BIG = words('sum:∑ prod:∏ coprod:∐ bigcup:⋃ bigcap:⋂');
const NAMES = new Set('sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh log ln lg exp det dim ker gcd deg arg hom Pr'.split(' '));
const UNDER = new Set('lim max min sup inf limsup liminf argmax argmin'.split(' '));
const SPACES = { ',': 0.17, ':': 0.22, ';': 0.28, ' ': 0.25, '!': 0, quad: 1, qquad: 2, thinspace: 0.17 };
const ACCENTS = { hat: '^', widehat: '^', bar: '¯', overline: '¯', vec: '→', dot: '˙', ddot: '¨', tilde: '~', widetilde: '~', underline: '_' };
const FONTS = { mathbf: 'bold', boldsymbol: 'bold', bm: 'bold' };
const DOUBLE = words('R:ℝ N:ℕ Z:ℤ Q:ℚ C:ℂ P:ℙ E:𝔼 F:𝔽 H:ℍ');
const FENCES = { pmatrix: '()', bmatrix: '[]', Bmatrix: '{}', vmatrix: '||', Vmatrix: '‖‖', matrix: '  ', smallmatrix: '  ', cases: '{ ', array: '  ', aligned: '  ', align: '  ', 'align*': '  ', gathered: '  ', gather: '  ', 'gather*': '  ', split: '  ', equation: '  ', 'equation*': '  ' };

const mo = (t, more = '') => `<mo${more}>${esc(t)}</mo>`;
const mi = (t) => `<mi>${esc(t)}</mi>`;

/** The formula as MathML, or null when something in it is unknown. */
export function math(tex, display) {
  const T = tex.match(/\\[a-zA-Z]+|\\[^a-zA-Z]|\d+(?:[.,]\d+)*|\s+|[^\\\s]/gu) || [];
  if (T.length > 4000) return null;
  let i = 0;
  let deep = 0;
  const blank = () => { while (/^\s/.test(T[i] || '')) i++; };
  const raw = () => { // the text between braces, as it is
    blank();
    if (T[i] !== '{') return T[i++] || '';
    let out = ''; let n = 1; i++;
    while (i < T.length) { if (T[i] === '{') n++; else if (T[i] === '}' && !--n) { i++; return out; } out += T[i++]; }
    throw new Error('open');
  };
  const row = (stop) => {
    if (++deep > 60) throw new Error('deep');
    let out = '';
    for (blank(); i < T.length && !stop(T[i]); blank()) out += scripts();
    deep--;
    return out;
  };
  // Without braces only one digit counts: \\frac12 is a half.
  const one = () => { if (/^\d{2,}$/.test(T[i] || '')) T.splice(i, 1, T[i][0], T[i].slice(1)); return atom().html; };
  const group = () => { blank(); if (T[i] !== '{') return one(); i++; const r = row((t) => t === '}'); if (T[i++] !== '}') throw new Error('open'); return `<mrow>${r}</mrow>`; };
  const fence = () => { blank(); const t = T[i++]; return t === '.' ? '' : t === undefined ? '' : t[0] === '\\' ? { '{': '{', '}': '}', '|': '‖' }[t[1]] || SIGNS[t.slice(1)] || '' : t; };

  function table(name) {
    if (!Object.hasOwn(FENCES, name)) throw new Error(name);
    if (name === 'array') raw(); // how its columns line up
    const rows = [[]];
    for (;;) {
      const cell = row((t) => t === '&' || t === '\\\\' || t === '\\end');
      rows.at(-1).push(cell);
      const t = T[i++];
      if (t === '&') continue;
      if (t === '\\\\') { rows.push([]); continue; }
      if (t !== '\\end' || raw() !== name) throw new Error('end');
      break;
    }
    if (rows.length > 1 && rows.at(-1).join('') === '') rows.pop();
    const lined = /align|split/.test(name);
    const [a, b] = FENCES[name];
    const body = `<mtable${/align|split|gather|equation/.test(name) ? ' displaystyle="true"' : ''}>${rows.map((r) => `<mtr>${r.map((c, k) => `<mtd${lined || name === 'cases' ? ` style="text-align:${lined && k % 2 === 0 ? 'right' : 'left'}"` : ''}>${c}</mtd>`).join('')}</mtr>`).join('')}</mtable>`;
    return `<mrow>${a.trim() ? mo(a, ' fence="true" stretchy="true"') : ''}${body}${b.trim() ? mo(b, ' fence="true" stretchy="true"') : ''}</mrow>`;
  }

  function command(c) {
    if (Object.hasOwn(LETTERS, c)) return { html: mi(LETTERS[c]) };
    if (Object.hasOwn(SIGNS, c)) return { html: mo(SIGNS[c]) };
    if (Object.hasOwn(BIG, c)) return { html: mo(BIG[c]), under: display };
    if (NAMES.has(c)) return { html: `${mi(c)}<mspace width="0.12em"></mspace>`, name: mi(c) };
    if (UNDER.has(c)) return { html: mi(c), under: display };
    if (Object.hasOwn(SPACES, c)) return { html: `<mspace width="${SPACES[c]}em"></mspace>` };
    if (Object.hasOwn(ACCENTS, c)) return { html: c === 'underline' ? `<munder>${group()}${mo('_')}</munder>` : `<mover accent="true">${group()}${mo(ACCENTS[c], /^(over|wide)/.test(c) ? '' : ' stretchy="false"')}</mover>` };
    if (/^[dtc]?frac$/.test(c)) { const a = group(); return { html: `<mfrac${c === 'dfrac' ? ' displaystyle="true"' : ''}>${a}${group()}</mfrac>` }; }
    if (/^[dt]?binom$/.test(c)) { const a = group(); return { html: `<mrow>${mo('(')}<mfrac linethickness="0">${a}${group()}</mfrac>${mo(')')}</mrow>` }; }
    if (c === 'sqrt') { blank(); if (T[i] !== '[') return { html: `<msqrt>${group()}</msqrt>` }; i++; const n = row((t) => t === ']'); i++; return { html: `<mroot>${group()}<mrow>${n}</mrow></mroot>` }; }
    if (['text', 'textrm', 'textbf', 'textit', 'mbox', 'mathrm', 'operatorname', 'mathsf', 'mathtt', 'mathit'].includes(c)) { const t = raw(); return { html: `<mtext>${esc(t.replace(/^\s|\s$/g, '\u00a0').replace(/\\([%$&#_{}])/g, '$1'))}</mtext>` }; }
    if (c === 'mathbb') { const t = raw(); return { html: mi([...t].map((x) => DOUBLE[x] || x).join('')) }; }
    if (['mathcal', 'mathscr', 'mathfrak'].includes(c)) return { html: mi(raw()) };
    if (Object.hasOwn(FONTS, c)) return { html: `<mrow style="font-weight:bold">${group()}</mrow>` };
    if (c === 'boxed') return { html: `<mrow class="boxed">${group()}</mrow>` };
    if (c === 'overset' || c === 'stackrel') { const a = group(); return { html: `<mover>${group()}${a}</mover>` }; }
    if (c === 'underset') { const a = group(); return { html: `<munder>${group()}${a}</munder>` }; }
    if (c === 'overbrace' || c === 'underbrace') return { html: c[0] === 'o' ? `<mover>${group()}${mo('⏞')}</mover>` : `<munder>${group()}${mo('⏟')}</munder>`, under: true };
    if (c === 'left') {
      const a = fence();
      const r = row((t) => t === '\\right');
      if (T[i++] !== '\\right') throw new Error('left');
      const b = fence();
      return { html: `<mrow>${a && mo(a, ' fence="true" stretchy="true"')}${r}${b && mo(b, ' fence="true" stretchy="true"')}</mrow>` };
    }
    if (/^[bB]igg?[lrm]?$/.test(c)) return { html: mo(fence()) };
    if (c === 'begin') return { html: table(raw()) };
    if (['displaystyle', 'textstyle', 'limits', 'nolimits', 'nonumber', 'notag', 'hline'].includes(c)) return { html: '' };
    if (c === 'tag') { raw(); return { html: '' }; }
    if (c === 'pmod') return { html: `<mrow>${mo('(')}<mtext>mod&nbsp;</mtext>${group()}${mo(')')}</mrow>` };
    if (c === 'bmod' || c === 'mod') return { html: `<mtext>&nbsp;mod&nbsp;</mtext>` };
    if (c === 'not') { blank(); const n = atom().html; return { html: n.replace(/(<\/m[oi]>)$/, '\u0338$1') }; }
    if (c === 'phantom') { raw(); return { html: '' }; }
    if ('{}%$&#_|'.includes(c)) return { html: mo(c === '|' ? '‖' : c) };
    throw new Error(c);
  }
  function atom() {
    blank();
    const t = T[i];
    if (t === undefined || t === '}' || t === '&') throw new Error('empty');
    if (t === '{') return { html: group() };
    i++;
    if (t[0] === '\\') return command(t.slice(1));
    if (/^\d/.test(t)) return { html: `<mn>${esc(t)}</mn>` };
    if (/^\p{L}$/u.test(t)) return { html: mi(t) };
    if (t === "'") return { html: mo('′') };
    if ('([)]|'.includes(t)) return { html: mo(t, ' stretchy="false"') };
    return { html: mo(t === '-' ? '−' : t === '*' ? '∗' : t) };
  }
  function scripts() {
    const base = T[i] === '^' || T[i] === '_' ? { html: '<mrow></mrow>' } : atom();
    let low; let high;
    for (blank(); ['^', '_', "'", '\\limits', '\\nolimits'].includes(T[i]); blank()) {
      const t = T[i++];
      if (t[0] === '\\') continue;
      if (t === "'") { let n = 1; while (T[i] === "'") { n++; i++; } high = (high || '') + mo('′'.repeat(n)); } else if (t === '^') high = (high || '') + group(); else low = group();
    }
    if (low === undefined && high === undefined) return base.html;
    if (high !== undefined) high = `<mrow>${high}</mrow>`;
    const [both, sub, sup] = base.under ? ['munderover', 'munder', 'mover'] : ['msubsup', 'msub', 'msup'];
    const on = base.name || base.html;
    const all = low !== undefined && high !== undefined ? `<${both}>${on}${low}${high}</${both}>` : low !== undefined ? `<${sub}>${on}${low}</${sub}>` : `<${sup}>${on}${high}</${sup}>`;
    return base.name ? `${all}<mspace width="0.12em"></mspace>` : all;
  }
  try {
    // Lines without a table around them still count as lines.
    const lines = [];
    for (;;) { lines.push(row((t) => t === '\\\\' || t === '}')); if (T[i] === '}') return null; if (i++ >= T.length) break; }
    const body = lines.length > 1 ? `<mtable displaystyle="true">${lines.map((l) => `<mtr><mtd>${l}</mtd></mtr>`).join('')}</mtable>` : lines[0];
    if (!body) return null;
    return `<math${display ? ' display="block"' : ''}><mrow>${body}</mrow></math>`;
  } catch { return null; }
}

/** Where a formula in running text starts and ends. A single dollar sign is mostly money, so there it has to look like a formula. */
export const INLINE = /\\\((.+?)\\\)|\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|(?<![\\\w$])\$(?=[^\s$])((?:[^$\n\\]|\\.)*?[^\s$\\])\$(?![\w$])/g;
export const looksLike = (t) => /[\\^_=]|^\p{L}$|^\p{L}\s*[<>+*/-]/u.test(t) && t.length < 400;
