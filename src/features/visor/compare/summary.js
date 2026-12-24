/* Diferencias en lenguaje claro. No declara ganador: solo dice en qué se distinguen. */
import * as fmt from '../../../shared/format.js';

const times = x => x.toLocaleString('es-CO', { maximumFractionDigits: 1 });
const ext = it => (it.file.name.split('.').pop() || '').toLowerCase();

/* «más grande que» como veces (≥ 2) o porcentaje */
const more = (big, small) => big / small >= 2 ? `${times(big / small)} veces más` : `un ${Math.round((big / small - 1) * 100)} % más de`;

export function differences(a, b, nameA = 'A', nameB = 'B') {
  const out = [];
  const pair = (x, y) => x > y ? [nameA, x, y, nameB] : [nameB, y, x, nameA];
  const pa = a.w * a.h, pb = b.w * b.h;
  if (!pa || !pb) { /* audio o sin vista previa: no hay resolución que comparar */ }
  else if (Math.abs(pa - pb) > .01 * Math.max(pa, pb)) { const [w, x, y, l] = pair(pa, pb); out.push(`${w} tiene ${more(x, y)} píxeles que ${l}.`); }
  else out.push('Tienen la misma resolución.');
  const sa = a.file.size, sb = b.file.size;
  if (Math.abs(sa - sb) > .01 * Math.max(sa, sb)) { const [w, x, y] = pair(sa, sb); out.push(`${w} pesa ${fmt.size(x - y)} más.`); }
  else out.push('Pesan casi lo mismo.');
  if (a.video && b.video) {
    const ra = a.duration ? sa * 8 / a.duration : 0, rb = b.duration ? sb * 8 / b.duration : 0;
    if (ra && rb && Math.abs(ra - rb) > .05 * Math.max(ra, rb)) {
      const [w, x, y, l] = pair(ra, rb);
      out.push(`${w} usa ${more(x, y)} datos por segundo que ${l}.` + (ext(a) === ext(b) ? '' : ' Como son formatos distintos, eso no indica por sí solo más calidad.'));
    }
    if (a.fps && b.fps && Math.abs(a.fps - b.fps) > 1.5) { const [w, x, y] = pair(a.fps, b.fps); out.push(`${w} va a más cuadros por segundo (${times(x)} frente a ${times(y)}).`); }
    if (Math.abs(a.duration - b.duration) > .5) { const [w, x, y] = pair(a.duration, b.duration); out.push(`${w} dura ${fmt.duration(x - y)} más.`); }
  }
  return out;
}
