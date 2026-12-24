/* Todas las medidas de un archivo (imagen, video o audio). Devuelve { kind, rows, notes }. */
/* global isMp4, fourcc: del motor de metadatos */
import { num, kbps, hz, row } from './text.js';
import { pixelStats, jpegQuality, resName, aspect, visualRows } from './image.js';
import { mp4Tracks } from './mp4.js';
import { audioStats, audioRows, chName } from './audio.js';
import { waitFor } from '../probe.js';
import { duration as fmtDur, size as fmtSize } from '../../../../shared/format.js';

const MAX_AUDIO = 300 * 1048576, MAX_IMG_PX = 100e6;
const IMG_EXT = /^(jpe?g|png|webp|gif|bmp|avif|heic|heif|tiff?|svg)$/, AUD_EXT = /^(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba|amr)$/;

async function seek(v, t) {
  if (Math.abs(v.currentTime - t) < .001 && v.readyState >= 2) return;
  const done = waitFor(v, 'seeked');
  v.currentTime = t;
  await done;
}
async function openVideo(url) {
  const v = Object.assign(document.createElement('video'), { muted: true, preload: 'auto', playsInline: true });
  const ready = waitFor(v, 'loadedmetadata');
  v.src = url;
  await ready;
  if (!Number.isFinite(v.duration)) {   // grabaciones sin duración en la cabecera
    const known = waitFor(v, 'durationchange');
    v.currentTime = 1e9;
    await known.catch(() => {});
    await seek(v, 0).catch(() => {});
  }
  if (v.readyState < 2 && v.videoWidth) await waitFor(v, 'loadeddata').catch(() => {});
  return v;
}

export async function analyze(file, say = () => {}) {
  const ext = (file.name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
  const url = URL.createObjectURL(file), R = [], notes = [], out = { rows: R, notes };
  let media = null;
  try {
    if (!file.size) throw new Error('El archivo está vacío.');
    const head = new Uint8Array(await file.slice(0, 262144).arrayBuffer());
    row(R, 'Archivo', 'size', 'Tamaño', fmtSize(file.size), file.size);
    row(R, 'Archivo', 'fmt', 'Formato', (ext || file.type || '?').toUpperCase());
    if (file.type.startsWith('image/') || IMG_EXT.test(ext)) {
      say('Analizando la imagen…');
      let bm; try { bm = await createImageBitmap(file); } catch (e) { throw new Error('Este navegador no puede abrir esa imagen' + (/hei[cf]|tif/.test(ext) ? ' (HEIC y TIFF casi nunca se abren; conviértela a JPG o PNG).' : '.')); }
      const w = bm.width, h = bm.height; if (w * h > MAX_IMG_PX) throw new Error('La imagen es demasiado grande para analizarla aquí.');
      Object.assign(out, { kind: 'image', w, h, });
      row(R, 'Archivo', 'res', 'Resolución', `${num(w)} × ${num(h)} px · ${resName(w, h)}`, w * h, 1);
      row(R, 'Archivo', 'mp', 'Megapíxeles', num(w * h / 1e6, 2) + ' MP');
      row(R, 'Archivo', 'ar', 'Proporción', aspect(w, h));
      row(R, 'Archivo', 'bpp', 'Bits por píxel', num(file.size * 8 / (w * h), 2));
      if (head[0] === 0xFF && head[1] === 0xD8) { const jq = jpegQuality(head); if (jq) { row(R, 'Archivo', 'jq', 'Calidad JPEG estimada', jq + ' / 100', jq, 1); if (jq < 70) notes.push('Compresión JPEG fuerte: es probable que se vean bloques o halos.'); } }
      if (head[0] === 0x89 && head[1] === 0x50) row(R, 'Archivo', 'depth', 'Profundidad de color', head[24] + ' bits por canal');
      const st = pixelStats(bm, w, h); visualRows(R, st);
      bm.close();
      if (ext === 'gif') notes.push('En GIF u otras imágenes animadas solo se analiza el primer cuadro.');
    } else {
      say('Leyendo el archivo…');
      let tracks = [];
      if (isMp4(head)) tracks = await mp4Tracks(file).catch(() => []);
      const vt = tracks.find(t => t.type === 'vide'), at = tracks.find(t => t.type === 'soun');
      let v = null; try { v = media = await openVideo(url); } catch (e) { if (!vt && !at) throw new Error('No puedo leer este archivo como imagen, video ni audio.'); notes.push('Este navegador no puede reproducir el video (códec ' + ((vt || at).codec) + '): solo muestro los datos del contenedor, sin medir la imagen.'); }
      const w = (v && v.videoWidth) || (vt && vt.w) || 0, h = (v && v.videoHeight) || (vt && vt.h) || 0, video = !!w && !AUD_EXT.test(ext);
      const secs = (v && isFinite(v.duration) && v.duration) || (vt || at || {}).secs || 0;
      Object.assign(out, { kind: video ? 'video' : 'audio', w, h, secs, playable: !!v });
      if (secs) { row(R, 'Archivo', 'dur', 'Duración', fmtDur(secs), secs); row(R, 'Archivo', 'rate', 'Tasa de bits total', kbps(file.size * 8 / secs), file.size * 8 / secs); }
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
  } finally {
    if (media) { media.removeAttribute('src'); media.load(); }
    URL.revokeObjectURL(url);
  }
}
