/* Acción: unir, dividir, firmar… (motor: engines/herramientas-pdf.js) */
Visor.actions.register({
  id: 'tools', order: 20,
  label: 'Herramientas PDF', desc: 'Unir, ordenar, rotar, dividir, sellar, numerar y firmar.',
  accepts: es => Visor.all(es, 'pdf', 'image', 'svg'),
  isActive: () => document.body.classList.contains('mode-tools'),
  resume() { document.querySelector('#m-tools').click(); return true; },
  async run(files) {
    document.querySelector('#m-tools').click();
    await window.__tools.set(files);
  },
});
