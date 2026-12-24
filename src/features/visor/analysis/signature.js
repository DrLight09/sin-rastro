/* Firma de un fotograma: 16×16 en gris, restando la media y normalizando (la correlación no cambia con brillo ni contraste). */
/* color medio de cada cuarto: dos imágenes con la misma luz pero otro color no son la misma */
function colorOf(rgba) {
  const c = new Array(12).fill(0);
  for (let i = 0; i < 256; i++) {
    const q = (i % 16 >= 8) + 2 * (i >= 128);
    for (let k = 0; k < 3; k++) c[q * 3 + k] += rgba[i * 4 + k] / 64;
  }
  return c.map(Math.round);
}
export const colorDistance = (a, b) => a.c && b.c ? a.c.reduce((t, v, i) => t + Math.abs(v - b.c[i]), 0) / 12 : 0;

export function signatureOfPixels(rgba) {
  const g = new Float32Array(256);
  let mean = 0;
  for (let i = 0; i < 256; i++) { g[i] = rgba[i * 4] * .3 + rgba[i * 4 + 1] * .59 + rgba[i * 4 + 2] * .11; mean += g[i]; }
  mean /= 256;
  let sq = 0, max = 0;
  for (let i = 0; i < 256; i++) { g[i] -= mean; sq += g[i] * g[i]; max = Math.max(max, Math.abs(g[i])); }
  if (Math.sqrt(sq / 256) < 8) return null;   // liso (negro o un solo tono): no sirve para comparar
  const v = new Int8Array(256), k = 127 / max;
  let n = 0;
  for (let i = 0; i < 256; i++) { v[i] = Math.round(g[i] * k); n += v[i] * v[i]; }
  return { v, n: Math.sqrt(n), c: colorOf(rgba) };
}

let ctx;
export function signatureOf(source) {
  ctx ||= Object.assign(document.createElement('canvas'), { width: 16, height: 16 }).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, 16, 16);
  return signatureOfPixels(ctx.getImageData(0, 0, 16, 16).data);
}

export function ncc(a, b) {
  let d = 0;
  for (let i = 0; i < 256; i++) d += a.v[i] * b.v[i];
  return d / (a.n * b.n);
}
