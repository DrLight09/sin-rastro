/* Genera docs/prueba-compresion.html, una página suelta para probar la compresión en el teléfono. */
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = p => fileURLToPath(new URL(p, import.meta.url));
const r = await build({ entryPoints: [at('prueba/main.js')], bundle: true, minify: true, format: 'iife', target: 'es2022', charset: 'utf8', write: false, legalComments: 'inline' });
writeFileSync(at('../docs/prueba-compresion.html'), readFileSync(at('prueba/page.html'), 'utf8').replace('/*APP*/', () => r.outputFiles[0].text));
console.log('OK → docs/prueba-compresion.html');
