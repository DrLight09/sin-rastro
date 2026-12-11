/* Acción: quitar metadatos de muchos archivos y bajarlos en un ZIP (motor: engines/lote.js) */
Visor.actions.register({
  id: 'batch', order: 40,
  label: 'Limpiar en lote', desc: 'Quita los metadatos de todos los marcados y los baja en un ZIP.',
  accepts: es => es.length > 0 && es.every(e => e.kind !== 'other' && e.kind !== 'markdown'),
  isActive: () => document.body.classList.contains('mode-batch'),
  run(files) {
    document.querySelector('#m-batch').click();
    window.__batch.set(files);
  },
});
