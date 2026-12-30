// Fetches the libraries in public/vendor from the npm registry and checks each package against the registry's
// own checksum. Run it again after changing a version: node tools/get-libraries.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const OUT = path.join(import.meta.dirname, '..', 'public', 'vendor');
const LIBS = [
  ['mermaid', '13.0.0', { 'dist/mermaid.min.js': 'mermaid.js' }],
  ['react', '18.3.1', { 'umd/react.production.min.js': 'react.js' }],
  ['react-dom', '18.3.1', { 'umd/react-dom.production.min.js': 'react-dom.js' }],
  ['@babel/standalone', '8.1.9', { 'babel.min.js': 'babel.js' }],
  ['pdfjs-dist', '6.5.438', { 'build/pdf.min.mjs': 'pdf.mjs', 'build/pdf.worker.min.mjs': 'pdf.worker.mjs' }],
  ['@fontsource-variable/bricolage-grotesque', '6.0.2', { 'files/bricolage-grotesque-latin-wght-normal.woff2': 'bricolage-grotesque-latin-wght-normal.woff2', 'files/bricolage-grotesque-latin-ext-wght-normal.woff2': 'bricolage-grotesque-latin-ext-wght-normal.woff2' }],
  ['@fontsource-variable/figtree', '6.0.0', { 'files/figtree-latin-wght-normal.woff2': 'figtree-latin-wght-normal.woff2', 'files/figtree-latin-wght-italic.woff2': 'figtree-latin-wght-italic.woff2', 'files/figtree-latin-ext-wght-normal.woff2': 'figtree-latin-ext-wght-normal.woff2' }],
];

function* entries(tar) {
  for (let at = 0; at + 512 <= tar.length;) {
    const text = (from, to) => tar.toString('utf8', at + from, at + to).replace(/\0.*$/s, '');
    const name = text(0, 100);
    if (!name) return;
    const size = parseInt(text(124, 136).trim(), 8) || 0;
    const prefix = text(345, 500);
    yield { name: (prefix ? `${prefix}/${name}` : name).replace(/^[^/]+\//, ''), body: tar.subarray(at + 512, at + 512 + size) };
    at += 512 + Math.ceil(size / 512) * 512;
  }
}

fs.mkdirSync(OUT, { recursive: true });
const licenses = [];
for (const [name, version, files] of LIBS) {
  const info = await (await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}/${version}`)).json();
  const tgz = Buffer.from(await (await fetch(info.dist.tarball)).arrayBuffer());
  const sum = `sha512-${crypto.createHash('sha512').update(tgz).digest('base64')}`;
  if (sum !== info.dist.integrity) throw new Error(`${name}: the checksum is wrong, nothing was saved.`);
  const found = new Set();
  let license = '';
  for (const { name: file, body } of entries(zlib.gunzipSync(tgz))) {
    if (/^LICENSE(\.\w+)?$/i.test(file)) license = body.toString('utf8').trim();
    if (!files[file]) continue;
    // The maps these comments point to are not included.
    fs.writeFileSync(path.join(OUT, files[file]), file.endsWith('.woff2') ? body : body.toString('utf8').replace(/\n?\/\/# sourceMappingURL=\S+\s*$/, '\n'));
    found.add(file);
  }
  for (const f of Object.keys(files)) if (!found.has(f)) throw new Error(`${name}: ${f} is not in the package.`);
  if (!license) throw new Error(`${name}: no license text in the package.`);
  licenses.push(`${name} ${version}\nhttps://www.npmjs.com/package/${name}\n\n${license}`);
  console.log(name, version, `${(tgz.length / 1e6).toFixed(1)} MB package, checksum right`);
}
fs.writeFileSync(path.join(OUT, 'LICENSES.txt'), `Sapphire includes these libraries, unchanged:\n\n${licenses.join(`\n\n${'-'.repeat(80)}\n\n`)}\n`);
