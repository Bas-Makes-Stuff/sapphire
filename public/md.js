// Small, safe Markdown renderer: everything is escaped first, then marked up.
import { cells, isRule } from './live.js';
import { INLINE, looksLike, math } from './math.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const WORDS = new Set(('abstract and as async await break case catch class const continue def default del do elif else enum except export extends false finally fn for from func function global if implements import in include instanceof interface is lambda let match mod mut namespace new nil none not null or package pass private protected public pub raise return self static struct super switch this throw trait true try type typeof undefined unless until use using var void when where while with yield None True False echo param foreach begin end process').split(' '));

export function highlight(code, lang = '') {
  if (code.length > 60000) return esc(code);
  const hash = /^(py|python|sh|bash|shell|powershell|ps1|rb|ruby|yaml|yml|toml|r|dockerfile|makefile)$/i.test(lang);
  if (/^(html|xml|svg|vue)$/i.test(lang)) {
    return code.split(/(<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>)/).map((p, i) => {
      if (i % 2 === 0) return esc(p);
      if (p.startsWith('<!--')) return `<i class="c">${esc(p)}</i>`;
      return esc(p).replace(/^(&lt;\/?)([\w-]+)/, '$1<i class="k">$2</i>').replace(/([\w-:@]+)(=)(&quot;[\s\S]*?&quot;|&#39;[\s\S]*?&#39;)/g, '<i class="f">$1</i>$2<i class="s">$3</i>');
    }).join('');
  }
  const comment = hash ? '#[^\\n]*|<#[\\s\\S]*?#>' : '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/';
  const re = new RegExp(`(${comment})|("""[\\s\\S]*?"""|'''[\\s\\S]*?'''|"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`)|(#[0-9a-fA-F]{3,8}\\b|\\b\\d[\\w.]*)|([A-Za-z_$][\\w$]*)(\\s*\\()?`, 'g');
  let out = '';
  let at = 0;
  for (const m of code.matchAll(re)) {
    out += esc(code.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1]) out += `<i class="c">${esc(m[1])}</i>`;
    else if (m[2]) out += `<i class="s">${esc(m[2])}</i>`;
    else if (m[3]) out += `<i class="n">${esc(m[3])}</i>`;
    else out += (WORDS.has(m[4]) ? `<i class="k">${esc(m[4])}</i>` : m[5] ? `<i class="f">${esc(m[4])}</i>` : esc(m[4])) + (m[5] || '');
  }
  return out + esc(code.slice(at));
}

const safeUrl = (u) => /^(https?:\/\/|mailto:)/i.test(u);

function inline(raw, sources) {
  const keep = [];
  const hold = (html) => `\u0001${keep.push(html) - 1}\u0002`;
  let s = raw.replace(/[\u0001\u0002]/g, '');
  s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, t, c) => hold(`<code>${esc(c.trim())}</code>`));
  s = s.replace(INLINE, (all, a, b, c, d) => {
    const tex = a ?? b ?? c ?? d;
    if (d !== undefined && !looksLike(d)) return all;
    const html = math(tex, b !== undefined || c !== undefined);
    return html ? hold(html) : all;
  });
  // An address may have brackets in it, like https://en.wikipedia.org/wiki/Mercury_(planet).
  s = s.replace(/!?\[([^\]\n]+)\]\((<[^>\n]+>|(?:[^\s()]|\([^\s()]*\))+)(?:\s+"[^"]*")?\)/g, (all, t, u) => {
    u = u.replace(/^<|>$/g, '');
    // Links to Sapphire's own pages. They only open a page, whoever wrote them.
    if (/^sapphire:[a-z]+(\/[a-z]+)?$/.test(u)) return hold(`<button type="button" class="go" data-go="${esc(u.slice(9))}">${esc(t)}</button>`);
    return safeUrl(u) ? hold(`<a href="${esc(u)}" target="_blank" rel="noreferrer">${esc(t)}</a>`) : all;
  });
  s = s.replace(/\bhttps?:\/\/(?:[^\s<>"'()\]]|\([^\s<>"'()\]]*\))+(?<![.,;:!?])/g, (u) => hold(`<a href="${esc(u)}" target="_blank" rel="noreferrer">${esc(u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60))}</a>`));
  if (sources?.length) {
    s = s.replace(/\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g, (all, list) => {
      const ns = list.split(',').map(Number);
      if (!ns.every((n) => sources[n - 1])) return all;
      return hold(ns.map((n) => `<a class="cite" data-n="${n}" href="${esc(sources[n - 1].url)}" target="_blank" rel="noreferrer" title="${esc([sources[n - 1].title, sources[n - 1].site, sources[n - 1].date].filter(Boolean).join('\n'))}">${n}</a>`).join(''));
    });
  }
  s = esc(s)
    .replace(/\*\*\*(?=\S)([\s\S]*?\S)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>')
    .replace(/&lt;br\s*\/?&gt;/gi, '<br>');
  return s.replace(/\u0001(\d+)\u0002/g, (_, i) => keep[i]).replace(/\u0001(\d+)\u0002/g, (_, i) => keep[i]);
}

const codeBlock = (code, lang) =>
  `<div class="code"><div class="code-top"><span>${esc(lang || 'text')}</span><button type="button" data-copy-code>Copy</button></div><pre><code>${highlight(code, lang)}</code></pre></div>`;

/** `blocks` collects the checklists and tables, with their own text and title, so the page can bring them to life. */
export function markdown(src, sources, blocks) {
  const lines = String(src).replace(/\r/g, '').split('\n');
  const I = (t) => inline(t, sources);
  let i = 0;
  /** Remembers a block that started at line `from`. Its title is a heading or bold line right above it. */
  const keep = (kind, from) => {
    let end = i;
    while (end > from && !lines[end - 1].trim()) end--;
    let up = from - 1;
    while (up >= 0 && !lines[up].trim()) up--;
    const t = /^(?:#{1,6}\s+(.+?)\s*#*|\*\*([^*]+)\*\*:?)\s*$/.exec(lines[up] || '');
    return ` data-live="${blocks.push({ kind, raw: lines.slice(from, end).join('\n'), title: (t?.[1] || t?.[2] || '').trim() }) - 1}"`;
  };
  const LI = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;

  function list(indent) {
    const first = LI.exec(lines[i]);
    const ordered = /\d/.test(first[2]);
    let html = ordered ? `<ol start="${parseInt(first[2], 10)}">` : '<ul>';
    while (i < lines.length) {
      const m = LI.exec(lines[i]);
      if (!m || m[1].length < indent || /\d/.test(m[2]) !== ordered) break;
      i++;
      let body = m[3];
      let extra = '';
      while (i < lines.length) {
        const n = LI.exec(lines[i]);
        if (n && n[1].length > indent + 1) { extra += list(n[1].length); continue; }
        if (n) break;
        if (!lines[i].trim()) {
          const next = lines[i + 1] || '';
          if (/^\s{2,}\S/.test(next) || LI.exec(next)) { i++; if (!/^\s{2,}\S/.test(next)) break; continue; }
          break;
        }
        if (!/^\s{2,}/.test(lines[i])) break;
        const f = /^\s*(```+|~~~+)\s*([\w+#.-]*)/.exec(lines[i]);
        if (f) { extra += fence(f); continue; }
        if (extra) extra += `<p>${I(lines[i].trim())}</p>`; else body += `\n${lines[i].trim()}`;
        i++;
      }
      const task = /^\[([ xX~])\]\s+/.exec(body);
      html += `<li${task ? ' class="task"' : ''}>${task ? `<span class="box">${/x/i.test(task[1]) ? '✓' : ''}</span>` : ''}${I(task ? body.slice(task[0].length) : body)}${extra}</li>`;
    }
    return html + (ordered ? '</ol>' : '</ul>');
  }
  function fence(f) {
    const pad = /^\s*/.exec(lines[i])[0].length;
    const buf = [];
    i++;
    while (i < lines.length && !new RegExp(`^\\s*${f[1][0]}{${f[1].length},}\\s*$`).test(lines[i])) buf.push(lines[i++].replace(new RegExp(`^\\s{0,${pad}}`), ''));
    i++;
    return codeBlock(buf.join('\n'), f[2]);
  }

  let out = '';
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = /^\s*(```+|~~~+)\s*([\w+#.-]*)/.exec(l))) { out += fence(m); continue; }
    if ((m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(l))) { const n = Math.min(m[1].length + 1, 5); out += `<h${n}>${I(m[2])}</h${n}>`; i++; continue; }
    // A formula on lines of its own.
    if ((m = /^\s*(\\\[|\$\$)/.exec(l))) {
      const shut = m[1] === '$$' ? '$$' : '\\]';
      let to = i;
      const has = (k) => lines[k].slice(k === i ? lines[k].indexOf(m[1]) + 2 : 0).includes(shut);
      while (to < lines.length && to < i + 60 && !has(to)) to++;
      const whole = to < lines.length && to < i + 60 ? lines.slice(i, to + 1).join('\n').trim() : '';
      const html = whole.endsWith(shut) && math(whole.slice(2, -2), true);
      if (html) { out += `<div class="math">${html}</div>`; i = to + 1; continue; }
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out += '<hr>'; i++; continue; }
    if (/^\s*>/.test(l)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      out += `<blockquote>${markdown(buf.join('\n'), sources)}</blockquote>`;
      continue;
    }
    if (l.includes('|') && isRule(lines[i + 1])) {
      const from = i;
      const head = cells(l);
      const al = cells(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : 'left'));
      i += 2;
      let rows = '';
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        const c = cells(lines[i++]);
        rows += `<tr>${head.map((_, k) => `<td style="text-align:${al[k] || 'left'}">${I(c[k] || '')}</td>`).join('')}</tr>`;
      }
      out += `<div class="table"${blocks ? keep('table', from) : ''}><table><thead><tr>${head.map((c, k) => `<th style="text-align:${al[k] || 'left'}">${I(c)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
      continue;
    }
    if (LI.test(l)) {
      const from = i;
      const html = list(LI.exec(l)[1].length);
      out += blocks && /^\s*\S+\s+\[[ xX~]\]\s/.test(l) ? `<div class="todo"${keep('list', from)}>${html}</div>` : html;
      continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^\s*(```|~~~|#{1,6}\s|>|\\\[|\$\$)/.test(lines[i]) && !(buf.length && LI.test(lines[i])) && !(lines[i].includes('|') && isRule(lines[i + 1]))) buf.push(lines[i++]);
    if (!buf.length) buf.push(lines[i++]);
    out += `<p>${I(buf.join('\n')).replace(/\n/g, '<br>')}</p>`;
  }
  return out;
}
