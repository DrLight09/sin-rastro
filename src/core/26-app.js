/* La barra inferior acompaña a las secciones (Visor, Proyectos, Ajustes), como en una app:
   mientras una está abierta, la barra pasa adentro y tocar otra sección cierra esta y abre aquella. */
(() => {
  const bar = document.querySelector('.appnav');
  if (!bar) return;
  const SECTIONS = { 'vz': 'Visor', 'cfg-screen': 'Ajustes', 'pj-dlg': 'Proyectos' };
  const nameOf = d => Object.entries(SECTIONS).find(([c]) => d?.classList.contains(c))?.[1];
  function sync() {
    const host = [...document.querySelectorAll('dialog[open]')].find(nameOf);
    const target = host || document.body;
    if (bar.parentElement !== target) {
      bar.parentElement.classList.remove('has-nav');
      target.append(bar);
      if (host) host.classList.add('has-nav');
    }
    const here = nameOf(host) || 'Inicio';
    for (const b of bar.children) {
      const on = b.textContent === here;
      if (on !== b.hasAttribute('aria-current')) on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
    }
  }
  bar.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || bar.parentElement === document.body) return;
    e.stopPropagation(); e.preventDefault();
    if (b.hasAttribute('aria-current')) return;
    const label = b.textContent;
    [...document.querySelectorAll('dialog[open]')].reverse().forEach(d => d.close());
    setTimeout(() => { sync(); if (label !== 'Inicio') [...bar.children].find(x => x.textContent === label)?.click(); }, 80);
  }, true);
  new MutationObserver(sync).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
  sync();
})();
