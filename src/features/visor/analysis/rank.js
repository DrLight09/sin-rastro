/* Cuál conservar dentro de un grupo de duplicados, y por qué. */
export const dataRate = it => it.video ? (it.duration ? it.file.size / it.duration : 0) : it.file.size / Math.max(1, it.w * it.h);

const byRate = (a, b) => { const x = dataRate(a), y = dataRate(b); return Math.abs(x - y) <= .02 * Math.max(x, y) ? 0 : y - x; };
const byAge = (a, b) => { const d = a.file.lastModified - b.file.lastModified; return Math.abs(d) <= 60000 ? 0 : d; };

export const quality = (a, b) =>
  b.w * b.h - a.w * a.h || byRate(a, b) || b.file.size - a.file.size || byAge(a, b) || a.file.name.localeCompare(b.file.name);
export const best = group => group.slice().sort(quality)[0];

export function why(group, pick) {
  const others = group.filter(x => x !== pick);
  if (others.some(x => x.w * x.h !== pick.w * pick.h)) return 'mayor resolución';
  if (others.some(x => byRate(pick, x) !== 0)) return 'más datos por segundo';
  if (others.some(x => x.file.size !== pick.file.size)) return 'más pesado';
  if (others.some(x => byAge(pick, x) < 0)) return 'más antiguo';
  return 'son prácticamente idénticos';
}
