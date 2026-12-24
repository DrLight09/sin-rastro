/* Señal de audio: niveles, saturación y frecuencia máxima. */
import { num, db, dbt, hz, tick, row } from './text.js';

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j |= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) for (let j = 0, cr = 1, ci = 0; j < len / 2; j++) {
      const x = i + j, y = x + len / 2, vr = re[y] * cr - im[y] * ci, vi = re[y] * ci + im[y] * cr;
      re[y] = re[x] - vr; im[y] = im[x] - vi; re[x] += vr; im[x] += vi; [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
    }
  }
}
export async function audioStats(file) {
  const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const buf = await new AC(1, 1, 48000).decodeAudioData(await file.arrayBuffer());
  const chs = [...Array(buf.numberOfChannels).keys()].map(i => buf.getChannelData(i)), len = buf.length, sr = buf.sampleRate;
  let peak = 0, sq = 0, clips = 0;
  for (const d of chs) { let run = 0; for (let i = 0; i < len; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; sq += a * a; if (a >= .999) { if (++run === 3) clips++; } else run = 0; } await tick(); }
  const win = Math.round(sr * .05), levels = [];
  for (let s = 0; s + win <= len; s += win) { let e = 0; for (const d of chs) for (let i = s; i < s + win; i++) e += d[i] * d[i]; levels.push(Math.sqrt(e / (win * chs.length))); }
  levels.sort((a, b) => a - b);
  const N = 4096, top = new Float64Array(N / 2), count = Math.min(300, Math.floor(len / N));
  for (let k = 0; k < count; k++) {
    const s = Math.floor((len - N) * (k + .5) / count);
    for (const d of chs.slice(0, 2)) {
      const re = new Float64Array(N), im = new Float64Array(N);
      for (let i = 0; i < N; i++) re[i] = d[s + i] * (.5 - .5 * Math.cos(2 * Math.PI * i / (N - 1)));
      fft(re, im);
      for (let i = 0; i < N / 2; i++) top[i] = Math.max(top[i], re[i] * re[i] + im[i] * im[i]);
    }
    if (k % 25 === 0) await tick();
  }
  let mx = 0; for (const v of top) mx = Math.max(mx, v);
  let cut = 0; for (let i = N / 2 - 1; i > 0; i--) if (mx && top[i] > mx * 1e-7) { cut = (i + 1) * sr / N; break; }
  let same = false; if (chs.length === 2) { same = true; for (let i = 0; i < len; i += 7) if (Math.abs(chs[0][i] - chs[1][i]) > 1e-4) { same = false; break; } }
  return { channels: chs.length, secs: buf.duration, peak: db(peak), rms: db(Math.sqrt(sq / (len * chs.length || 1))), clips,
    floor: levels.length ? db(levels[Math.floor(levels.length * .1)]) : -Infinity, cut: count ? cut : null, same };
}
export const chName = n => (n === 1 ? 'Mono' : n === 2 ? 'Estéreo' : n + ' canales');
export function audioRows(R, a, notes) {
  row(R, 'Audio', 'ach2', 'Canales detectados', chName(a.channels) + (a.same ? ' (los dos son iguales: en la práctica es mono)' : ''), a.same ? 1 : a.channels, 1);
  if (a.cut) row(R, 'Audio', 'cut', 'Frecuencia máxima con señal (aprox.)', hz(a.cut), a.cut, 1);
  row(R, 'Audio', 'rms', 'Volumen medio (RMS)', dbt(a.rms));
  row(R, 'Audio', 'peak', 'Pico máximo', dbt(a.peak));
  row(R, 'Audio', 'clip', 'Tramos saturados', num(a.clips), a.clips, -1);
  row(R, 'Audio', 'floor', 'Nivel en los momentos más callados', dbt(a.floor));
  if (a.clips > 10) notes.push('El audio tiene saturación (recortes): puede sonar distorsionado.');
  if (a.rms < -35 && isFinite(a.rms)) notes.push('El audio está muy bajo de volumen.');
  if (a.cut && a.cut < 12000) notes.push('El audio casi no tiene agudos: suena apagado, a llamada o a archivo muy comprimido (o el contenido simplemente no los tiene).');
}

