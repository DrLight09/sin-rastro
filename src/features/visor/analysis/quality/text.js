/* Formatos propios de las medidas. */
export const num = (n, d = 0) => n.toLocaleString('es-CO', { maximumFractionDigits: d });
export const kbps = b => (b >= 1e6 ? num(b / 1e6, 2) + ' Mbps' : num(b / 1e3) + ' kbps');
export const hz = f => (f >= 1000 ? num(f / 1000, 1) + ' kHz' : num(f) + ' Hz');
export const db = x => (x > 0 ? 20 * Math.log10(x) : -Infinity);
export const dbt = v => (isFinite(v) ? num(v, 1) + ' dBFS' : 'silencio total');
export const tick = () => new Promise(r => setTimeout(r));


/* fila: [sección, clave, etiqueta, texto, valor numérico, mejor: 1 = más, -1 = menos, 0 = no se compara] */
export const row = (R, sec, key, label, text, v, better) => R.push({ sec, key, label, text, v, better: better || 0 });
