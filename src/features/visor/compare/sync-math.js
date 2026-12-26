/* Cuentas del reproductor sincronizado. Un instante «t» de la línea de tiempo es t + desfase en cada video. */
export const timelineEnd = (items, offsets) => Math.max(0, ...items.map((it, k) => it.timed ? it.duration - offsets[k] : 0));
export const localTime = (it, offset, t) => Math.max(0, Math.min(t + offset, it.duration - .05));
export const covers = (it, offset, t) => it.timed && t + offset >= 0 && t + offset < it.duration - .05;

/* Cómo corregir la diferencia (actual − esperado) sin cortes: ajustando la velocidad, y saltando solo si es grande. */
export function correction(drift) {
  if (Math.abs(drift) > .3) return { seek: true, rate: 1 };
  if (Math.abs(drift) > .04) return { seek: false, rate: drift > 0 ? .94 : 1.06 };
  return { seek: false, rate: 1 };
}

/* Tramo que comparten todos; si casi no hay, la línea de tiempo completa. */
export function range(items, offsets) {
  const timed = items.map((it, k) => [it, offsets[k]]).filter(([it]) => it.timed);
  const lo = Math.max(0, ...timed.map(([, o]) => -o)), hi = Math.min(...timed.map(([it, o]) => it.duration - o));
  return timed.length && hi - lo >= .5 ? [lo, hi] : [0, timelineEnd(items, offsets)];
}

/* De los cuadros guardados (en orden), el que se está viendo en el instante «t». */
export function atTime(frames, t) {
  for (let i = frames.length - 1; i >= 0; i--) if (frames[i].t <= t + .004) return frames[i];
  return frames[0];
}

/* Cuadros reales: el que se ve en el instante «t» es el último que ya empezó. */
export function frameIndex(times, t) {
  let lo = 0, hi = times.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (times[mid] <= t + 1e-4) lo = mid; else hi = mid - 1; }
  return lo;
}
/* se busca siempre al centro del cuadro: en el borde, el navegador puede mostrar el anterior */
export function frameCenter(times, i, duration) {
  const next = i + 1 < times.length ? times[i + 1] : Math.max(duration, times[i] + (times[i] - times[i - 1] || .033));
  return (times[i] + next) / 2;
}
