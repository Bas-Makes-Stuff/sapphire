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
        ? { darkMode: true, background: '#1a1230', primaryColor: '#2c2050', primaryTextColor: '#f1ecfb', primaryBorderColor: accent, lineColor: '#b8add0', secondaryColor: '#3a2a66', tertiaryColor: '#231a3d', textColor: '#f1ecfb', noteBkgColor: '#3a2a66', noteTextColor: '#f1ecfb', noteBorderColor: accent }
        : { background: '#ffffff', primaryColor: '#f1eafd', primaryTextColor: '#1f1533', primaryBorderColor: accent, lineColor: '#574a72', secondaryColor: '#e6dbfb', tertiaryColor: '#fbf9ff', textColor: '#1f1533', noteBkgColor: '#fff6dc', noteTextColor: '#1f1533' },
    });
    const { svg } = await mermaid.render(`d${++count}`, source);
    box.innerHTML = svg;
    box.querySelector('svg').addEventListener('click', () => document.body.classList.toggle('full'));
    tell({ height: Math.ceil(box.getBoundingClientRect().height) });
  } catch (x) { tell({ error: String(x?.message || x).slice(0, 600) }); }
});
addEventListener('load', () => tell({ ready: true }));
