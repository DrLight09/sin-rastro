/* Prueba técnica: ¿puede este teléfono comprimir con WebCodecs? Mide tiempo, tamaño y parecido sobre un tramo. */
import { Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, ALL_FORMATS, Quality, canEncodeVideo } from 'mediabunny';
import { similarity } from '../../src/features/visor/analysis/quality/image.js';
import { waitFor } from '../../src/features/visor/analysis/probe.js';

const $ = s => document.querySelector(s);
const el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text ?? '', className: cls ?? '' });
const n = (v, d = 1) => v.toLocaleString('es-CO', { maximumFractionDigits: d });
const MB = 1e6;
let running = false, current = null, cancelled = false, hidden = false, urls = [], report = [];
document.addEventListener('visibilitychange', () => { if (running && document.hidden) hidden = true; });

async function loadVideo(url) {
  const v = Object.assign(document.createElement('video'), { muted: true, preload: 'auto', playsInline: true });
  const ready = waitFor(v, 'loadeddata');
  v.src = url;
  await ready;
  return v;
}
const seek = async (v, t) => { const done = waitFor(v, 'seeked'); v.currentTime = t; await done; };

/* SSIM medio en 5 momentos: el segundo t del recorte es el segundo start+t del original */
async function fidelity(originalUrl, outputUrl, start, secs) {
  const a = await loadVideo(originalUrl), b = await loadVideo(outputUrl);
  const k = Math.min(1, 1280 / Math.max(a.videoWidth, a.videoHeight)), w = Math.round(a.videoWidth * k), h = Math.round(a.videoHeight * k);
  let sum = 0;
  for (let i = 0; i < 5; i++) {
    const t = secs * (i + .5) / 5;
    await seek(a, start + t); await seek(b, t);
    sum += similarity(a, b, w, h).ssim;
  }
  for (const v of [a, b]) { v.removeAttribute('src'); v.load(); }
  return sum / 5;
}

async function compress(file, { codec, quality, acceleration, width, height, start, secs, progress }) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const conversion = await Conversion.init({
    input, output, trim: { start, end: start + secs },
    video: { codec, width, height, fit: 'fill', quality: new Quality(quality), forceTranscode: true, hardwareAcceleration: acceleration },
  });
  if (!conversion.isValid) throw new Error('El navegador no puede convertirlo: ' + conversion.discardedTracks.map(d => d.reason).join(', '));
  current = conversion;
  conversion.onProgress = progress;
  const t0 = performance.now();
  await conversion.execute();
  return { seconds: (performance.now() - t0) / 1000, blob: new Blob([output.target.buffer], { type: 'video/mp4' }) };
}

