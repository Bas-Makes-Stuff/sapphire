/* The user's look, for every window of Sapphire. */

const light = matchMedia('(prefers-color-scheme: light)');
export const themeOf = (p) => { const t = p.theme || 'dark'; return t === 'system' ? (light.matches ? 'light' : 'dark') : t; };
export const onSystemTheme = (fn) => light.addEventListener('change', fn);

/** Everything but dark or light, which may fade over. */
export function dress(p) {
  const root = document.documentElement;
  if (p.color) root.style.setProperty('--pick', p.color);
  Object.assign(root.dataset, { accent: p.accent || 'amethyst', size: p.size || 'normal', width: p.width || 'normal', glow: p.glow === false ? 'off' : 'on', sapph: p.sapph === false ? 'off' : 'on' });
}
