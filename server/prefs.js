/* Every setting that is saved, with a check for what may be in it. Anything else is ignored. */
const yes = (v) => typeof v === 'boolean';
const text = (most) => (v) => typeof v === 'string' && v.length <= most;
const one = (...list) => (v) => list.includes(v);
const some = (most, test) => (v) => Array.isArray(v) && v.length <= most && v.every(test);

const PREFS = {
  // look
  theme: one('dark', 'light', 'system'), accent: one('sapphire', 'purple', 'violet', 'rose', 'aurora', 'ember', 'custom', 'amethyst'), gradient: yes,
  color: (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v), color2: (v) => typeof v === 'string' && /^(#[0-9a-f]{6})?$/.test(v), size: one('small', 'normal', 'large'), width: one('normal', 'wide'), collapsed: yes,
  // Sapph, its tips that were shown, and the line on the home page that can be put away
  sapph: yes, tips: some(40, text(30)), tip: yes,
  // who answers
  model: text(200), effort: text(20), recent: some(6, text(200)), panel: some(3, text(200)), judge: text(200), plans: yes, paid: yes, fallback: yes, usage: one('save', 'full'), open: one('all', 'off'),
  orPrivate: yes, orSort: one('', 'price', 'throughput'), voice: text(40), limit: (v) => v === null || (typeof v === 'number' && v >= 0 && v <= 100000),
  // how they answer
  style: one('direct', 'balanced', 'detailed'), tone: one('', 'friendly', 'professional', 'blunt', 'playful', 'teacher'), layout: one('auto', 'less', 'more'), emoji: yes,
  lang: (v) => typeof v === 'string' && /^[\p{L} ()-]{0,40}$/u.test(v), research: yes, useName: yes, job: text(200), about: text(2000), instructions: text(4000), rules: text(8000), memory: yes,
  // the app
  startMode: one('chat', 'research', 'build'), tabs: some(12, Number.isSafeInteger), enterSends: yes, updates: yes, quick: yes,
};

/** The saved settings with the good ones of `patch` put in. */
export function mergePrefs(old, patch) {
  const prefs = JSON.parse(old || '{}');
  for (const [k, v] of Object.entries(patch || {})) if (Object.hasOwn(PREFS, k) && PREFS[k](v)) prefs[k] = v;
  return prefs;
}
