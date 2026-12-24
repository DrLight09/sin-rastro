/* Medidas de imagen: nitidez, brillo, contraste, calidad JPEG y parecido (SSIM/PSNR). */
import { num, row } from './text.js';

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function luma(src, w, h) {
  const x = canvas(w, h).getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(src, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
  return g;
}
/* todo se mide a 1280 px de lado largo, para que dos archivos de distinto tamaño sean comparables */
export function pixelStats(src, W, H) {
  const k = 1280 / Math.max(W, H), w = Math.max(3, Math.round(W * k)), h = Math.max(3, Math.round(H * k)), g = luma(src, w, h);
  let s = 0, s2 = 0, n = 0, mean = 0, m2 = 0, lo = 0, hi = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]; s += l; s2 += l * l; n++;
  }
  for (const v of g) { mean += v; m2 += v * v; if (v <= 2) lo++; if (v >= 253) hi++; }
  mean /= g.length;
  return { sharp: s2 / n - (s / n) ** 2, mean, contrast: Math.sqrt(Math.max(0, m2 / g.length - mean * mean)), lo: 100 * lo / g.length, hi: 100 * hi / g.length };
}
export function jpegQuality(u) {
  let p = 2;
  while (p + 4 < u.length && u[p] === 0xFF) {
    const m = u[p + 1]; if (m === 0xDA) break;
    const len = (u[p + 2] << 8) | u[p + 3];
    if (m === 0xDB) for (let i = p + 4; i < p + 2 + len;) {
      const wide = u[i] >> 4, id = u[i] & 15; i++; let sum = 0;
      for (let j = 0; j < 64; j++) sum += wide ? (u[i + 2 * j] << 8) | u[i + 2 * j + 1] : u[i + j];
      i += wide ? 128 : 64;
      if (id === 0) { const sc = sum * 100 / 3688; return Math.max(1, Math.min(100, Math.round(sc <= 100 ? (200 - sc) / 2 : 5000 / sc))); }
    }
    p += 2 + len;
  }
  return null;
}
export const resName = (w, h) => { const L = Math.max(w, h), S = Math.min(w, h); return L >= 7680 || S >= 4320 ? '8K' : L >= 3840 || S >= 2160 ? '4K' : L >= 2560 || S >= 1440 ? '1440p (2K)' : L >= 1920 || S >= 1080 ? '1080p (Full HD)' : L >= 1280 || S >= 720 ? '720p (HD)' : S >= 480 ? '480p (SD)' : 'baja resolución'; };
export const aspect = (w, h) => { let a = w, b = h; while (b) [a, b] = [b, a % b]; return w / a <= 50 ? `${w / a}:${h / a}` : num(w / h, 2) + ':1'; };

export function visualRows(R, st) {
  row(R, 'Imagen', 'sharp', 'Nitidez (detalle de bordes)', num(st.sharp), st.sharp, 1);
  row(R, 'Imagen', 'bright', 'Brillo medio', num(st.mean / 2.55) + ' %');
  row(R, 'Imagen', 'contrast', 'Contraste', num(st.contrast, 1));
  row(R, 'Imagen', 'lo', 'Negros empastados', num(st.lo, 1) + ' %', st.lo, -1);
  row(R, 'Imagen', 'hi', 'Blancos quemados', num(st.hi, 1) + ' %', st.hi, -1);
}

/* parecido entre dos fotogramas */
export function similarity(a, b, w, h) {
  const x = luma(a, w, h), y = luma(b, w, h); let se = 0, sum = 0, n = 0;
  for (let i = 0; i < x.length; i++) se += (x[i] - y[i]) ** 2;
  for (let r = 0; r + 8 <= h; r += 8) for (let c = 0; c + 8 <= w; c += 8) {
    let mx = 0, my = 0, vx = 0, vy = 0, cv = 0;
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const k = (r + j) * w + c + i; mx += x[k]; my += y[k]; vx += x[k] * x[k]; vy += y[k] * y[k]; cv += x[k] * y[k]; }
    mx /= 64; my /= 64; vx = vx / 64 - mx * mx; vy = vy / 64 - my * my; cv = cv / 64 - mx * my;
    sum += ((2 * mx * my + 6.5025) * (2 * cv + 58.5225)) / ((mx * mx + my * my + 6.5025) * (vx + vy + 58.5225)); n++;
  }
  return { mse: se / x.length, ssim: n ? sum / n : 1 };
}
