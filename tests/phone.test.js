import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deletable } from '../src/features/visor/duplicates/phone.js';

const item = (doc, out, provider = 'p') => ({ out, file: doc && { doc, provider } });
const run = (...g) => deletable([{ g }], i => i.out, f => f).length;

test('borra la copia marcada si queda otro archivo', () => assert.equal(run(item('a', false), item('b', true)), 1));
test('no borra el mismo documento visto dos veces', () => assert.equal(run(item('a', false), item('a', true)), 0));
test('no borra si la que queda no se puede verificar', () => assert.equal(run(item(null, false), item('b', true)), 0));
test('no borra con proveedores distintos', () => assert.equal(run(item('a', false, 'x'), item('b', true)), 0));
