/* Gets the text out of a web page: headings, paragraphs, lists and tables, without menus, buttons and cookie notes. */

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', euro: '€', pound: '£', yen: '¥', cent: '¢', deg: '°', copy: '©', reg: '®', trade: '™', times: '×', divide: '÷', plusmn: '±', middot: '·', bull: '•', frac12: '½', frac14: '¼', frac34: '¾', sup2: '²', sup3: '³', micro: 'µ', eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', agrave: 'à', aacute: 'á', acirc: 'â', auml: 'ä', aring: 'å', ccedil: 'ç', iacute: 'í', icirc: 'î', iuml: 'ï', ntilde: 'ñ', oacute: 'ó', ocirc: 'ô', ouml: 'ö', oslash: 'ø', szlig: 'ß', uacute: 'ú', ugrave: 'ù', ucirc: 'û', uuml: 'ü', thinsp: ' ', ensp: ' ', emsp: ' ', shy: '', zwj: '', zwnj: '' };
const char = (n) => (n > 31 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : ' ');
export const decode = (t) => t.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z][a-z0-9]{1,8}));/gi, (all, hex, num, name) => (hex ? char(parseInt(hex, 16)) : num ? char(Number(num)) : NAMED[name] ?? NAMED[name.toLowerCase()] ?? all));

