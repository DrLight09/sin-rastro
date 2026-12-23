
/* ============================== Calidad y comparativa ============================== */
(function () {
'use strict';
const q = s => document.querySelector(s);
const body = document.body, h1 = q('header h1'), lede = q('header .lede');
const MAX_AUDIO = 300 * 1048576, MAX_IMG_PX = 100e6;
const num = (n, d = 0) => n.toLocaleString('es-CO', { maximumFractionDigits: d });
const kbps = b => (b >= 1e6 ? num(b / 1e6, 2) + ' Mbps' : num(b / 1e3) + ' kbps');
const hz = f => (f >= 1000 ? num(f / 1000, 1) + ' kHz' : num(f) + ' Hz');
const dur = s => (s >= 60 ? Math.floor(s / 60) + ' min ' + Math.floor(s % 60) + ' s' : num(s, 2) + ' s');
const db = x => (x > 0 ? 20 * Math.log10(x) : -Infinity);
const dbt = v => (isFinite(v) ? num(v, 1) + ' dBFS' : 'silencio total');
const tick = () => new Promise(r => setTimeout(r));

/* ---- modo ---- */
const tab = q('#m-qual');
function leave() { body.classList.remove('mode-quality'); tab.setAttribute('aria-pressed', 'false'); document.querySelectorAll('#quality video,#quality audio').forEach(m => m.pause()); }
['#m-meta', '#m-tools'].forEach(s => q(s).addEventListener('click', leave));
tab.addEventListener('click', () => {
  q('#m-meta').click();
  body.classList.add('mode-quality'); tab.setAttribute('aria-pressed', 'true'); q('#m-meta').setAttribute('aria-pressed', 'false');
  h1.textContent = 'Calidad'; lede.textContent = 'Mide la calidad de imágenes, videos y audios, y compara dos archivos lado a lado.';
  document.title = 'Calidad y comparativa — sin conexión';
});
['dragenter', 'dragover', 'dragleave', 'drop'].forEach(t => addEventListener(t, e => {
  if (!body.classList.contains('mode-quality')) return;
  e.preventDefault();
  if (!(e.target.closest && e.target.closest('.qdrop'))) {
    e.stopImmediatePropagation();
    if (t === 'drop' && e.dataTransfer) fill([...e.dataTransfer.files]);   /* soltar en cualquier parte llena A y B */
  }
}, true));
/* reparte archivos en A y B: con dos o más, el primero va a A y el segundo a B */
function fill(files, id) {
  files = files.filter(f => f); if (!files.length) return;
  window.Visor && Visor.workspace.add(files, { quiet: true });
  const other = id === 'B' ? 'A' : 'B';
  if (files.length === 1) { loaders[id || (slots.A && !slots.B ? 'B' : 'A')](files[0]); return; }
  const first = id === 'B' ? 'B' : 'A';
  loaders[first](files[0]); loaders[other](files[1]);
  if (files.length > 2) { const m = q('#qmsg'); m.replaceChildren(); const n = document.createElement('p'); n.className = 'alert ok'; n.textContent = 'Se comparan dos archivos a la vez: usé «' + files[0].name + '» (' + first + ') y «' + files[1].name + '» (' + other + '). Cambia cualquiera tocando su casilla.'; m.append(n); }
}

/* ---- imagen ---- */
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function luma(src, w, h) {
  const x = canvas(w, h).getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(src, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
  return g;
}
/* todo se mide a 1280 px de lado largo, para que dos archivos de distinto tamaño sean comparables */
function pixelStats(src, W, H) {
  const k = 1280 / Math.max(W, H), w = Math.max(3, Math.round(W * k)), h = Math.max(3, Math.round(H * k)), g = luma(src, w, h);
  let s = 0, s2 = 0, n = 0, mean = 0, m2 = 0, lo = 0, hi = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]; s += l; s2 += l * l; n++;
  }
  for (const v of g) { mean += v; m2 += v * v; if (v <= 2) lo++; if (v >= 253) hi++; }
  mean /= g.length;
  return { sharp: s2 / n - (s / n) ** 2, mean, contrast: Math.sqrt(Math.max(0, m2 / g.length - mean * mean)), lo: 100 * lo / g.length, hi: 100 * hi / g.length };
}
function jpegQuality(u) {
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
const resName = (w, h) => { const L = Math.max(w, h), S = Math.min(w, h); return L >= 7680 || S >= 4320 ? '8K' : L >= 3840 || S >= 2160 ? '4K' : L >= 2560 || S >= 1440 ? '1440p (2K)' : L >= 1920 || S >= 1080 ? '1080p (Full HD)' : L >= 1280 || S >= 720 ? '720p (HD)' : S >= 480 ? '480p (SD)' : 'baja resolución'; };
const aspect = (w, h) => { let a = w, b = h; while (b) [a, b] = [b, a % b]; return w / a <= 50 ? `${w / a}:${h / a}` : num(w / h, 2) + ':1'; };

/* fila: [clave, etiqueta, texto, valor numérico, mejor: 1 = más, -1 = menos, 0 = sin ganador] */
const row = (R, sec, key, label, text, v, better) => R.push({ sec, key, label, text, v, better: better || 0 });
function visualRows(R, st) {
  row(R, 'Imagen', 'sharp', 'Nitidez (detalle de bordes)', num(st.sharp), st.sharp, 1);
  row(R, 'Imagen', 'bright', 'Brillo medio', num(st.mean / 2.55) + ' %');
  row(R, 'Imagen', 'contrast', 'Contraste', num(st.contrast, 1));
  row(R, 'Imagen', 'lo', 'Negros empastados', num(st.lo, 1) + ' %', st.lo, -1);
  row(R, 'Imagen', 'hi', 'Blancos quemados', num(st.hi, 1) + ' %', st.hi, -1);
}

/* ---- contenedor MP4 / MOV ---- */
const CODECS = { avc1: 'H.264 (AVC)', avc3: 'H.264 (AVC)', hvc1: 'H.265 (HEVC)', hev1: 'H.265 (HEVC)', av01: 'AV1', vp09: 'VP9', mp4v: 'MPEG-4', apch: 'ProRes 422 HQ', apcn: 'ProRes 422', dvh1: 'Dolby Vision', mp4a: 'AAC / MPEG-4 audio', 'ac-3': 'Dolby Digital', 'ec-3': 'Dolby Digital Plus', Opus: 'Opus', alac: 'Apple Lossless', fLaC: 'FLAC', sowt: 'PCM sin comprimir', twos: 'PCM sin comprimir', lpcm: 'PCM sin comprimir', samr: 'AMR (voz)' };
async function mp4Tracks(file) {
  const u = (await mp4Mini(file)).mini, dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  const kids = b => mp4Boxes(u, b.start + b.hs, b.end), find = (b, t) => b && kids(b).find(x => x.type === t);
  const moov = mp4Boxes(u, 0, u.length).find(b => b.type === 'moov'); if (!moov) return [];
  return kids(moov).filter(b => b.type === 'trak').map(tr => {
    try {
      const mdia = find(tr, 'mdia'), hd = find(mdia, 'hdlr'), md = find(mdia, 'mdhd'), stbl = find(find(mdia, 'minf'), 'stbl');
      const type = fourcc(u, hd.start + hd.hs + 8), p = md.start + md.hs, v1 = u[p] === 1;
      const ts = dv.getUint32(p + (v1 ? 20 : 12)), d = v1 ? Number(dv.getBigUint64(p + 24)) : dv.getUint32(p + 16), secs = ts ? d / ts : 0;
      const sd = find(stbl, 'stsd'), e = sd.start + sd.hs + 8, code = fourcc(u, e + 4), t = { type, code, codec: CODECS[code] || code.trim(), secs };
      const sz = find(stbl, 'stsz');
      if (sz) {
        const q0 = sz.start + sz.hs + 4, fixed = dv.getUint32(q0), n = dv.getUint32(q0 + 4); let bytes = fixed * n;
        if (!fixed) for (let i = 0; i < n && q0 + 12 + 4 * i <= sz.end; i++) bytes += dv.getUint32(q0 + 8 + 4 * i);
        t.samples = n;
        /* en PCM antiguo stsz cuenta muestras de 1 byte: ahí no sirve para la tasa de bits */
        if (secs && bytes && !(type === 'soun' && fixed === 1)) t.rate = bytes * 8 / secs;
      }
      if (type === 'vide') {
        t.w = dv.getUint16(e + 32); t.h = dv.getUint16(e + 34);
        for (const b of mp4Boxes(u, e + 86, e + dv.getUint32(e))) if (b.type === 'colr' && fourcc(u, b.start + 8).startsWith('ncl')) { const tf = dv.getUint16(b.start + 14); t.hdr = tf === 16 ? 'HDR (PQ)' : tf === 18 ? 'HDR (HLG)' : 'SDR'; }
      }
      if (type === 'soun') { t.ch = dv.getUint16(e + 24); t.sr = dv.getUint32(e + 32) >>> 16; }
      return t;
    } catch (err) { return null; }
  }).filter(Boolean);
}

/* ---- audio ---- */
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
async function audioStats(file) {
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
const chName = n => (n === 1 ? 'Mono' : n === 2 ? 'Estéreo' : n + ' canales');
function audioRows(R, a, notes) {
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

/* ---- video ---- */
const once = (el, ok, ms) => new Promise((res, rej) => {
  const done = f => { clearTimeout(t); el.removeEventListener(ok, good); el.removeEventListener('error', bad); f(); };
  const good = () => done(res), bad = () => done(() => rej(new Error('El navegador no puede reproducir este formato.')));
  const t = setTimeout(bad, ms || 15000); el.addEventListener(ok, good); el.addEventListener('error', bad);
});
async function seek(v, t) { if (Math.abs(v.currentTime - t) < .001 && v.readyState >= 2) return; const p = once(v, 'seeked', 8000); v.currentTime = t; await p; }
async function openVideo(url) {
  const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.playsInline = true;
  const p = once(v, 'loadedmetadata'); v.src = url; await p;
  if (!isFinite(v.duration)) { const p2 = once(v, 'durationchange', 8000); v.currentTime = 1e9; await p2.catch(() => {}); await seek(v, 0).catch(() => {}); }
  if (v.readyState < 2 && v.videoWidth) await once(v, 'loadeddata').catch(() => {});
  return v;
}

/* ---- análisis de un archivo ---- */
const IMG_EXT = /^(jpe?g|png|webp|gif|bmp|avif|heic|heif|tiff?|svg)$/, AUD_EXT = /^(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba|amr)$/;
async function analyzeMedia(file, say) {
  const ext = extOf(file.name), url = URL.createObjectURL(file), R = [], notes = [];
  const out = { file, url, rows: R, notes };
  try {
    if (!file.size) throw new Error('El archivo está vacío.');
    const head = new Uint8Array(await file.slice(0, 262144).arrayBuffer());
    row(R, 'Archivo', 'size', 'Tamaño', fmtSize(file.size), file.size);
    row(R, 'Archivo', 'fmt', 'Formato', (ext || file.type || '?').toUpperCase());
    if (file.type.startsWith('image/') || IMG_EXT.test(ext)) {
      say('Analizando la imagen…');
      let bm; try { bm = await createImageBitmap(file); } catch (e) { throw new Error('Este navegador no puede abrir esa imagen' + (/hei[cf]|tif/.test(ext) ? ' (HEIC y TIFF casi nunca se abren; conviértela a JPG o PNG).' : '.')); }
      const w = bm.width, h = bm.height; if (w * h > MAX_IMG_PX) throw new Error('La imagen es demasiado grande para analizarla aquí.');
      Object.assign(out, { kind: 'image', w, h, el: bm });
      row(R, 'Archivo', 'res', 'Resolución', `${num(w)} × ${num(h)} px · ${resName(w, h)}`, w * h, 1);
      row(R, 'Archivo', 'mp', 'Megapíxeles', num(w * h / 1e6, 2) + ' MP');
      row(R, 'Archivo', 'ar', 'Proporción', aspect(w, h));
      row(R, 'Archivo', 'bpp', 'Bits por píxel', num(file.size * 8 / (w * h), 2));
      if (head[0] === 0xFF && head[1] === 0xD8) { const jq = jpegQuality(head); if (jq) { row(R, 'Archivo', 'jq', 'Calidad JPEG estimada', jq + ' / 100', jq, 1); if (jq < 70) notes.push('Compresión JPEG fuerte: es probable que se vean bloques o halos.'); } }
      if (head[0] === 0x89 && head[1] === 0x50) row(R, 'Archivo', 'depth', 'Profundidad de color', head[24] + ' bits por canal');
      const st = pixelStats(bm, w, h); visualRows(R, st);
      if (ext === 'gif') notes.push('En GIF u otras imágenes animadas solo se analiza el primer cuadro.');
    } else {
      say('Leyendo el archivo…');
      let tracks = [];
      if (isMp4(head)) tracks = await mp4Tracks(file).catch(() => []);
      const vt = tracks.find(t => t.type === 'vide'), at = tracks.find(t => t.type === 'soun');
      let v = null; try { v = await openVideo(url); } catch (e) { if (!vt && !at) throw new Error('No puedo leer este archivo como imagen, video ni audio.'); notes.push('Este navegador no puede reproducir el video (códec ' + ((vt || at).codec) + '): solo muestro los datos del contenedor, sin medir la imagen.'); }
      const w = (v && v.videoWidth) || (vt && vt.w) || 0, h = (v && v.videoHeight) || (vt && vt.h) || 0, video = !!w && !AUD_EXT.test(ext);
      const secs = (v && isFinite(v.duration) && v.duration) || (vt || at || {}).secs || 0;
      Object.assign(out, { kind: video ? 'video' : 'audio', w, h, secs, el: v, playable: !!v });
      if (secs) { row(R, 'Archivo', 'dur', 'Duración', dur(secs), secs); row(R, 'Archivo', 'rate', 'Tasa de bits total', kbps(file.size * 8 / secs), file.size * 8 / secs); }
      if (video) {
        row(R, 'Video', 'res', 'Resolución', `${num(w)} × ${num(h)} px · ${resName(w, h)}`, w * h, 1);
        row(R, 'Video', 'ar', 'Proporción', aspect(w, h));
        if (vt) {
          row(R, 'Video', 'vc', 'Códec de video', vt.codec);
          const fps = vt.samples && vt.secs ? vt.samples / vt.secs : 0;
          if (fps) row(R, 'Video', 'fps', 'Cuadros por segundo (promedio)', num(fps, 2) + ' fps', fps, 1);
          if (vt.rate) { row(R, 'Video', 'vr', 'Tasa de bits de video', kbps(vt.rate), vt.rate); if (fps) row(R, 'Video', 'bpf', 'Bits por píxel por cuadro', num(vt.rate / (w * h * fps), 3)); }
          if (vt.hdr) row(R, 'Video', 'hdr', 'Rango dinámico', vt.hdr);
        } else notes.push('Los FPS, códecs y tasas por pista solo se leen en MP4, MOV, M4A y 3GP.');
      }
      if (at) {
        row(R, 'Audio', 'ac', 'Códec de audio', at.codec);
        if (at.sr) row(R, 'Audio', 'sr', 'Frecuencia de muestreo', hz(at.sr), at.sr, 1);
        if (at.ch) row(R, 'Audio', 'ach', 'Canales declarados', chName(at.ch));
        if (at.rate) row(R, 'Audio', 'ar2', 'Tasa de bits de audio', kbps(at.rate), at.rate);
      }
      if (head[0] === 0x52 && head[8] === 0x57 && fourcc(head, 12) === 'fmt ') { const d = new DataView(head.buffer); row(R, 'Audio', 'sr', 'Frecuencia de muestreo', hz(d.getUint32(24, true)), d.getUint32(24, true), 1); row(R, 'Audio', 'bits', 'Bits por muestra', d.getUint16(34, true) + ' bits', d.getUint16(34, true), 1); }
      if (video && v && v.videoWidth) {
        const acc = {}; let n = 0;
        for (let i = 0; i < 5; i++) {
          say(`Midiendo la imagen: cuadro ${i + 1} de 5…`);
          try { await seek(v, secs * (i + .5) / 5); const st = pixelStats(v, w, h); for (const k in st) acc[k] = (acc[k] || 0) + st[k]; n++; } catch (e) { break; }
        }
        if (n) { for (const k in acc) acc[k] /= n; visualRows(R, acc); }
      }
      if (file.size > MAX_AUDIO) notes.push('El archivo pasa de 300 MB: no analizo la señal de audio para no agotar la memoria.');
      else { say('Analizando el audio…'); try { const a = await audioStats(file); audioRows(R, a, notes); } catch (e) { notes.push(video ? 'No encontré una pista de audio que este navegador pueda decodificar.' : 'Este navegador no puede decodificar la señal de audio.'); } }
    }
    return out;
  } catch (e) { URL.revokeObjectURL(url); throw e; }
}

/* ---- parecido entre A y B ---- */
function similarity(a, b, w, h) {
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
/* Busca el desfase d (tiempo de B = tiempo de A + d) con correlación normalizada, que no cambia con brillo ni contraste.
   Primero prueba «mismos instantes» (un video es la continuación del otro); si no coincide, explora ±15 s y afina. */
async function findOffset(A, B) {
  const refs = [], small = Math.min(A.secs, B.secs), norm = x => { const m = x.reduce((t, v) => t + v, 0) / x.length, z = Array.from(x, v => v - m), sd = Math.sqrt(z.reduce((t, v) => t + v * v, 0) / z.length); return sd < 8 ? null : z.map(v => v / sd); };
  for (const p of [.5, .3, .7, .15, .85, .4, .6]) { if (refs.length >= 3) break; await seek(A.el, small * p); const z = norm(luma(A.el, 32, 32)); if (z) refs.push({ t: small * p, z }); }
  if (!refs.length) return { delta: 0 };
  const score = async d => { let s = 0; for (const r of refs) { await seek(B.el, Math.min(B.secs - .05, Math.max(0, r.t + d))); const y = norm(luma(B.el, 32, 32)); s += y ? 1 - r.z.reduce((t, v, i) => t + v * y[i], 0) / r.z.length : 1; } return s / refs.length; };
  let best = { d: 0, s: await score(0) };
  if (best.s > .1) {
    for (let d = -15; d <= 15; d += 1) if (d) { const s = await score(d); if (s < best.s) best = { d, s }; }
    const c = best.d; for (let d = c - 1; d <= c + 1; d += .1) { const s = await score(d); if (s < best.s) best = { d: Math.round(d * 100) / 100, s }; }
  }
  return { delta: best.s > .25 ? 0 : best.d };
}
async function compare(A, B) {
  const visual = m => m.kind === 'image' || (m.kind === 'video' && m.playable);
  if (!visual(A) || !visual(B)) return null;
  if (Math.abs(A.w / A.h - B.w / B.h) / (A.w / A.h) > .02) return { why: 'No calculo el parecido porque A y B tienen proporciones distintas.' };
  const small = A.w * A.h <= B.w * B.h ? A : B, k = Math.min(1, 1280 / Math.max(small.w, small.h)), w = Math.max(8, Math.round(small.w * k)), h = Math.max(8, Math.round(small.h * k));
  const vids = [A, B].filter(m => m.kind === 'video');
  if (vids.length === 1) return { why: 'No calculo el parecido entre una imagen y un video.' };
  const res = [];
  if (!vids.length) res.push(similarity(A.el, B.el, w, h));
  let delta = 0, lo = 0, hi = Math.min(A.secs, B.secs);
  if (vids.length === 2 && Math.abs(A.secs - B.secs) > .5) ({ delta } = await findOffset(A, B));
  if (vids.length === 2) { lo = Math.max(0, -delta); hi = Math.min(A.secs, B.secs - delta); if (hi - lo < 1) return { why: 'Los dos videos no comparten un tramo en común, así que no hay fotogramas que comparar.' }; }
  if (vids.length) for (let i = 0; i < 5; i++) { const t = lo + (hi - lo) * (i + .5) / 5; await seek(A.el, t); await seek(B.el, t + delta); res.push(similarity(A.el, B.el, w, h)); }
  const mse = res.reduce((s, r) => s + r.mse, 0) / res.length, ssim = res.reduce((s, r) => s + r.ssim, 0) / res.length;
  return { w, h, ssim, psnr: mse ? 10 * Math.log10(65025 / mse) : Infinity, note: vids.length === 2 && Math.abs(A.secs - B.secs) > .5 ? 'Los videos duran distinto: se comparó el tramo que comparten (' + (hi - lo).toFixed(1) + ' s)' + (Math.abs(delta) > .04 ? ', con B desplazado ' + (delta > 0 ? '+' : '') + delta.toFixed(2) + ' s respecto a A.' : ', en los mismos instantes.') : '' };
}

/* ---- interfaz ---- */
const slots = { A: null, B: null }, busy = { A: 0, B: 0 }, boxes = {}, loaders = {};
window.__qual = { load: (id, f) => loaders[id](f), fill, clear: () => document.querySelectorAll('#qslots .linkbtn').forEach(b => { if (!b.hidden) b.click(); }) };
const results = q('#qres');
function makeSlot(id) {
  const inp = h('input', { type: 'file', hidden: true, multiple: true, accept: 'image/*,video/*,audio/*,.mkv,.mov,.m4a,.flac,.opus' });
  const title = h('span', { class: 'drop-title' }), sub = h('span', { class: 'drop-types' });
  const btn = h('button', { type: 'button', class: 'drop tdrop qdrop' }, title, sub);
  const clear = h('button', { type: 'button', class: 'linkbtn', hidden: true, onclick: () => { busy[id]++; drop(id); idle(); draw(); } }, 'Quitar ' + id);
  const idle = () => { const m = slots[id]; title.textContent = m ? id + ': ' + m.file.name : id === 'A' ? 'Archivo A' : 'Archivo B (para comparar)'; sub.textContent = m ? 'Toca o arrastra para cambiarlo' : 'Arrastra o elige uno o dos archivos (imagen, video o audio)'; clear.hidden = !m; };
  async function load(file) {
    if (!file) return;
    const turn = ++busy[id]; q('#qmsg').replaceChildren(); title.textContent = id + ': ' + file.name;
    try {
      const m = await analyzeMedia(file, t => { if (turn === busy[id]) sub.textContent = t; });
      if (turn !== busy[id]) return URL.revokeObjectURL(m.url);
      drop(id); slots[id] = m; idle(); await draw();
    } catch (e) { console.error(e); if (turn !== busy[id]) return; q('#qmsg').append(h('p', { class: 'alert err' }, id + ' · ' + file.name + ': ' + (e.message || 'No pude analizarlo.'))); idle(); }
  }
  btn.onclick = () => inp.click(); inp.onchange = () => { fill([...inp.files], id); inp.value = ''; };
  btn.addEventListener('dragover', () => btn.classList.add('over'));
  btn.addEventListener('dragleave', () => btn.classList.remove('over'));
  btn.addEventListener('drop', e => { e.stopPropagation(); btn.classList.remove('over'); fill([...e.dataTransfer.files], id); });
  loaders[id] = load;
  idle(); boxes[id] = h('div', { class: 'qslot' }, btn, inp, clear); return boxes[id];
}
function drop(id) { if (slots[id]) { URL.revokeObjectURL(slots[id].url); slots[id] = null; } }

function player(m) {
  if (m.kind === 'image') return h('img', { src: m.url, alt: m.file.name });
  return h(m.kind, { src: m.url, controls: true, preload: 'metadata', playsInline: true });
}
function wipeView(A, B) {
  const mk = m => { const e = player(m); if (m.kind === 'video') { e.controls = false; e.muted = true; e.preload = 'auto'; e.addEventListener('loadedmetadata', () => { e.currentTime = 0.01; }, { once: true }); } return e; };
  const a = mk(A), b = mk(B), top = h('div', { class: 'qtop' }, a), line = h('i', { class: 'qline' });
  const inner = h('div', { class: 'qinner' }, b, top, line), stage = h('div', { class: 'qstage' }, inner);
  stage.style.aspectRatio = A.w + ' / ' + A.h;
  const pos = { v: 50 };   // posición del divisor, en % de la parte visible del recuadro
  const zoom = h('select', { 'aria-label': 'Zoom', onchange: () => { inner.style.width = inner.style.height = zoom.value * 100 + '%'; set(); } }, [1, 2, 4, 8].map(z => h('option', { value: z, text: 'Zoom ' + z + '×' })));
  const set = () => {
    const z = +zoom.value, w = stage.clientWidth || 1, edge = Math.max(0, Math.min(100, (stage.scrollLeft / w + pos.v / 100) / z * 100));
    top.style.clipPath = `inset(0 ${100 - edge}% 0 0)`; line.style.left = edge + '%';
    line.style.setProperty('--ky', (stage.scrollTop + stage.clientHeight / 2) + 'px'); line.style.setProperty('--kt', pos.v > 90 ? '-100%' : pos.v < 10 ? '0%' : '-50%');
    line.setAttribute('aria-valuenow', String(Math.round(pos.v)));
  };
  Object.entries({ role: 'slider', tabindex: '0', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': 'Divisor entre A y B: arrástralo o usa las flechas' }).forEach(([k, v]) => line.setAttribute(k, v));
  const drag = e => { const r = stage.getBoundingClientRect(); pos.v = Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100)); set(); };
  line.addEventListener('pointerdown', e => { e.preventDefault(); line.setPointerCapture(e.pointerId); line.onpointermove = drag; });
  for (const ev of ['pointerup', 'pointercancel']) line.addEventListener(ev, () => { line.onpointermove = null; });
  line.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); pos.v = Math.max(0, Math.min(100, pos.v + (e.key === 'ArrowLeft' ? -2 : 2))); set(); } });
  stage.onscroll = set; new ResizeObserver(set).observe(stage); set();   // se recalcula al tener tamaño real (antes quedaba a la izquierda)
  const box = h('div', { class: 'tpanel' }, h('h2', { text: 'Comparador visual' }), h('p', { class: 'help', text: 'A se ve a la izquierda del divisor y B a la derecha. Arrastra el divisor sobre la imagen. Con zoom, desplaza la imagen para revisar detalles.' }), stage, h('div', { class: 'trow' }, zoom));
  if (A.kind === 'video') {
    const time = h('input', { type: 'range', min: 0, max: Math.min(A.secs, B.secs), step: .01, value: 0, 'aria-label': 'Momento del video' });
    const stop = () => { a.pause(); b.pause(); play.textContent = 'Reproducir ambos'; };
    const play = h('button', { type: 'button', class: 'btn', onclick: () => { if (!a.paused) return stop(); b.currentTime = a.currentTime; a.play(); b.play(); play.textContent = 'Pausar'; } }, 'Reproducir ambos');
    time.oninput = () => { stop(); a.currentTime = b.currentTime = +time.value; };
    a.ontimeupdate = () => { time.value = a.currentTime; if (!a.paused && Math.abs(a.currentTime - b.currentTime) > .15) b.currentTime = a.currentTime; };
    a.onended = stop;
    box.append(h('p', { class: 'help', text: 'Momento del video' }), time, h('div', { class: 'trow' }, play));
  }
  return box;
}
let drawTurn = 0;
async function draw() {
  const turn = ++drawTurn, { A, B } = slots, list = [A, B].filter(Boolean);
  results.querySelectorAll('video,audio').forEach(m => m.pause());
  results.replaceChildren(); if (!list.length) return;
  const two = list.length === 2, kids = [];
  kids.push(h('div', { class: 'qprev' + (two ? ' two' : '') }, ['A', 'B'].filter(k => slots[k]).map(k => h('figure', null, player(slots[k]), h('figcaption', { text: k + ' · ' + slots[k].file.name })))));
  const keys = [];
  for (const m of list) for (const r of m.rows) if (!keys.some(k => k.key === r.key)) keys.push(r);
  const wins = { A: 0, B: 0 }, tbl = h('table', { class: 'qtable' });
  tbl.append(h('thead', null, h('tr', null, h('th', { text: 'Medida' }), two ? [h('th', { text: 'A' }), h('th', { text: 'B' })] : h('th', { text: 'Resultado' }))));
  const tb = h('tbody'); tbl.append(tb);
  for (const sec of ['Archivo', 'Video', 'Imagen', 'Audio']) {
    const rs = keys.filter(k => k.sec === sec); if (!rs.length) continue;
    tb.append(h('tr', { class: 'qsec' }, h('th', { colSpan: two ? 3 : 2, text: sec })));
    for (const k of rs) {
      const cells = list.map(m => m.rows.find(r => r.key === k.key));
      let win = -1;
      if (two && A.kind === B.kind && k.better && cells[0] && cells[1]) { const [x, y] = [cells[0].v, cells[1].v]; if (Math.abs(x - y) > Math.max(Math.abs(x), Math.abs(y)) * (k.key === 'cut' ? .2 : .03) && !((k.key === 'lo' || k.key === 'hi') && Math.abs(x - y) < .5)) { win = (x - y) * k.better > 0 ? 0 : 1; wins[win ? 'B' : 'A']++; } }
      tb.append(h('tr', null, h('th', { scope: 'row', text: k.label }), cells.map((c, i) => h('td', { class: win === i ? 'win' : '' }, c ? c.text : '—', win === i ? h('span', { class: 'qbadge', text: 'mejor' }) : null))));
    }
  }
  if (two) {
    const s = h('div', { class: 'note info' });
    if (A.kind !== B.kind) s.textContent = 'A y B son de tipos distintos: muestro sus datos sin elegir ganador.';
    else s.textContent = `Medidas a favor: A ${wins.A} · B ${wins.B}. No todas pesan igual: es una guía, no un veredicto. Mira también el comparador y escucha ambos.`;
    kids.push(s);
  }
  const simBox = h('div'); kids.push(simBox, h('div', { class: 'qscroll' }, tbl));
  for (const [k, m] of Object.entries(slots)) if (m) for (const n of m.notes) kids.push(h('p', { class: 'note warn', text: (two ? k + ': ' : '') + n }));
  if (two && A.kind === B.kind && A.kind !== 'audio' && (A.kind === 'image' || (A.playable && B.playable))) kids.push(wipeView(A, B));
  results.append(...kids);
  if (two) {
    simBox.replaceChildren(h('p', { class: 'note info', text: 'Calculando qué tanto se parecen…' }));
    let s; try { s = await compare(A, B); } catch (e) { console.error(e); s = { why: 'No pude comparar los cuadros.' }; }
    if (turn !== drawTurn) return;
    simBox.replaceChildren(); if (!s) return;
    simBox.append(h('p', { class: 'note info', text: s.why || `Parecido visual entre A y B: SSIM ${num(s.ssim, 4)} (1 = idénticos) · PSNR ${isFinite(s.psnr) ? num(s.psnr, 1) + ' dB' : 'infinito (sin diferencias)'}. Comparados a ${s.w} × ${s.h} px${A.kind === 'video' ? ', en 5 momentos' : ''}. Solo tiene sentido si son versiones del mismo contenido; no dice cuál es mejor.` }));
    if (s.note) simBox.append(h('p', { class: 'note info', text: s.note }));
  }
}
q('#qslots').append(makeSlot('A'), makeSlot('B'));
})();
