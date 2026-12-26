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
      const on = b.dataset.id === here.toLowerCase().replace('inicio', 'home').replace('ajustes', 'settings').replace('proyectos', 'projects');
      if (on !== b.hasAttribute('aria-current')) on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
    }
  }
  /* Cambiar de sección cierra la actual y abre la otra en el mismo instante, sin pasar por Inicio:
     la barra no llega a moverse. Solo se cierra aquí; el botón hace lo suyo a continuación. */
  bar.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || bar.parentElement === document.body) return;
    if (b.hasAttribute('aria-current')) { e.stopPropagation(); e.preventDefault(); return; }
    if (b.dataset.id === 'folder' && bar.parentElement.classList.contains('vz')) return;
    window.Visor.router.closeFrom(5);
    for (const d of [...document.querySelectorAll('dialog[open]')].reverse()) d.close();
  }, true);
  new MutationObserver(sync).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
  sync();
})();
