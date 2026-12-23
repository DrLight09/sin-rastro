/* Todos los diálogos: clic fuera o Escape cierran; si hay texto escrito, preguntan antes */
(function () {
'use strict';
const dirty = new WeakSet();
document.addEventListener('input', e => {
  const d = e.target.closest && e.target.closest('dialog');
  if (d && e.target.matches('textarea, input:not([type]), input[type=text], input[type=password]')) dirty.add(d);
}, true);
document.addEventListener('close', e => dirty.delete(e.target), true);
const outside = (e, d) => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
let from = null;
document.addEventListener('pointerdown', e => { const d = e.target; from = d instanceof HTMLDialogElement && d.open && outside(e, d) ? d : null; }, true);
document.addEventListener('click', e => {
  const d = from; from = null;
  // Debe empezar y terminar fuera: arrastrar una selección desde dentro no cierra
  if (!d || e.target !== d || !outside(e, d)) return;
  const ev = new Event('cancel', { cancelable: true });
  if (d.dispatchEvent(ev)) d.close();
}, true);
document.addEventListener('cancel', e => {
  const d = e.target; if (!(d instanceof HTMLDialogElement) || !dirty.has(d)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  window.Visor.ui.confirm('Hay datos escritos sin guardar. ¿Cerrar y descartarlos?', { ok: 'Descartar y cerrar', cancel: 'Seguir editando', danger: true }).then(ok => { if (ok) { dirty.delete(d); d.close(); } });
}, true);
})();
