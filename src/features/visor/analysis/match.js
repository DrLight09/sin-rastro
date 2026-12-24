/* ¿Dos archivos muestran lo mismo? Solo compara firmas ya calculadas: no toca el DOM. */
import { ncc, colorDistance } from './signature.js';

/* exigencia: parecido mínimo en video y en foto, y diferencia de color tolerada (0–255) */
export const LEVELS = {
  strict: { video: .95, image: .98, color: 10 },
  normal: { video: .9, image: .95, color: 18 },
  loose: { video: .84, image: .9, color: 30 },
};

/* Cada candidato es un conjunto de pares de fotogramas que se corresponderían si el contenido fuera el mismo:
   mismos instantes absolutos (el corto dentro del largo), inicio desplazado ±3 s o final desplazado. */
export function align(a, b) {
  const out = [], byTime = new Map(b.s.map(x => [x.t, x.f]));
  const put = (kind, list, shared, shift) => out.push({ kind, shift, shared: Math.max(0, shared), pairs: list.filter(([x, y]) => x && y) });
  put('mismos instantes', a.s.map(x => [x.f, byTime.get(x.t)]), Math.min(a.duration, b.duration), 0);
  if (a.video) {
    for (let sh = -3; sh <= 3; sh++) if (sh) put('inicio desplazado', a.s.filter(x => x.t < 8).map(x => [x.f, byTime.get(x.t + sh)]), Math.min(a.duration, b.duration - sh) - Math.max(0, -sh), sh);
    for (let sh = -2; sh <= 2; sh++) put('final', a.e.map(x => [x.f, b.e[x.k + sh]?.f]), Math.min(a.duration, b.duration), sh);
  }
  return out;
}

function judge({ pairs, kind, shared, shift }, a, level) {
  const need = a.video ? (a.duration <= 20 ? 3 : 4) : 1, threshold = a.video ? level.video : level.image;
  if (pairs.length < need) return null;
  const maxFail = Math.floor(pairs.length * .15);
  if (pairs.reduce((t, [x, y]) => t + colorDistance(x, y), 0) / pairs.length > level.color) return null;
  let fail = 0, sum = 0;
  for (const [x, y] of pairs) { const q = ncc(x, y); sum += q; if (q < threshold && ++fail > maxFail) return null; }
  if (pairs.length > 2) {   // si todos los fotogramas son casi iguales entre sí, no hay evidencia
    let diff = 0;
    for (let i = 1; i < pairs.length; i++) if (ncc(pairs[i][0], pairs[i - 1][0]) < .97) diff++;
    if (diff < 2) return null;
  }
  return { sim: sum / pairs.length, n: pairs.length, kind, shared, shift };
}

export function matchPair(a, b, level = LEVELS.normal) {
  if (a.video !== b.video || Math.abs(a.w / a.h - b.w / b.h) > .08) return null;
  let best = null;
  for (const c of align(a, b)) {
    const r = judge(c, a, level);
    if (r && (!best || r.n > best.n || (r.n === best.n && r.sim > best.sim))) best = r;
  }
  return best;
}
