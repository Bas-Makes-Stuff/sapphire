/* The user's look, for every window of Sapphire. */

const light = matchMedia('(prefers-color-scheme: light)');
export const themeOf = (p) => { const t = p.theme || 'dark'; return t === 'system' ? (light.matches ? 'light' : 'dark') : t; };
export const onSystemTheme = (fn) => light.addEventListener('change', fn);

// The accents to choose from: name, color, and the second color when Gradient is on. The first one is the default.
export const ACCENTS = {
  sapphire: ['Sapphire', '#2b6be0', '#7048e8'], purple: ['Purple', '#7c3aed', '#c026a8'], violet: ['Magenta', '#a21caf', '#7c3aed'],
  rose: ['Pink', '#d0207a', '#d9480f'], aurora: ['Teal', '#0c7f86', '#2b6be0'], ember: ['Orange', '#c94a0a', '#c2255c'],
};
/** The chosen accent. Anything unknown, such as the purple that used to be the default, is sapphire. */
export function accentOf(p) {
  if (p.accent === 'custom' && p.color) return { id: 'custom', first: p.color, second: p.color2 || null };
  const id = Object.hasOwn(ACCENTS, p.accent || '') ? p.accent : 'sapphire';
  return { id, first: ACCENTS[id][1], second: p.color2 || ACCENTS[id][2] };
}

/** Everything but dark or light, which may fade over. Only the accent takes on a color, the surfaces stay neutral. */
export function dress(p) {
  const root = document.documentElement;
  const { first, second } = accentOf(p);
  root.style.setProperty('--pick', first);
  if (second) root.style.setProperty('--pick2', second); else root.style.removeProperty('--pick2');
  Object.assign(root.dataset, { gradient: p.gradient ? 'on' : 'off', size: p.size || 'normal', width: p.width || 'normal', sapph: p.sapph === false ? 'off' : 'on' });
}
