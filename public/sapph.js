/* Sapph, the gem with a face. Only drawings: a mood never asks an AI anything. */

const GEM = [
  ['#0bb5ff', '257,23 97,137 161,185 257,116'], ['#8ecfff', '257,23 415,137 355,185 257,116'], ['#0078ff', '97,137 161,185 161,326 97,373'], ['#0bafff', '415,137 355,185 355,326 415,373'],
  ['#004bb0', '97,373 161,326 257,397 257,489'], ['#0062ff', '415,373 355,326 257,397 257,489'], ['#80d3ff', '257,116 161,185 161,326 257,397'], ['#5fc8ff', '257,116 355,185 355,326 257,397'],
].map(([color, points]) => `<polygon points="${points}" fill="${color}" stroke="${color}"/>`).join('');

const eye = (x, y = 246, k = 1) => `<ellipse cx="${x}" cy="${y}" rx="${14 * k}" ry="${18 * k}" fill="#0b2559"/><circle cx="${x + 5 * k}" cy="${y - 7 * k}" r="${5 * k}" fill="#fff"/>`;
const line = (d, width = 9) => `<path d="${d}" fill="none" stroke="#0b2559" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const FACES = {
  calm: `<g class="eyes">${eye(214)}${eye(300)}</g>${line('M238 284q19 17 38 0')}`,
  happy: `${line('M197 252q17-25 34 0', 10)}${line('M283 252q17-25 34 0', 10)}<path d="M231 276h52q-2 36-26 36t-26-36Z" fill="#0b2559"/><path d="M243 303q14-12 28 0-6 9-14 9t-14-9Z" fill="#ff7f9f"/>`,
  sleepy: `${line('M196 248q18 15 36 0')}${line('M282 248q18 15 36 0')}<ellipse cx="257" cy="290" rx="8" ry="10" fill="#0b2559"/><g fill="none" stroke="#5fc8ff" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"><path d="M388 86h34l-34 40h34"/><path d="M446 26h24l-24 28h24"/></g>`,
  puzzled: `${eye(214, 250)}${eye(300, 250, 0.82)}${line('M281 210q18-15 37-3')}${line('M196 220q16-6 32 0')}${line('M234 291q11-11 23 0t23 0')}`,
};
const CHEEKS = '<ellipse cx="190" cy="279" rx="16" ry="10" fill="#ff8fc0" opacity=".6"/><ellipse cx="324" cy="279" rx="16" ry="10" fill="#ff8fc0" opacity=".6"/>';

/** Sapph as a picture, or nothing when the user hid it. Moods: calm, happy, sleepy and puzzled. */
export function sapph(mood = 'calm') {
  if (document.documentElement.dataset.sapph === 'off') return null;
  const t = document.createElement('template');
  t.innerHTML = `<svg class="sapph ${mood}" viewBox="0 0 512 512" aria-hidden="true"><g stroke-width="2" stroke-linejoin="round">${GEM}</g><g class="face">${CHEEKS}${FACES[mood]}</g></svg>`;
  return t.content.firstChild;
}
/** Sapph, or the plain gem when it is hidden. */
export function sapphOrGem(mood) {
  const it = sapph(mood);
  if (it) return it;
  const img = document.createElement('img');
  Object.assign(img, { src: '/icon-512.png', alt: '', className: 'sapph' });
  return img;
}
/** How a message feels: a limit makes Sapph sleepy, anything else that fails puzzles it. */
export const moodOf = (text) => (/limit|busy|too many|resting/i.test(text) ? 'sleepy' : 'puzzled');
