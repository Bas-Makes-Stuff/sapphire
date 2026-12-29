document.documentElement.classList.add('js');

// Put the visitor's own system first.
if (/Mac/i.test(navigator.userAgentData?.platform || navigator.platform || '')) {
  const win = document.getElementById('win');
  const mac = document.getElementById('mac');
  win.classList.remove('main');
  mac.classList.add('main');
  win.before(mac);
}

const seen = new IntersectionObserver((list) => {
  for (const x of list) if (x.isIntersecting) { x.target.classList.add('in'); seen.unobserve(x.target); }
}, { rootMargin: '0px 0px -8% 0px' });
document.querySelectorAll('.reveal').forEach((x) => seen.observe(x));
