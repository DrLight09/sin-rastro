import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timeLeft } from '../src/features/visor/analysis/eta.js';

test('no estima con muy poca muestra', () => {
  assert.equal(timeLeft(3000, 3, 500), '');
  assert.equal(timeLeft(9000, .5, 40), '');
});
test('estima con muestra suficiente', () => {
  assert.equal(timeLeft(60000, 10, 40), 'quedan unos 3 min');
  assert.equal(timeLeft(60000, 39, 40), 'queda menos de 1 min');
});
