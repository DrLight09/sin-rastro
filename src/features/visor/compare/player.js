/* Un solo reproductor para todos los videos comparados: mismo instante, desfase y sonido en cualquier modo.
   En pausa, «t» es la única verdad: cada video busca el cuadro que se ve en t + desfase, y la pantalla
   se repinta una sola vez, cuando todos llegaron. */
import { range, localTime, covers, correction, frameIndex, frameCenter } from './sync-math.js';
import { seekTo } from '../analysis/probe.js';

export function createPlayer(items, media, onTick, offsets = items.map(() => 0), { frames = [], onSettled = () => {} } = {}) {
  let waited = 0, t = 0, playing = false, frame = 0, previous = 0, audible = -1, placing = false, wanted = false, dead = false;
  const videos = () => items.map((it, k) => [it, media[k], k]).filter(([it]) => it.timed);
  const start = () => range(items, offsets)[0], end = () => range(items, offsets)[1];
  const fit = v => Math.max(start(), Math.min(v, end()));
  const local = k => t + offsets[k];

  function aim([it, v, k]) {
    const times = frames[k];
    if (!times) return localTime(it, offsets[k], t);
    const i = frameIndex(times, Math.max(0, local(k)));
    if (!v.seeking && v.currentTime > 0 && frameIndex(times, v.currentTime) === i) return v.currentTime;   // ya lo muestra
    return Math.min(frameCenter(times, i, it.duration), it.duration - .001);
  }
  /* las búsquedas van de una en una para todos: si llegan más pedidos, solo cuenta el último */
  async function place() {
    wanted = true;
    if (placing) return;
    placing = true;
    while (wanted && !playing && !dead) {
      wanted = false;
      await Promise.all(videos().filter(([, v]) => !v.error && v.readyState).map(x => seekTo(x[1], aim(x)).catch(() => {})));
      if (!playing && !dead) onSettled();
    }
    placing = false;
  }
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
      if (v.paused) { if (Math.abs(v.currentTime - local(k)) > .15) v.currentTime = local(k); v.play().catch(() => {}); continue; }
      if (k === master) { v.playbackRate = 1; continue; }
      const fix = correction(v.currentTime - local(k));
      if (fix.seek && !v.seeking) v.currentTime = local(k);
      v.playbackRate = fix.rate;
    }
    if (t >= end() - .05) { t = end(); pause(); return; }
    onTick();
    frame = requestAnimationFrame(loop);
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
    for (const [it, v, k] of videos()) v.currentTime = localTime(it, offsets[k], t);
    for (const [it, v, k] of videos()) if (covers(it, offsets[k], t)) v.play().catch(() => {});
    frame = requestAnimationFrame(loop);
    onTick();
  }
  /* un paso = un cuadro del video con más cuadros; los demás muestran el que corresponde a ese instante */
  function step(dir) {
    pause();
    let ref = -1, rate = 0;
    frames.forEach((times, k) => { if (times && times.length / items[k].duration > rate) { rate = times.length / items[k].duration; ref = k; } });
    if (ref < 0) t = fit(t + dir / (Math.max(0, ...items.map(i => i.fps || 0)) || 30));
    else {
      const times = frames[ref], i = Math.max(0, Math.min(times.length - 1, frameIndex(times, local(ref)) + dir));
      t = fit(frameCenter(times, i, items[ref].duration) - offsets[ref]);
    }
    place(); onTick();
  }
  return {
    offsets, play, pause, step,
    destroy() { pause(); dead = true; },
    get time() { return t; },
    get playing() { return playing; },
    get busy() { return playing || placing; },
    get audible() { return audible; },
    get duration() { return end(); },
    get start() { return start(); },
    toggle: () => playing ? pause() : play(),
    seek(value) { t = fit(value); place(); onTick(); },
    setOffset(k, value) { offsets[k] = value; t = fit(t); place(); onTick(); },
    /* los fotogramas llegan después de abrir: se recoloca con la precisión nueva */
    refresh() { place(); onTick(); },
    listen(k) { audible = k; media.forEach((m, i) => { if (items[i].timed) { m.muted = i !== k; m.volume = 1; } }); },
  };
}
