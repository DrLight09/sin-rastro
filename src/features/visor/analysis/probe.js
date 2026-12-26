/* Lee un archivo: dimensiones, duración, miniatura y firmas de sus fotogramas. */
import { signatureOf } from './signature.js';

export const VERSION = 7;   // súbela si cambia lo que se guarda de cada archivo
export const isVideoFile = f => /^video\//.test(f.type) || /\.(mp4|m4v|webm|mov|mkv|ogv|avi|3gp|wmv|flv)$/i.test(f.name);
export const isAudioFile = f => /^audio\//.test(f.type) || /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba|amr)$/i.test(f.name);
export const isMediaFile = f => /^(image|video|audio)\//.test(f.type) || isAudioFile(f) || /\.(mkv|mov|m4v|avi|3gp|wmv|flv|avif|heic|heif|tiff?)$/i.test(f.name);

/* ficha vacía; también sirve para lo que este navegador no puede mostrar (se conserva para medir su contenedor) */
export function blank(file) {
  const audio = isAudioFile(file), video = !audio && isVideoFile(file);
  return { video, audio, timed: audio || video, duration: 0, w: 0, h: 0, s: [], e: [], v: VERSION };
}

export const waitFor = (el, ev) => new Promise((ok, no) => {
  const t = setTimeout(() => no(new Error('tiempo agotado')), 10000);
  el.addEventListener(ev, () => { clearTimeout(t); ok(); }, { once: true });
  el.addEventListener('error', () => { clearTimeout(t); no(new Error('no se puede leer')); }, { once: true });
});

/* «seeked» puede llegar antes de que el cuadro nuevo esté pintable: se espera el cuadro, con tope */
export async function seekTo(v, t) {
  if (Math.abs(v.currentTime - t) <= .001) return;
  const frame = v.requestVideoFrameCallback && new Promise(ok => v.requestVideoFrameCallback(() => ok()));
  const seek = waitFor(v, 'seeked');
  v.currentTime = t;
  await seek;
  if (frame) await Promise.race([frame, new Promise(ok => setTimeout(ok, 100))]);
}

function thumbnail(source, w, h) {
  const k = 360 / Math.max(w, h), c = Object.assign(document.createElement('canvas'), { width: Math.max(1, w * k), height: Math.max(1, h * k) });
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', .72);
}

/* Los tiempos son absolutos y salen de una cuadrícula de paso 5·2ⁿ s, así dos videos de distinta duración
   comparten instantes. Además, los primeros 8 s (cada 1 s) y los 6 del final. */
const HEAD = [0, 1, 2, 3, 4, 5, 6, 7];
const gridStep = d => d <= 200 ? 5 : d <= 400 ? 10 : d <= 800 ? 20 : d <= 1600 ? 40 : 80;

async function sampleVideo(el, it, stopped, progress) {
  let done = 0, total = 1;
  const at = async t => {
    if (stopped()) throw new Error('stop');
    await seekTo(el, t);
    progress(Math.min(.99, ++done / total));
    return signatureOf(el);
  };
  const D = it.duration, step = gridStep(D), times = new Set(HEAD.filter(t => t < D - .2));
  for (let t = step; t < D - .2; t += step) times.add(t);
  total = times.size + 6;
  for (const t of [...times].sort((a, b) => a - b)) {
    it.s.push({ t, f: await at(t) });
    if (t <= 1) it.thumb = thumbnail(el, it.w, it.h);
  }
  for (let k = 0; k < 6; k++) {
    let t = D - .5 - k, f = null, tries = 0;
    try { while (t > 1 && !(f = await at(t)) && tries++ < 8) t -= 1; }
    catch (e) { if (e.message === 'stop') throw e; break; }   // si el final no responde, el video se compara con lo ya leído
    it.e.push({ k, t, f });
  }
}

export async function probe(file, stopped, progress = () => {}) {
  const url = URL.createObjectURL(file), it = blank(file), { video, audio } = it;
  let media;
  try {
    if (audio) {
      const el = Object.assign(document.createElement('audio'), { preload: 'metadata' });
      media = el;
      const ready = waitFor(el, 'loadedmetadata');
      el.src = url;
      await ready;
      it.duration = Number.isFinite(el.duration) ? el.duration : 0;
      return it;
    }
    /* las fotos se decodifican fuera del hilo de la pantalla; si el formato no se deja (SVG), sigue el camino de siempre */
    const bitmap = !video && window.createImageBitmap ? await createImageBitmap(file).catch(() => null) : null;
    if (bitmap) {
      it.w = bitmap.width; it.h = bitmap.height;
      it.s.push({ t: 0, f: signatureOf(bitmap) });
      it.thumb = thumbnail(bitmap, it.w, it.h);
      bitmap.close();
      return it;
    }
    const el = video ? Object.assign(document.createElement('video'), { muted: true, preload: 'auto' }) : new Image();
    if (video) media = el;
    const ready = waitFor(el, video ? 'loadeddata' : 'load');
    el.src = url;
    await ready;
    it.w = video ? el.videoWidth : el.naturalWidth;
    it.h = video ? el.videoHeight : el.naturalHeight;
    if (!it.w) throw new Error('sin imagen');
    if (video) {
      it.duration = Number.isFinite(el.duration) ? el.duration : 0;
      await sampleVideo(el, it, stopped, progress);
    } else {
      it.s.push({ t: 0, f: signatureOf(el) });
      it.thumb = thumbnail(el, it.w, it.h);
    }
    return it;
  } finally {
    /* también si falla: un video sin soltar retiene un decodificador y hace fallar a los siguientes */
    if (media) { media.removeAttribute('src'); media.load(); }
    URL.revokeObjectURL(url);
  }
}

/* Cuadros por segundo medidos al reproducir (0 = el navegador no lo permite). */
export async function measureFps(file) {
  const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto' });
  if (!v.requestVideoFrameCallback) return 0;
  const url = URL.createObjectURL(file);
  try {
    v.src = url;
    await waitFor(v, 'loadeddata');
    const times = [];
    await new Promise(done => {
      const t = setTimeout(done, 3000);
      const tick = (_, m) => { times.push(m.mediaTime); if (times.length >= 40) { clearTimeout(t); done(); } else v.requestVideoFrameCallback(tick); };
      v.requestVideoFrameCallback(tick);
      v.play().catch(done);
    });
    v.pause();
    const d = times.slice(1).map((x, i) => x - times[i]).filter(x => x > 0).sort((a, b) => a - b);
    return d.length >= 5 ? Math.round(100 / d[d.length >> 1]) / 100 : 0;
  } catch { return 0; } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
}
