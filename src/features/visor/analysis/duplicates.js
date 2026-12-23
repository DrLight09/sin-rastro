/* Agrupa duplicados: primero los exactos (mismos bytes) y después los que se ven igual. */
import { matchPair } from './match.js';

async function sameBytes(a, b, stopped) {
  if (a.size !== b.size) return false;
  for (let i = 0; i < a.size && !stopped(); i += 4e6) {
    const [x, y] = await Promise.all([a, b].map(async f => new Uint8Array(await f.slice(i, i + 4e6).arrayBuffer())));
    if (x.some((v, k) => v !== y[k])) return false;
  }
  return !stopped();
}

/* Devuelve [{ exact, g: [items] }] o null si se detuvo. */
export async function findDuplicates(items, { stopped = () => false, progress = () => {} } = {}) {
  const groups = [], used = new Set();
  for (const exact of [true, false]) {
    for (let i = 0; i < items.length; i++) {
      if (stopped()) return null;
      const a = items[i];
      if (used.has(a)) continue;
      progress(exact, i + 1, items.length);
      const g = [a];
      for (const b of items.slice(i + 1)) if (!used.has(b) && (exact ? await sameBytes(a.file, b.file, stopped) : matchPair(a, b))) g.push(b);
      if (g.length > 1) { g.forEach(x => used.add(x)); groups.push({ exact, g }); }
      await new Promise(r => setTimeout(r));
    }
  }
  return stopped() ? null : groups;
}
