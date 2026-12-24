/* Tiempo restante de UNA fase (fotos o videos por separado: tardan muy distinto). Calla hasta tener muestra suficiente. */
export function timeLeft(ms, done, total) {
  if (ms < 8000 || done <= 0 || (done < 2 && done / total < .2)) return '';
  const s = ms / 1000 * (total - done) / done;
  if (s < 60) return 'queda menos de 1 min';
  const m = Math.round(s / 60);
  return m < 60 ? `quedan unos ${m} min` : `quedan unas ${Math.floor(m / 60)} h ${m % 60} min`;
}
