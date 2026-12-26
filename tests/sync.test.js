import test from 'node:test';
import assert from 'node:assert/strict';
import { frameIndex, frameCenter } from '../src/features/visor/compare/sync-math.js';
import { judgeEvidence } from '../src/features/visor/analysis/deep.js';
import { LEVELS } from '../src/features/visor/analysis/match.js';

const grid = (fps, n) => Array.from({ length: n }, (_, i) => i / fps);
test('cada paso de 60 cuadros muestra el cuadro correcto en el de 24', () => {
  const a = grid(60, 120), b = grid(24, 48);
  for (let i = 0; i < a.length; i++) {
    const t = frameCenter(a, i, 2);
    assert.equal(frameIndex(a, t), i);
    assert.equal(frameIndex(b, t), Math.floor(t * 24 + 1e-6));
  }
});
test('frecuencia variable: manda el instante real de cada cuadro', () => {
  const times = [0, .033, .2, .233];
  assert.equal(frameIndex(times, .19), 1);
  assert.equal(frameIndex(times, frameCenter(times, 2, .3)), 2);
  assert.equal(frameIndex(times, 9), 3);
});
test('una sola evidencia da el veredicto de cada exigencia', () => {
  const e = { varied: 4, pairs: [[.97, 4], [.92, 8], [.92, 8], [.99, 2], [.98, 3]] };
  assert.equal(judgeEvidence(e, LEVELS.strict), false);
  assert.equal(judgeEvidence(e, LEVELS.normal), true);
  assert.equal(judgeEvidence(e, LEVELS.loose), true);
});
