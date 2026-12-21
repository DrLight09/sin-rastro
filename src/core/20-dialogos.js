/* Todos los diálogos: clic fuera o Escape cierran; si hay texto escrito, preguntan antes */
(function () {
'use strict';
const dirty = new WeakSet();
const mayClose = d => !dirty.has(d) || confirm('Hay datos escritos sin guardar. ¿Cerrar y descartarlos?');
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
document.addEventListener('cancel', e => { if (e.target instanceof HTMLDialogElement && !mayClose(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
})();
