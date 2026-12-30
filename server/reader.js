/* Runs in a thread of its own: turns a web page or PDF into text. A strange one can be stopped without holding up the app. */
import { parentPort } from 'node:worker_threads';
import { readHtml } from './html.js';

const MOST_PAGES = 60;
// The PDF library reports to the console, and output from a thread that nobody reads keeps the whole app from closing.
for (const k of ['log', 'info', 'warn', 'error']) console[k] = () => {};

async function readPdf(data) {
  const lib = new URL('../public/vendor/pdf.mjs', import.meta.url).href;
  const pdf = await import(lib);
  pdf.GlobalWorkerOptions.workerSrc = new URL('../public/vendor/pdf.worker.mjs', import.meta.url).href;
  const doc = await pdf.getDocument({ data, isEvalSupported: false, useWasm: false, disableFontFace: true, verbosity: 0 }).promise;
  const { info } = await doc.getMetadata().catch(() => ({}));
  const pages = [];
  for (let n = 1; n <= Math.min(doc.numPages, MOST_PAGES); n++) {
    let text = '';
    let last = null;
    for (const x of (await (await doc.getPage(n)).getTextContent()).items) {
      if (x.str === undefined) continue;
      const y = x.transform[5];
      // A larger step down the page is a new paragraph.
      if (last !== null && last - y > (x.height || 10) * 1.8) text += '\n\n';
      text += x.str + (x.hasEOL ? '\n' : '');
      if (x.str.trim()) last = y;
    }
    pages.push(text.trim());
  }
  const made = /^D:(\d{4})(\d\d)?(\d\d)?/.exec(info?.ModDate || info?.CreationDate || '');
  return { title: String(info?.Title || '').slice(0, 200), date: made ? `${made[1]}-${made[2] || '01'}-${made[3] || '01'}` : undefined, text: pages.join('\n\n') };
}

parentPort.on('message', async ({ id, kind, body }) => {
  try {
    const page = kind === 'pdf' ? await readPdf(body) : kind === 'text' ? { text: body } : readHtml(body);
    parentPort.postMessage({ id, page: { ...page, text: page.text.slice(0, 400000) } });
  } catch (e) { parentPort.postMessage({ id, error: String(e?.message || e) }); }
});
