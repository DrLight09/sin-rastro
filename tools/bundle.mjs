/* Empaqueta los módulos ES de src/ y los escribe como JSON por la salida estándar (lo usa build.py). */
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const out = {};
for (const [name, entry] of Object.entries({ shared: 'shared/index.js', visor: 'features/visor/index.js' })) {
  const r = await build({ entryPoints: [src + entry], bundle: true, format: 'iife', target: 'es2022', charset: 'utf8', write: false, logLevel: 'error' });
  out[name] = r.outputFiles[0].text;
}
process.stdout.write(JSON.stringify(out));
