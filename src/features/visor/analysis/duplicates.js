/* Agrupa duplicados. 1) junta las copias exactas; 2) compara por imagen un representante de cada
   una, así una versión recomprimida también cae junto a sus copias idénticas. */
import { matchPair } from './match.js';
import { quality } from './rank.js';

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
  for (const [i, item] of items.entries()) {
    if (stopped()) return null;
    progress(true, i + 1, items.length);
    let home = null;
    for (const c of clusters) if (await sameBytes(c[0].file, item.file, stopped)) { home = c; break; }
    home ? home.push(item) : clusters.push([item]);
  }
  /* el de más calidad encabeza cada grupo: comparar contra él evita cadenas de «parecidos» */
  clusters.sort((a, b) => quality(a[0], b[0]));
  const used = new Set(), groups = [];
  for (const [i, c] of clusters.entries()) {
    if (stopped()) return null;
    if (used.has(c)) continue;
    progress(false, i + 1, clusters.length);
    const members = [c];
    for (const other of clusters.slice(i + 1)) {
      if (!used.has(other) && !dismissed.has(pairKey(c[0], other[0])) && (matchPair(c[0], other[0], level) || await verify(c[0], other[0], level, stopped))) { members.push(other); used.add(other); }
    }
    const g = members.flat();
    if (g.length > 1) groups.push({ exact: members.length === 1, g, twins: new Map(members.flatMap((m, k) => m.map(x => [x, m.length > 1 ? k : -1]))) });
    if (i % 20 === 0) await new Promise(r => setTimeout(r));
  }
  return stopped() ? null : groups;
}
