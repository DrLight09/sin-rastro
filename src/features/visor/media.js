/* Reserva de reproductores: los últimos 4 archivos vistos siguen cargados (es el máximo que se compara),
   para volver a ellos sin releerlos. Más retendría decodificadores y memoria del teléfono. */
import { h } from '../../shared/dom.js';

const LIMIT = 4, pool = new Map();
/* Sin «poster», Android pinta un círculo con un triángulo estirado sobre el video */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAAAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';

/* el primer cuadro a buena resolución sustituye a la miniatura */
function sharpen(v) {
  if (!v.videoWidth) return;
  const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
  const c = h('canvas', { width: Math.round(v.videoWidth * k), height: Math.round(v.videoHeight * k) });
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  v.poster = c.toDataURL('image/jpeg', .85);
}
function drop(it) {
  const { el, url } = pool.get(it);
  pool.delete(it);
  if (el.currentTime) it.at = el.currentTime;   // si hay que volver a cargarlo, sigue donde iba
  if (el.pause) { el.pause(); el.removeAttribute('src'); el.load(); }
  el.remove();
  URL.revokeObjectURL(url);
}
export function acquire(it) {
  if (pool.get(it)?.el.error) drop(it);   // si falló, se vuelve a intentar
  let entry = pool.get(it);
  if (entry) pool.delete(it);
  else {
    const url = URL.createObjectURL(it.file);
    const el = h(!it.timed && !it.video ? 'img' : it.audio ? 'audio' : 'video', { preload: 'auto', playsInline: true });
    if (el.tagName === 'VIDEO') {
      el.poster = it.thumb || BLANK;
      el.addEventListener('loadeddata', () => { if (!el.currentTime) sharpen(el); }, { once: true });
    } else if (el.tagName === 'IMG') { el.alt = it.file.name; el.draggable = false; }
    if (el.play) watch(el);
    el.src = url;
    if (el.play && it.at) el.addEventListener('loadedmetadata', () => { el.currentTime = it.at; }, { once: true });
    entry = { el, url };
  }
  pool.set(it, entry);
  while (pool.size > LIMIT) drop(pool.keys().next().value);
  return entry;
}
const playing = new Set();
export const isPlaying = () => playing.size > 0;
function watch(el) {
  const update = () => { if (el.paused) playing.delete(el); else playing.add(el); window.Visor.awake('video', playing.size > 0); };
  for (const type of ['play', 'pause', 'ended', 'emptied']) el.addEventListener(type, update);
}
/* deja de mostrarse, pero sigue cargado */
export function park(el) {
  if (el.pause) { el.pause(); el.playbackRate = 1; }
  el.remove();
}
/* suelta lo que ya no está en la biblioteca */
export function keepMedia(items) {
  const here = new Set(items);
  for (const it of [...pool.keys()]) if (!here.has(it)) drop(it);
}
export function clearMedia() { for (const it of [...pool.keys()]) drop(it); }
