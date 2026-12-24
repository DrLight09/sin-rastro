import test from 'node:test';
import assert from 'node:assert/strict';
import { winners } from '../src/features/visor/analysis/quality/wins.js';
import { jpegQuality, resName, aspect } from '../src/features/visor/analysis/quality/image.js';

const report = (kind, v, better = 1, key = 'res') => ({ kind, rows: [{ key, v, better }] });
test('marca «mejor» solo con diferencias claras y entre archivos del mismo tipo', () => {
  assert.deepEqual([...winners([report('video', 100), report('video', 50)], 'res')], [0]);
  assert.equal(winners([report('video', 100), report('video', 99)], 'res').size, 0);
  assert.equal(winners([report('video', 100), report('image', 50)], 'res').size, 0);
  assert.deepEqual([...winners([report('image', 4, -1, 'lo'), report('image', 1, -1, 'lo')], 'lo')], [1]);
});
test('nombres de resolución y proporción', () => {
  assert.equal(resName(1920, 1080), '1080p (Full HD)');
  assert.equal(aspect(1280, 720), '16:9');
  assert.equal(jpegQuality(new Uint8Array([0xFF, 0xD8, 0xFF, 0xDA])), null);
});
