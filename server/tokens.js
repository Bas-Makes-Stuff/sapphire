/** About how many tokens a text is. Every AI counts a little differently, so this is an estimate: four letters of
    a western language per token, two for other alphabets, one for each Chinese, Japanese or Korean character. */
export function tokens(text) {
  const t = String(text || '');
  const wide = (t.match(/[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff]/g) || []).length;
  const other = (t.match(/[^\x00-\u024f\u2000-\u206f\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff]/g) || []).length;
  return Math.ceil((t.length - wide - other) / 4 + other / 2 + wide);
}
export const tokensOf = (msgs) => msgs.reduce((n, m) => n + tokens(m.content) + 4, 0);
