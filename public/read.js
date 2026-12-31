/* Reading files in the window, for a chat or a project: PDF, Word, Excel, PowerPoint, and anything that is text.
   Everything happens on this computer. */
import { h } from './ui.js';
import { MAX_FILE, isPdf, isSecret } from './readable.js';

const PAGE_PICTURES = 4;
/** The first pages of a PDF as pictures, for one that was scanned and holds no text. */
async function pagePictures(doc) {
  const out = [];
  for (let n = 1; n <= Math.min(doc.numPages, PAGE_PICTURES); n++) {
    const page = await doc.getPage(n);
    const size = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(3, 1500 / Math.max(size.width, size.height)) });
    const canvas = h('canvas', { width: Math.round(viewport.width), height: Math.round(viewport.height) });
    await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport, background: '#fff' }).promise;
    out.push(canvas.toDataURL('image/jpeg', 0.85));
    page.cleanup();
  }
  return out;
}

/** The text of a PDF with a form feed between the pages, or pictures of the first pages when it has no text. */
async function readPdf(file, progress = () => {}) {
  const pdf = await import('/vendor/pdf.mjs');
  pdf.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.mjs';
  let doc;
  try { doc = await pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, useWasm: false, disableFontFace: true, verbosity: 0 }).promise; } catch (e) {
    throw new Error(e?.name === 'PasswordException' ? `${file.name} has a password. Save a copy without one first.` : `Couldn't read ${file.name}. The file may be damaged.`);
  }
  const pages = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      if (n % 10 === 0) progress(`Reading ${file.name}, page ${n} of ${doc.numPages}`);
      const page = await doc.getPage(n);
      let text = '';
      let last = null;
      for (const x of (await page.getTextContent()).items) {
        if (x.str === undefined) continue;
        const y = x.transform[5];
        // A larger step down the page is a new paragraph.
        if (last !== null && text.endsWith('\n') && last - y > (x.height || 10) * 1.8) text += '\n';
        text += x.str + (x.hasEOL ? '\n' : '');
        if (x.str.trim()) last = y;
      }
      pages.push(text.trim());
      page.cleanup();
    }
    return pages.some(Boolean) ? { text: pages.join('\f') } : { text: '', pictures: await pagePictures(doc) };
  } finally { doc.destroy?.(); }
}

/* ---------- Office files: a zip with XML inside ---------- */

const UNPACKED = 80e6; // a small file that unpacks to more than this is not a normal document
/** Opens a zip. Gives back a function that reads one file from it as XML. */
async function unzip(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const at = new DataView(bytes.buffer);
  let end = bytes.length - 22;
  while (end >= 0 && at.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('no zip');
  const entries = new Map();
  let p = at.getUint32(end + 16, true);
  for (let n = at.getUint16(end + 10, true); n--;) {
    const [name, extra, note] = [28, 30, 32].map((o) => at.getUint16(p + o, true));
    entries.set(new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + name)), { how: at.getUint16(p + 10, true), size: at.getUint32(p + 20, true), whole: at.getUint32(p + 24, true), from: at.getUint32(p + 42, true) });
    p += 46 + name + extra + note;
  }
  let room = UNPACKED;
  const read = async (path) => {
    const e = entries.get(path);
    if (!e) return null;
    if ((room -= e.whole) < 0) throw new Error('too big');
    const from = e.from + 30 + at.getUint16(e.from + 26, true) + at.getUint16(e.from + 28, true);
    const part = new Blob([bytes.subarray(from, from + e.size)]);
    const text = await new Response(e.how ? part.stream().pipeThrough(new DecompressionStream('deflate-raw')) : part).text();
    return new DOMParser().parseFromString(text, 'application/xml');
  };
  return { read, names: [...entries.keys()] };
}

const all = (el, name) => [...(el?.getElementsByTagNameNS('*', name) || [])];
const kids = (el, name) => [...(el?.children || [])].filter((x) => x.localName === name);
const cell = (t) => t.replace(/\s*\n\s*/g, ' ').replaceAll('|', '\\|').trim();

async function readWord({ read }) {
  const words = (p) => all(p, '*').map((x) => (x.localName === 't' ? x.textContent : x.localName === 'tab' && x.parentElement.localName === 'r' ? '\t' : ['br', 'cr'].includes(x.localName) ? '\n' : '')).join('');
  const block = (el) => [...el.children].map((x) => {
    if (x.localName === 'p') {
      const style = all(x, 'pStyle')[0]?.getAttribute('w:val') || '';
      const level = /^(?:heading|kop|berschrift|titre)\s*(\d)/i.exec(style.replace(/^Ü/, ''))?.[1] || (/^title$/i.test(style) ? 1 : 0);
      const text = words(x).trim();
      return !text ? '' : level ? `${'#'.repeat(level)} ${text}` : all(x, 'numPr').length ? `- ${text}` : text;
    }
    if (x.localName === 'tbl') {
      const rows = kids(x, 'tr').map((r) => `| ${kids(r, 'tc').map((c) => cell(kids(c, 'p').map(words).join(' '))).join(' | ')} |`);
      return [rows[0], `|${' --- |'.repeat(kids(kids(x, 'tr')[0], 'tc').length)}`, ...rows.slice(1)].join('\n');
    }
    return x.localName === 'sdt' ? block(kids(x, 'sdtContent')[0] || x) : '';
  }).join('\n');
  const body = all(await read('word/document.xml'), 'body')[0];
  return block(body).replace(/\n{3,}/g, '\n\n');
}

