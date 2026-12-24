/* Agrupa duplicados. 1) junta las copias exactas; 2) compara por imagen un representante de cada
   una, así una versión recomprimida también cae junto a sus copias idénticas. */
import { matchPair } from './match.js';

/* Orden total: el mismo conjunto de archivos da los mismos grupos, lleguen en el orden que lleguen. */
const path = it => it.file.webkitRelativePath || it.file.name;
const byPath = (a, b) => (path(a) < path(b) ? -1 : path(a) > path(b) ? 1 : 0) || a.file.size - b.file.size || a.file.lastModified - b.file.lastModified;
const lead = (a, b) => b.w * b.h - a.w * a.h || b.file.size - a.file.size || byPath(a, b);

const seen = new WeakMap();   // comparar bytes es lo lento: cada pareja se lee una sola vez
async function sameBytes(a, b, stopped) {
  if (a.size !== b.size) return false;
  const known = seen.get(a) || seen.set(a, new WeakMap()).get(a);
  if (known.has(b)) return known.get(b);
  const same = await readBoth(a, b, stopped);
  if (!stopped()) known.set(b, same);
  return same;
}
async function readBoth(a, b, stopped) {
  if (a.size !== b.size) return false;
  for (let i = 0; i < a.size && !stopped(); i += 4e6) {
    const [x, y] = await Promise.all([a, b].map(async f => new Uint8Array(await f.slice(i, i + 4e6).arrayBuffer())));
    if (x.some((v, k) => v !== y[k])) return false;
  }
  return !stopped();
}

export const pairKey = (a, b) => [a, b].map(i => `${i.file.name}|${i.file.size}`).sort().join('~');

/* Devuelve [{ exact, g, twins }] o null si se detuvo. twins[i] es el número de copia exacta de g[i]. */
export async function findDuplicates(items, { level, dismissed = new Set(), stopped = () => false, progress = () => {}, verify = async () => false } = {}) {
  const clusters = [];
  for (const [i, item] of [...items].sort(byPath).entries()) {
    if (stopped()) return null;
    progress(true, i, items.length);
    let home = null;
    for (const c of clusters) if (await sameBytes(c[0].file, item.file, stopped)) { home = c; break; }
    home ? home.push(item) : clusters.push([item]);
  }
  /* el de más calidad encabeza cada grupo: comparar contra él evita cadenas de «parecidos» */
  clusters.sort((a, b) => lead(a[0], b[0]));
  const used = new Set(), groups = [];
  const pairs = clusters.length * (clusters.length - 1) / 2;
  let done = 0, failed = 0, painted = Date.now();
  for (const [i, c] of clusters.entries()) {
    if (stopped()) return null;
    const rest = clusters.length - i - 1;
    if (used.has(c)) { done += rest; continue; }
    const members = [c];
    let sim = 1, trimmed = false;
    for (const other of clusters.slice(i + 1)) {
      progress(false, done++, pairs);
      if (Date.now() - painted > 100) { await new Promise(r => setTimeout(r)); painted = Date.now(); }   // deja pintar el avance
      if (stopped()) return null;
      if (used.has(other) || dismissed.has(pairKey(c[0], other[0]))) continue;
      const hit = matchPair(c[0], other[0], level);
      const deep = hit ? false : await verify(c[0], other[0], level, stopped);
      if (deep === null) failed++;
      if (!hit && !deep) continue;
      if (hit) sim = Math.min(sim, hit.sim); else trimmed = true;
      members.push(other); used.add(other);
    }
    const g = members.flat();
    if (g.length > 1) groups.push({ exact: members.length === 1, sim, trimmed, g, twins: new Map(members.flatMap((m, k) => m.map(x => [x, m.length > 1 ? k : -1]))) });
  }
  return stopped() ? null : Object.assign(groups, { failed });
}
