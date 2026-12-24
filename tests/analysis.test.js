import test from 'node:test';
import assert from 'node:assert/strict';
import { signatureOfPixels, ncc } from '../src/features/visor/analysis/signature.js';
import { matchPair } from '../src/features/visor/analysis/match.js';
import { best, why } from '../src/features/visor/analysis/rank.js';
import { findDuplicates, pairKey } from '../src/features/visor/analysis/duplicates.js';
import { matches, comparator, emptyFilters } from '../src/features/visor/query.js';

const frame = seed => {
  const px = new Uint8Array(1024);
  let x = seed;
  for (let i = 0; i < 256; i++) { x = (x * 1103515245 + 12345) % 2147483648; px.fill(x >> 16 & 255, i * 4, i * 4 + 3); }
  return signatureOfPixels(px);
};
const video = (name, seeds, extra = {}) => ({
  video: true, duration: 30, w: 1280, h: 720, e: [], s: seeds.map((s, t) => ({ t, f: frame(s) })),
  file: new File([name], name, { type: 'video/mp4', lastModified: 0 }), ...extra,
});

test('un fotograma liso no tiene firma; uno igual correlaciona 1', () => {
  assert.equal(signatureOfPixels(new Uint8Array(1024)), null);
  assert.ok(Math.abs(ncc(frame(7), frame(7)) - 1) < 1e-9);
});
test('reconoce el mismo video y distingue uno distinto', () => {
  const a = video('a', [1, 2, 3, 4, 5]);
  assert.ok(matchPair(a, video('b', [1, 2, 3, 4, 5], { w: 854, h: 480 })));
  assert.equal(matchPair(a, video('c', [11, 12, 13, 14, 15])), null);
});
test('sugiere conservar el de más resolución', () => {
  const big = video('grande', [1]), small = video('chico', [1], { w: 640, h: 360 });
  assert.equal(best([small, big]), big);
  assert.equal(why([small, big], big), 'mayor resolución');
});
test('separa duplicados exactos de los que solo se ven iguales, y se puede detener', async () => {
  const a = video('a', [1, 2, 3, 4, 5]), copy = video('a', [1, 2, 3, 4, 5]), other = video('zz', [1, 2, 3, 4, 5]);
  assert.deepEqual((await findDuplicates([a, copy])).map(g => g.exact), [true]);
  assert.deepEqual((await findDuplicates([a, other])).map(g => g.exact), [false]);
  /* copias exactas y su versión recomprimida: un solo grupo */
  const all = await findDuplicates([a, other, copy]);
  assert.equal(all.length, 1);
  assert.equal(all[0].g.length, 3);
  assert.equal((await findDuplicates([a, other], { dismissed: new Set([pairKey(a, other)]) })).length, 0);
  assert.equal(await findDuplicates([a, copy], { stopped: () => true }), null);
});
test('filtra y ordena', () => {
  const a = video('beta', [1]), b = video('alfa', [1], { duration: 90, h: 360 });
  assert.equal(matches(a, { ...emptyFilters(), minDur: '1' }), false);
  assert.equal(matches(b, { ...emptyFilters(), minDur: '1' }), true);
  assert.equal(matches(a, { ...emptyFilters(), text: ' BET ' }), true);
  assert.deepEqual([a, b].sort(comparator('name', false)), [b, a]);
});
test('la misma luz con otro color no es la misma imagen', () => {
  const tinted = seed => { const s = video('t', [seed, seed + 1, seed + 2, seed + 3, seed + 4]); s.s.forEach(x => { x.f = { ...x.f, c: x.f.c.map((v, i) => i % 3 ? v : v + 90) }; }); return s; };
  assert.equal(matchPair(video('a', [1, 2, 3, 4, 5]), tinted(1)), null);
});
test('el orden de llegada no cambia los grupos', async () => {
  const list = [1, 2, 3].map(n => video('v' + n, [1, 2, 3, 4, 5], { w: 640 + n })).concat(video('otro', [21, 22, 23, 24, 25]));
  const names = async l => (await findDuplicates(l)).map(g => g.g.map(i => i.file.name));
  assert.deepEqual(await names(list), await names([...list].reverse()));
});
