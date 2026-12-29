// Runs one React component. The code comes from Sapphire's window, an error goes back.
const tell = (m) => parent.postMessage({ sapphireViewer: true, ...m }, '*');
const fail = (x) => tell({ error: String(x?.message || x).slice(0, 600) });

// Storage is closed in a sandbox. A stand-in keeps components that use it running.
for (const name of ['localStorage', 'sessionStorage']) {
  try { window[name].length; } catch {
    const m = new Map();
    Object.defineProperty(window, name, { value: { getItem: (k) => m.get(String(k)) ?? null, setItem: (k, v) => { m.set(String(k), String(v)); }, removeItem: (k) => { m.delete(String(k)); }, clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } } });
  }
}

const PACKAGES = { react: React, 'react-dom': ReactDOM, 'react-dom/client': ReactDOM };
const require = (name) => { if (Object.hasOwn(PACKAGES, name)) return PACKAGES[name]; throw new Error(`"${name}" isn't available here. Only React can be used.`); };

class Guard extends React.Component {
  constructor(p) { super(p); this.state = { broken: false }; }
  static getDerivedStateFromError() { return { broken: true }; }
  componentDidCatch(x) { fail(x); }
  render() { return this.state.broken ? null : this.props.children; }
}

addEventListener('message', (e) => {
  if (e.source !== parent || typeof e.data?.source !== 'string') return;
  try {
    const typed = /\.tsx$/i.test(e.data.name);
    const { code } = Babel.transform(e.data.source, { filename: typed ? 'component.tsx' : 'component.jsx', sourceType: 'module', plugins: ['transform-modules-commonjs'], presets: [['react', { runtime: 'classic' }], ...(typed ? ['typescript'] : [])] });
    const module = { exports: {} };
    new Function('require', 'module', 'exports', code)(require, module, module.exports);
    const out = module.exports;
    const Main = out.default || (typeof out === 'function' && out) || Object.values(out).find((x) => typeof x === 'function');
    if (!Main) throw new Error('Nothing to show: the file needs "export default" before its component.');
    ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Guard, null, React.createElement(Main)));
    tell({ shown: true });
  } catch (x) { fail(x); }
});
addEventListener('error', (e) => fail(e.error || e.message));
addEventListener('unhandledrejection', (e) => fail(e.reason));
addEventListener('load', () => tell({ ready: true }));
