/* Cortina, Alternar y Diferencia se dibujan en un solo lienzo: los dos cuadros aparecen en el mismo
   repintado, y mover el divisor o cambiar de archivo no toca los reproductores.
   En pausa se dibuja solo cuando todos terminaron de buscar. Al reproducir, cada cuadro se guarda con su
   instante y se muestra la pareja que corresponde al mismo momento, aunque un decodificador vaya detrás. */
import { h } from '../../../shared/dom.js';
import { atTime } from './sync-math.js';

/* cuadros recientes por video: 0,4 s, más que la diferencia a partir de la cual el reproductor salta (0,3 s) */
const KEEP_S = .4, KEEP_MAX = 24;

export function createScreen(items, media, view, { offsets, playing }) {
  const canvas = h('canvas', { class: 'cmpv-screen', 'aria-hidden': 'true' }), ctx = canvas.getContext('2d');
  const gone = new AbortController(), shown = [], stills = [], rings = items.map(() => []), handles = [];
  let dpr = 1, queued = 0;

  const isVideo = k => items[k].video;
  const size = m => [m.videoWidth || m.naturalWidth || 0, m.videoHeight || m.naturalHeight || 0];
  const active = () => view.mode !== 'side';
  const used = () => view.mode === 'side' ? [] : [view.a, view.b];
  /* «listo»: no está buscando y tiene cuadro; lo que no se puede mostrar no retiene a los demás */
  const ready = k => !isVideo(k) || media[k].error || (!media[k].seeking && media[k].readyState >= 2);

  function capture(k, slot, max) {
    const [w, ht] = size(media[k]);
    if (!w) return null;
    const s = Math.min(1, max / Math.max(w, ht));
    const c = slot.c || (slot.c = document.createElement('canvas'));
    const cw = Math.round(w * s), ch = Math.round(ht * s);
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    c.getContext('2d').drawImage(media[k], 0, 0, cw, ch);
    return c;
  }
  /* foto fija de la pareja: todo o nada */
  function present() {
    if (!active() || playing() || !used().every(ready)) return;
    for (const k of used()) {
      if (!isVideo(k)) continue;
      shown[k] = capture(k, stills[k] ||= {}, 1920) || shown[k];
      rings[k].length = 0;
    }
    draw();
  }
  function compose() {
    queued = 0;
    const vids = used().filter(isVideo);
    /* no se avanza un lado solo: hasta que todos los que se reproducen entreguen su primer cuadro, se espera */
    if (vids.some(k => !media[k].paused && !media[k].error && !rings[k].length)) return;
    const live = vids.filter(k => rings[k].length);
    if (!live.length) return;
    const moving = live.filter(k => !media[k].paused);
    const t = Math.min(...(moving.length ? moving : live).map(k => rings[k][rings[k].length - 1].t));
    /* si un lado ya no guarda ese instante, se mantiene la última pareja buena en vez de mezclar */
    if (live.some(k => rings[k][0].t > t + .004)) return;
    for (const k of live) shown[k] = atTime(rings[k], t).c;
    draw();
  }
  function frame(k, mediaTime) {
    if (!playing()) return present();
    if (!used().includes(k)) return;
    const ring = rings[k], t = mediaTime - offsets[k];
    const slot = ring.length && (ring.length >= KEEP_MAX || ring[0].t < t - KEEP_S) ? ring.shift() : {};
    if (!capture(k, slot, Math.min(800, Math.max(canvas.width, canvas.height) || 800))) return;
    slot.t = t;
    if (ring.length && slot.t < ring[ring.length - 1].t) ring.length = 0;   // se saltó hacia atrás
    ring.push(slot);
    queued ||= requestAnimationFrame(compose);
  }
  media.forEach((m, k) => {
    for (const ev of ['loadeddata', 'load', 'seeked']) m.addEventListener(ev, present, { signal: gone.signal });
    if (!isVideo(k) || !m.requestVideoFrameCallback) return;
    const next = () => { handles[k] = m.requestVideoFrameCallback((_, meta) => { if (gone.signal.aborted) return; frame(k, meta.mediaTime); next(); }); };
    next();
  });

  function draw() {
    const W = canvas.width, H = canvas.height;
    if (!active() || !W || !H) return;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    const paint = k => {
      const src = isVideo(k) ? shown[k] : media[k];
      const [w, ht] = src ? (isVideo(k) ? [src.width, src.height] : size(src)) : [0, 0];
      if (!w) return;
      const s = Math.min(W / w, H / ht), ox = view.x / 100 * W, oy = view.y / 100 * H;
      ctx.save();
      ctx.translate(ox, oy); ctx.scale(view.zoom, view.zoom); ctx.translate(-ox, -oy);
      ctx.drawImage(src, (W - w * s) / 2, (H - ht * s) / 2, w * s, ht * s);
      ctx.restore();
    };
    if (view.mode === 'flip') return paint(view.held ? view.b : view.a);
    paint(view.a);
    ctx.save();
    if (view.mode === 'curtain') {
      const x = Math.round(view.split / 100 * W);
      ctx.beginPath(); ctx.rect(x, 0, W - x, H); ctx.clip();
      ctx.fillRect(x, 0, W - x, H);
    } else ctx.globalCompositeOperation = 'difference';
    paint(view.b);
    ctx.restore();
  }
  const fit = () => {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(r.width * dpr), ht = Math.round(r.height * dpr);
    if (canvas.width !== w || canvas.height !== ht) { canvas.width = w; canvas.height = ht; draw(); }   // se redibuja en el mismo cuadro
  };
  const sizes = new ResizeObserver(fit);
  sizes.observe(canvas);

  return {
    canvas,
    /* tras cambiar modo, pareja, divisor o zoom */
    update() {
      if (!active()) return;
      fit();
      for (const k of used()) if (isVideo(k) && !shown[k] && ready(k)) shown[k] = capture(k, stills[k] ||= {}, 1920);
      draw();
    },
    refresh() { if (!active()) return; fit(); if (playing()) draw(); else present(); },
    present,
    destroy() {
      gone.abort(); sizes.disconnect(); cancelAnimationFrame(queued);
      media.forEach((m, k) => { if (handles[k]) m.cancelVideoFrameCallback(handles[k]); });
    },
  };
}
