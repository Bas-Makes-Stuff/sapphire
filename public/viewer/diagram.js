// Draws one Mermaid diagram. The text comes from Sapphire's window, the height or an error goes back.
const tell = (m) => parent.postMessage({ sapphireViewer: true, ...m }, '*');
let count = 0;

addEventListener('message', async (e) => {
  if (e.source !== parent || typeof e.data?.source !== 'string') return;
  const { source, dark, accent, inline } = e.data;
  const box = document.getElementById('box');
  document.body.classList.toggle('inline', Boolean(inline));
  try {
    mermaid.initialize({
      startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true, theme: 'base', fontFamily: getComputedStyle(document.body).fontFamily,
      themeVariables: dark
        ? { darkMode: true, background: '#17171a', primaryColor: '#232328', primaryTextColor: '#f4f4f6', primaryBorderColor: accent, lineColor: '#a5a5ab', secondaryColor: '#2d2d33', tertiaryColor: '#1d1d21', textColor: '#f4f4f6', noteBkgColor: '#2d2d33', noteTextColor: '#f4f4f6', noteBorderColor: accent }
        : { background: '#ffffff', primaryColor: '#f3f3f6', primaryTextColor: '#1c1c1f', primaryBorderColor: accent, lineColor: '#5a5a61', secondaryColor: '#e9e9ee', tertiaryColor: '#fafafc', textColor: '#1c1c1f', noteBkgColor: '#fff6dc', noteTextColor: '#1c1c1f' },
    });
    const { svg } = await mermaid.render(`d${++count}`, source);
    box.innerHTML = svg;
    box.querySelector('svg').addEventListener('click', () => document.body.classList.toggle('full'));
    tell({ height: Math.ceil(box.getBoundingClientRect().height) });
  } catch (x) { tell({ error: String(x?.message || x).slice(0, 600) }); }
});
addEventListener('load', () => tell({ ready: true }));
