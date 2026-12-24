/* Qué medidas favorecen claramente a un archivo (solo entre archivos del mismo tipo). No suma un ganador. */
export function winners(reports, key) {
  const cells = reports.map(r => r.rows.find(x => x.key === key));
  const out = new Set();
  if (reports.length < 2 || cells.some(c => !c?.better) || new Set(reports.map(r => r.kind)).size > 1) return out;
  const values = cells.map(c => c.v * c.better), top = Math.max(...values), bottom = Math.min(...values);
  const span = top - bottom, scale = Math.max(...cells.map(c => Math.abs(c.v)));
  if (span <= scale * (key === 'cut' ? .2 : .03) || ((key === 'lo' || key === 'hi') && span < .5)) return out;
  values.forEach((v, i) => { if (v === top) out.add(i); });
  return out;
}
