/* Un solo reproductor para todos los videos comparados: mismo instante, desfase y sonido en cualquier modo. */
import { range, localTime, covers, correction } from './sync-math.js';

export function createPlayer(items, media, onTick, offsets = items.map(() => 0)) {
  let waited = 0, t = 0, playing = false, frame = 0, previous = 0, audible = -1;
  const videos = () => items.map((it, k) => [it, media[k], k]).filter(([it]) => it.timed);
  const start = () => range(items, offsets)[0], end = () => range(items, offsets)[1];
  const fit = v => Math.max(start(), Math.min(v, end()));

  /* las búsquedas van a la par: la siguiente sale cuando todos terminaron la anterior (arrastrar no los desfasa) */
  let pending = false;
  const gone = new AbortController();
  function place() {
    const list = videos();
    pending = list.some(([, v]) => v.seeking && !v.error);
    if (!pending) for (const [it, v, k] of list) v.currentTime = localTime(it, offsets[k], t);
  }
  for (const [, v] of videos()) v.addEventListener('seeked', () => { if (pending && !playing) place(); }, { signal: gone.signal });
  function loop(now) {
    if (!playing) return;
    /* si alguno está cargando, el reloj y los demás esperan (máximo 5 s) */
    const active = videos().filter(([it, v, k]) => !v.error && covers(it, offsets[k], t));
    const busy = ([, v]) => v.seeking || v.readyState < 3;
    waited = active.some(busy) ? waited || now : 0;
    if (waited && now - waited < 5000) {
      for (const x of active) if (!busy(x)) x[1].pause();
      previous = now; frame = requestAnimationFrame(loop); return;
    }
    /* manda el video con sonido; si no cubre este instante, el primero que sí; si ninguno, el reloj */
    const lead = audible >= 0 && covers(items[audible], offsets[audible], t) ? audible : items.findIndex((it, k) => covers(it, offsets[k], t));
    const master = lead >= 0 && !media[lead].paused && !media[lead].seeking ? lead : -1;
    t = master >= 0 ? media[master].currentTime - offsets[master] : t + (now - previous) / 1000;
    previous = now;
    for (const [it, v, k] of videos()) {
      if (!covers(it, offsets[k], t)) { if (!v.paused) v.pause(); continue; }
      if (v.paused) { if (Math.abs(v.currentTime - (t + offsets[k])) > .15) v.currentTime = t + offsets[k]; v.play().catch(() => {}); continue; }
      if (k === master) { v.playbackRate = 1; continue; }
      const fix = correction(v.currentTime - (t + offsets[k]));
      if (fix.seek && !v.seeking) v.currentTime = t + offsets[k];
      v.playbackRate = fix.rate;
    }
    if (t >= end() - .05) { pause(); t = end(); }
    onTick();
    if (playing) frame = requestAnimationFrame(loop);
  }
  function pause() {
    const was = playing;
    playing = false;
    cancelAnimationFrame(frame);
    for (const [, v] of videos()) { v.pause(); v.playbackRate = 1; }
    if (was) place();   // cada uno se detuvo en un cuadro distinto: se llevan al mismo instante
    onTick();
  }
  function play() {
    if (!videos().length) return;
    if (t >= end() - .1) t = start();
    t = fit(t);
    playing = true; previous = performance.now();
    pending = false;
    for (const [it, v, k] of videos()) v.currentTime = localTime(it, offsets[k], t);
    for (const [it, v, k] of videos()) if (covers(it, offsets[k], t)) v.play().catch(() => {});
    frame = requestAnimationFrame(loop);
    onTick();
  }
  return {
    offsets, play, pause,
    destroy() { pause(); pending = false; gone.abort(); },
    get time() { return t; },
    get playing() { return playing; },
    get audible() { return audible; },
    get duration() { return end(); },
    get start() { return start(); },
    toggle: () => playing ? pause() : play(),
    seek(value) { t = fit(value); place(); onTick(); },
    setOffset(k, value) { offsets[k] = value; t = fit(t); place(); onTick(); },
    listen(k) { audible = k; media.forEach((m, i) => { if (items[i].timed) m.muted = i !== k; }); },
  };
}