async function run() {
  const file = $('#file').files[0];
  if (!file) return say('Primero elige un video.');
  if (!('VideoEncoder' in window)) return say('Este navegador no tiene WebCodecs, o abriste la página sin https. Prueba con Chrome y desde tu sitio publicado.');
  running = true; cancelled = false; hidden = false; report = [];
  $('#go').disabled = true; $('#stop').hidden = false; $('#copy').hidden = true;
  urls.forEach(URL.revokeObjectURL); urls = []; $('#results').replaceChildren();
  let lock = null;
  try {
    lock = await navigator.wakeLock?.request('screen').catch(() => null);
    say('Leyendo el video…');
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('No encontré video en ese archivo.');
    const duration = await input.computeDuration();
    const width = await track.getDisplayWidth(), height = await track.getDisplayHeight();
    const stats = await track.computePacketStats(300);
    /* H.264 y H.265 exigen medidas pares (un video puede mostrarse a 1081 px de ancho) */
    const even = v => Math.round(v / 2) * 2;
    const scale = $('#size').value === '720' ? Math.min(1, 720 / Math.min(width, height)) : 1;
    const outW = even(Math.floor(width * scale / 2) * 2), outH = even(Math.floor(height * scale / 2) * 2);
    /* las tasas salen de la del original: pedir tanto o más que él no ahorra nada */
    const source = file.size * 8 / duration / MB;
    const secs = Math.min(30, duration), start = Math.max(0, Math.min(duration - secs, duration / 2));
    report.push(`Equipo: ${navigator.userAgent}`,
      `Original: ${width}×${height}, ${n(stats.averagePacketRate, 2)} fps, ${n(duration)} s, ${n(file.size / MB)} MB, códec ${await track.getCodec()}`,
      `Tramo: ${n(secs)} s desde el segundo ${n(start)}`);
    const originalUrl = URL.createObjectURL(file); urls.push(originalUrl);
    const codec = $('#codec').value;
    const target = Math.round(source * .45 * 10) * MB / 10;   // bits por segundo, entero
    /* cuatro formas de pedirle menos peso al equipo: en la primera prueba ignoró el bitrate */
    const tests = [
      ['A. Hardware, bitrate variable', 'prefer-hardware', { bitrate: target, bitrateMode: 'variable' }],
      ['B. Hardware, bitrate constante', 'prefer-hardware', { bitrate: target, bitrateMode: 'constant' }],
      ['C. Software, bitrate variable', 'prefer-software', { bitrate: target, bitrateMode: 'variable' }],
      ['D. Calidad constante 30', 'no-preference', { quantizer: 30 }],
      ['E. Calidad constante 36', 'no-preference', { quantizer: 36 }],
    ];
    if (!await canEncodeVideo(codec, { width: outW, height: outH, quality: new Quality({ bitrate: 6 * MB }) })) throw new Error(`Este equipo no puede codificar ${codec === 'avc' ? 'H.264' : 'H.265'} a ${outW}×${outH}.`);
    const probe = await VideoEncoder.isConfigSupported({ codec: codec === 'avc' ? 'avc1.640034' : 'hvc1.1.6.L153.B0', width: outW, height: outH, bitrate: 6 * MB, hardwareAcceleration: 'prefer-hardware' }).catch(() => null);
    const hardware = !!probe?.supported;
    report.push(`Salida: ${outW}×${outH}; original ≈ ${n(source)} Mbps`);
    report.push(`Códec de salida: ${codec}; codificador por hardware: ${hardware ? 'disponible' : 'no anunciado'}`);
    report.push(`Bitrate pedido en A, B y C: ${n(target / MB)} Mbps`);
    for (const [i, [name, acceleration, quality]] of tests.entries()) {
      if (cancelled) break;
      const label = `Prueba ${i + 1} de ${tests.length}`;
      try {
        const r = await compress(file, { codec, quality, acceleration, width: outW, height: outH, start, secs, progress: p => say(`${label}: ${Math.round(p * 100)} %`, p) });
        say(`${label}: midiendo el parecido…`);
        const url = URL.createObjectURL(r.blob); urls.push(url);
        const ssim = await fidelity(originalUrl, url, start, secs).catch(() => null);
        const line = `${name}: salió ${n(r.blob.size * 8 / secs / MB)} Mbps, tardó ${n(r.seconds)} s; completo ≈ ${n(r.blob.size / MB * duration / secs, 0)} MB en ≈ ${n(r.seconds * duration / secs / 60)} min; SSIM ${ssim == null ? 'no medido' : n(ssim, 4)}`;
        report.push(line);
        card(i, line, url, originalUrl, start);
      } catch (e) {
        if (!cancelled) report.push(`${name}: no se pudo (${e.message})`);
      }
    }
    say(cancelled ? 'Detenido.' : 'Listo. Mira los resultados y copia el informe.');
  } catch (e) {
    say(cancelled ? 'Detenido.' : 'No se pudo: ' + e.message);
    if (!cancelled) report.push('Error: ' + e.message);
  } finally {
    if (hidden) report.push('Aviso: la página quedó en segundo plano durante la prueba; los tiempos pueden no valer.');
    await lock?.release().catch(() => {});
    running = false; current = null;
    $('#go').disabled = false; $('#stop').hidden = true; $('#copy').hidden = !report.length;
  }
}

/* resultado: reproducir, guardar y comparar un fotograma con cortina */
function card(i, text, url, originalUrl, start) {
  const box = el('section', '', 'card'), video = Object.assign(el('video'), { src: url, controls: true, playsInline: true });
  const save = Object.assign(el('a', 'Guardar este recorte', 'btn'), { href: url, download: `prueba-${'ABCDE'[i]}.mp4` });
  const compare = el('button', 'Comparar un fotograma', 'btn');
  compare.onclick = async () => {
    compare.disabled = true;
    const a = await loadVideo(originalUrl), b = await loadVideo(url), t = video.currentTime || 1;
    await seek(a, start + t); await seek(b, t);
    const stage = el('div', '', 'stage'), layers = [a, b].map(v => { const c = Object.assign(el('canvas'), { width: v.videoWidth, height: v.videoHeight }); c.getContext('2d').drawImage(v, 0, 0); return c; });
    const cut = Object.assign(el('input'), { type: 'range', min: 0, max: 100, value: 50, ariaLabel: 'Divisor' });
    cut.oninput = () => stage.style.setProperty('--cut', cut.value + '%');
    stage.append(...layers); box.querySelector('.cmp')?.remove();
    const wrap = el('div', '', 'cmp'); wrap.append(el('p', 'Izquierda: original. Derecha: comprimido. Con dos dedos puedes ampliar.'), stage, cut); box.append(wrap);
    compare.disabled = false;
  };
  box.append(el('p', text), video, save, compare);
  $('#results').append(box);
}

function say(text, p) {
  $('#status').textContent = text;
  $('#bar').hidden = p == null; if (p != null) $('#bar').value = p;
}
$('#go').onclick = run;
$('#stop').onclick = () => { cancelled = true; current?.cancel(); };
$('#copy').onclick = async () => {
  const text = report.join('\n');
  try { await navigator.clipboard.writeText(text); say('Informe copiado. Pégalo en el chat.'); }
  catch { $('#results').prepend(el('pre', text)); }
};