const RAW = new Set(['script', 'style', 'template', 'noscript', 'svg', 'iframe', 'object', 'canvas', 'math', 'textarea', 'title']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const BLOCK = new Set(['p', 'div', 'section', 'article', 'main', 'header', 'footer', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'tr', 'blockquote', 'pre', 'figure', 'figcaption', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'br', 'hr', 'form', 'address', 'details', 'summary', 'caption']);
const NEVER = new Set(['button', 'select', 'dialog']);
const EXTRA = new Set(['nav', 'footer', 'aside']);
const JUNK = /(^|[\s_-])(cookies?|consent|newsletter|breadcrumbs?|share|sharing|social|related|recommended|sidebar|adverts?|ads?|promo|popup|modal|subscribe|comments?|menu|navbar|skip-link)([\s_-]|$)/i;
const HIDDEN = /\s(hidden(?=[\s=/>])|aria-hidden\s*=\s*["']?true|role\s*=\s*["']?(navigation|dialog|menu|search)\b)/i;

/** Where a tag ends. A ">" inside quotes doesn't count. */
function endOfTag(html, at) {
  let quote = '';
  const most = Math.min(html.length, at + 20000);
  for (let i = at; i < most; i++) {
    const c = html[i];
    if (quote) { if (c === quote) quote = ''; } else if (c === '>') return i;
    else if ((c === '"' || c === "'") && html[i - 1] === '=') quote = c;
  }
  return html.indexOf('>', at);
}

/** The text of a page. `strict` also leaves out what looks like a menu, a side bar or a cookie note. */
function textOf(html, strict) {
  const low = html.toLowerCase();
  const out = [];
  const regions = []; // where <main> and <article> start and end in `out`
  const open = [];
  let skip = null; // the element that is being left out, and how deep it is nested in itself
  const say = (t) => { if (!skip) out.push(t); };
  for (let at = 0; at < html.length;) {
    const lt = html.indexOf('<', at);
    if (lt < 0) { say(html.slice(at)); break; }
    if (lt > at) say(html.slice(at, lt));
    if (html.startsWith('<!--', lt)) { const end = html.indexOf('-->', lt + 4); at = end < 0 ? html.length : end + 3; continue; }
    const m = /^<(\/?)([a-z][a-z0-9-]*)/i.exec(html.slice(lt, lt + 40));
    if (!m) { if (/[!?]/.test(html[lt + 1] || '')) { const end = html.indexOf('>', lt); at = end < 0 ? html.length : end + 1; } else { say('<'); at = lt + 1; } continue; }
    const end = endOfTag(html, lt + m[0].length);
    if (end < 0) break;
    const [, close, name] = m;
    const tag = name.toLowerCase();
    const attrs = html.slice(lt + m[0].length, end + 1);
    at = end + 1;
    if (RAW.has(tag)) {
      if (!close && !attrs.endsWith('/>')) { const stop = low.indexOf(`</${tag}`, at); const after = stop < 0 ? -1 : html.indexOf('>', stop); at = after < 0 ? html.length : after + 1; }
      continue;
    }
    if (skip) { if (tag === skip.tag) { skip.deep += close ? -1 : 1; if (!skip.deep) skip = null; } continue; }
    if (!close && !VOID.has(tag)) {
      const label = strict && ['div', 'section', 'ul', 'span', 'p'].includes(tag) && [...attrs.matchAll(/\s(?:class|id)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((x) => x[1] ?? x[2]).join(' ');
      if (NEVER.has(tag) || (strict && (EXTRA.has(tag) || (tag === 'header' && !open.length) || HIDDEN.test(attrs) || (label && JUNK.test(label))))) { skip = { tag, deep: 1 }; continue; }
    }
    if (tag === 'main' || tag === 'article') {
      if (!close) open.push({ tag, from: out.length });
      else { const i = open.findLastIndex((x) => x.tag === tag); if (i >= 0) regions.push({ ...open.splice(i, 1)[0], to: out.length }); }
    }
    if (/^h[1-6]$/.test(tag)) say(close ? '\n' : '\n## ');
    else if (tag === 'li') say(close ? '\n' : '\n- ');
    else if (tag === 'td' || tag === 'th') say(close ? ' | ' : '');
    else if (tag === 'a') say(close ? '\u0002' : '\u0001'); // so a line that is nothing but links can be left out
    else if (tag === 'p' || tag === 'table' || tag === 'blockquote') say('\n\n');
    else if (BLOCK.has(tag)) say('\n');
  }
  for (const x of open) regions.push({ ...x, to: out.length });
  const whole = tidy(out.join(''));
  // The main part when the page says which that is. Several articles next to each other are a list or comments.
  const mains = regions.filter((x) => x.tag === 'main');
  const articles = regions.filter((x) => x.tag === 'article');
  for (const x of [articles.length === 1 && articles[0], ...mains]) {
    if (!x) continue;
    const part = tidy(out.slice(x.from, x.to).join(''));
    if (part.length > 600) return part;
  }
  return whole;
}

/** Clean lines, without those that hold only links, such as a menu. */
function tidy(raw) {
  const lines = decode(raw.replace(/[\t\r\f\v ]+/g, ' ')).split('\n').map((l) => {
    let linked = 0;
    for (const [, t] of l.matchAll(/\u0001([^\u0001\u0002]*)\u0002/g)) linked += t.trim().length;
    const text = l.replace(/[\0-\x08\x0e-\x1f\u200b\ufeff]/g, '').replace(/[ \u00a0]+/g, ' ').replace(/(\| ?)+$/, '').trim();
    const bare = text.replace(/^(## |- )/, '');
    return !bare || (!text.startsWith('## ') && linked > bare.length * 0.7 && bare.length < 200) ? '' : text;
  });
  return lines.filter((l, i) => l !== lines[i - 1] || !l).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** A date as 2026-12-30, or nothing when it can't be right. */
export function dayOf(t) {
  const at = new Date(String(t || '').trim());
  const year = at.getUTCFullYear();
  return year >= 1995 && at.getTime() < Date.now() + 864e5 ? at.toISOString().slice(0, 10) : undefined;
}

export function readHtml(html) {
  const head = html.slice(0, 400000);
  const metas = new Map();
  for (const [tag] of head.matchAll(/<meta\s[^>]{1,3000}>/gi)) {
    const of = (n) => { const m = new RegExp(`\\s${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag); return m && (m[1] ?? m[2]); };
    const name = (of('property') || of('name') || of('itemprop') || '').toLowerCase();
    if (name && !metas.has(name)) metas.set(name, decode(of('content') || '').replace(/\s+/g, ' ').trim());
  }
  const first = (...names) => names.map((n) => metas.get(n)).find(Boolean);
  const said = (key) => new RegExp(`"${key}"\\s*:\\s*"([^"]{8,40})"`).exec(head)?.[1];
  const title = first('og:title', 'citation_title', 'twitter:title') || decode(/<title[^>]*>([^<]{1,400})/i.exec(head)?.[1] || '').replace(/\s+/g, ' ').trim();
  const date = [first('article:modified_time', 'og:updated_time', 'last-modified', 'datemodified'), said('dateModified'), first('article:published_time', 'citation_publication_date', 'dc.date', 'dcterms.date', 'date', 'datepublished', 'pubdate'), said('datePublished'), /<time[^>]{0,300}\sdatetime\s*=\s*["']([^"']{8,40})/i.exec(head)?.[1]].map(dayOf).find(Boolean);
  let text = textOf(html, true);
  if (text.length < 600) {
    // Too much was left out, or the page was put together in an unusual way.
    const all = textOf(html, false);
    if (all.length > text.length * 2) text = all;
  }
  return { title: title.slice(0, 200), site: first('og:site_name')?.slice(0, 60), date, text };
}
