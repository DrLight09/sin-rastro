/* Deslizar de lado con el dedo: la imagen acompaña y, al soltar, pasa a la siguiente o vuelve. */
export function onSwipe(el, { enabled, go }) {
  let start = null;
  const target = () => el.firstElementChild;
  const reset = () => { const m = target(); start = null; if (m) m.style.translate = ''; };
  el.addEventListener('pointerdown', e => {
    const bottom = el.getBoundingClientRect().bottom;
    // la franja inferior es de los controles del video (barra de tiempo)
    start = e.pointerType === 'touch' && e.isPrimary && enabled() && !(e.target.tagName === 'VIDEO' && e.clientY > bottom - 90)
      ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
  });
  el.addEventListener('pointermove', e => {
    if (!start || !e.isPrimary) return;
    const dx = e.clientX - start.x;
    if (Math.abs(dx) > Math.abs(e.clientY - start.y) && target()) target().style.translate = dx + 'px 0';
  });
  el.addEventListener('pointerup', e => {
    if (!start || !e.isPrimary) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y, fast = e.timeStamp - start.t < 250;
    reset();
    if (Math.abs(dx) > Math.abs(dy) * 1.5 && Math.abs(dx) > (fast ? 40 : el.clientWidth / 4)) go(dx < 0 ? 1 : -1);
  });
  el.addEventListener('pointercancel', reset);
  el.addEventListener('touchstart', e => { if (e.touches.length > 1) reset(); }, { passive: true });   // pellizco
}