const column = (ref) => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const csv = (v) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
async function readSheets({ read }) {
  const shared = all(await read('xl/sharedStrings.xml'), 'si').map((x) => all(x, 't').filter((t) => t.parentElement.localName !== 'rPh').map((t) => t.textContent).join(''));
  // A date is a number that is only shown as one.
  const styles = await read('xl/styles.xml');
  const own = new Map(all(styles, 'numFmt').map((x) => [x.getAttribute('numFmtId'), x.getAttribute('formatCode')]));
  const dates = kids(all(styles, 'cellXfs')[0], 'xf').map((x) => { const id = Number(x.getAttribute('numFmtId')); return (id > 13 && id < 23) || /[dmyh]/i.test((own.get(String(id)) || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')); });
  const day = (n) => { const d = new Date(Math.round((n - 25569) * 864e5)).toISOString(); return n % 1 ? (n < 1 ? d.slice(11, 16) : d.slice(0, 16).replace('T', ' ')) : d.slice(0, 10); };
  const links = new Map(all(await read('xl/_rels/workbook.xml.rels'), 'Relationship').map((x) => [x.getAttribute('Id'), x.getAttribute('Target').replace(/^\/?(xl\/)?/, 'xl/')]));
  const out = [];
  for (const s of all(await read('xl/workbook.xml'), 'sheet')) {
    const page = await read(links.get(s.getAttribute('r:id')));
    if (!page) continue;
    const rows = all(page, 'row').map((r) => {
      const line = [];
      for (const c of kids(r, 'c')) {
        const type = c.getAttribute('t');
        const v = kids(c, 'v')[0]?.textContent ?? '';
        line[column(c.getAttribute('r') || '') < 0 ? line.length : column(c.getAttribute('r'))] = type === 's' ? shared[v] || '' : type === 'inlineStr' ? all(c, 't').map((t) => t.textContent).join('') : type === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : !type && v && dates[c.getAttribute('s')] && Number(v) < 2958466 ? day(Number(v)) : v;
      }
      return Array.from(line, (v) => csv(v || '')).join(',');
    }).filter((x) => x.replaceAll(',', ''));
    if (rows.length) out.push(`# Sheet: ${s.getAttribute('name')}\n${rows.join('\n')}`);
  }
  return out.join('\n\n');
}

async function readSlides({ read, names }) {
  const slides = names.filter((x) => /^ppt\/slides\/slide\d+\.xml$/.test(x)).sort((a, b) => a.match(/\d+/)[0] - b.match(/\d+/)[0]);
  const out = [];
  for (const s of slides) out.push(all(await read(s), 'p').map((p) => all(p, 't').map((t) => t.textContent).join('')).filter((t) => t.trim()).join('\n'));
  return out.some(Boolean) ? out.join('\f') : '';
}

const OFFICE = { docx: readWord, docm: readWord, xlsx: readSheets, xlsm: readSheets, pptx: readSlides, pptm: readSlides };
const OLD = { doc: 'Word', xls: 'Excel', ppt: 'PowerPoint' };
const extOf = (name) => /\.(\w+)$/.exec(name.toLowerCase())?.[1] || '';
export const isOffice = (name) => Object.hasOwn(OFFICE, extOf(name));

/** The words of any file: { text } and sometimes { pictures }. Throws what to tell the user when it can't be read. */
export async function readFile(file, progress) {
  const { name, size } = file;
  const ext = extOf(name);
  if (isSecret(name)) throw new Error(`${name} looks like it holds passwords or keys, so it was left out.`);
  if (!size) throw new Error(`${name} is empty, or a folder.`);
  if (size > 1e8) throw new Error(`${name} is too big.`);
  if (isPdf(name)) return readPdf(file, progress);
  if (isOffice(name)) {
    let text;
    try { text = await OFFICE[ext](await unzip(file)); } catch { throw new Error(`Couldn't read ${name}. It may be damaged or have a password.`); }
    if (!text.trim()) throw new Error(`There is no text in ${name}.`);
    return { text };
  }
  if (Object.hasOwn(OLD, ext)) throw new Error(`${name} is an old ${OLD[ext]} file. Save it as .${ext}x first.`);
  const text = size <= MAX_FILE * 2 ? new TextDecoder().decode(await file.arrayBuffer()) : null;
  const start = text?.slice(0, 4000) || '';
  if (text !== null && (start.includes('\0') || (start.match(/\ufffd/g) || []).length > 40)) throw new Error(`Sapphire can't read ${name}. Pictures, PDF, Word, Excel, PowerPoint, text and code work.`);
  if (text === null || text.length > MAX_FILE) throw new Error(`${name} is too big.`);
  return { text };
}
