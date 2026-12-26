/* Inicio con aspecto de app: herramientas que se pueden tocar, menú ⋮ y barra inferior (ambos salen de Visor.nav). */
(() => {
  const V = window.Visor, $ = s => document.querySelector(s), file = $('#file');
  const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text || '' });
  const button = (text, run, cls) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', run); return b; };

  /* tocar una herramienta en el Inicio: elegir archivos y abrirla con ellos */
  let wanted = '';
  $('#caps').addEventListener('click', e => { const b = e.target.closest('[data-tool]'); if (b) { wanted = b.dataset.tool; file.click(); } });
  $('#drop').addEventListener('click', () => { wanted = ''; });
  file.addEventListener('cancel', () => { wanted = ''; });
  V.on('change', () => {
    const id = wanted; wanted = '';
    if (id) setTimeout(() => { const a = V.actions.get(id), sel = V.workspace.selected(); if (a?.accepts(sel)) V.shell.pick(a, sel); }, 0);
  });

  /* proyectos recientes: retomar un trabajo con un toque */
  const recent = el('section', 'recent');
  $('#caps').before(recent);
  async function drawRecent() {
    const all = await V.projects.list().catch(() => []);
    const last = all.filter(r => !r.auto).sort((a, b) => b.updated - a.updated).slice(0, 3);
    recent.hidden = !last.length;
    recent.replaceChildren(el('h2', '', 'Continuar'), ...last.map(r => {
      const b = button('', () => V.projects.open(r));
      b.append(el('b', '', r.name), el('span', '', r.items.length + (r.items.length === 1 ? ' archivo' : ' archivos')));
      return b;
    }));
  }
  V.on('change', () => { if (!V.workspace.entries.length) drawRecent(); });
  addEventListener('load', drawRecent);

  V.nav.add({ id: 'home', order: 0, label: 'Inicio', header: false, bar: true, current: true, icon: 'M3 11l9-8 9 8v10h-6v-6H9v6H3z', run: () => scrollTo({ top: 0 }) });

  const bar = el('nav', 'appnav'), menu = el('div', 'appmenu');
  bar.setAttribute('aria-label', 'Principal');
  menu.popover = 'auto';
  V.nav.onChange(() => bar.replaceChildren(...V.nav.list('bar').map(it => {
    const b = button('', () => it.run());
    b.dataset.id = it.id;
    b.append(V.svgIcon(it.icon), el('span', '', it.label));
    if (it.current) b.setAttribute('aria-current', 'page');
    return b;
  })));
  /* el menú se arma al abrirlo, con lo que está disponible en ese momento */
  const more = button('⋮', () => {
    menu.replaceChildren(...V.nav.list('menu').map(it => button(it.label, () => { menu.hidePopover(); it.run(); })));
    menu.togglePopover();
  }, 'btn hd-btn appmore');
  more.setAttribute('aria-label', 'Más opciones');
  $('.wrap > header').append(more);
  document.body.append(bar, menu);
})();
