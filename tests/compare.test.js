import test from 'node:test';
import assert from 'node:assert/strict';
import { timelineEnd, localTime, covers, correction } from '../src/features/visor/compare/sync-math.js';
import { findOffset } from '../src/features/visor/analysis/offset.js';
import { signatureOfPixels } from '../src/features/visor/analysis/signature.js';

const v = duration => ({ timed: true, duration });
test('línea de tiempo con desfase', () => {
  assert.equal(timelineEnd([v(20), v(30)], [0, 4]), 26);
  assert.equal(localTime(v(20), -3, 1), 0);
  assert.equal(covers(v(20), -3, 1), false);
  assert.equal(covers(v(20), 3, 1), true);
});
test('corrige la deriva sin saltos cuando es pequeña', () => {
  assert.deepEqual(correction(.01), { seek: false, rate: 1 });
  assert.ok(correction(.1).rate < 1);
  assert.ok(correction(-.1).rate > 1);
  assert.equal(correction(1).seek, true);
});

/* cada cuarto de segundo tiene una imagen distinta y los vecinos se parecen */
const frame = t => {
  const px = new Uint8Array(1024);
  for (let i = 0; i < 256; i++) px.fill(128 + 100 * Math.sin(t * Math.sqrt(2 + i % 11) * .6 + i), i * 4, i * 4 + 3);
  return signatureOfPixels(px);
};
test('encuentra el desfase entre dos versiones recortadas', async () => {
  for (const shift of [3.2, -4.5, 0]) {
    const r = await findOffset({ sampleA: async t => frame(t), sampleB: async t => frame(t - shift), at: 8, durationA: 40, durationB: 40 });
    assert.ok(Math.abs(r.offset - shift) < .06, `${r.offset} ≠ ${shift}`);
  }
});
test('avisa si la imagen es lisa y prefiere 0 si no cambia', async () => {
  const base = { at: 2, durationA: 20, durationB: 20 };
  assert.equal((await findOffset({ ...base, sampleA: async () => null, sampleB: async () => null })).error, 'liso');
  assert.equal((await findOffset({ ...base, sampleA: async () => frame(1), sampleB: async () => frame(1) })).offset, 0);
});

test('cortina: se elige el cuadro que se ve en ese instante', async () => {
  const { atTime } = await import('../src/features/visor/compare/sync-math.js');
  const frames = [{ t: 0 }, { t: .0333 }, { t: .0667 }];
  assert.equal(atTime(frames, .05).t, .0333);
  assert.equal(atTime(frames, .0665).t, .0667);
  assert.equal(atTime(frames, -1).t, 0);
});
