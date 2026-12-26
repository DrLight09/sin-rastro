/* Barra de reproducción propia. La nativa de Android se medía sola y cambiaba de tamaño al cargar;
   esta tiene su tamaño definitivo desde el primer instante y toma la duración del análisis, sin esperar al video. */
import { h } from '../../../shared/dom.js';
import * as fmt from '../../../shared/format.js';

const SPEEDS = [1, 1.5, 2, .5];

export function createTransport(fullscreenTarget) {
  let media = null, total = 0, off = null, dragging = false, frame = 0;
  const btn = (cls, label, onclick, text = '') => h('button', { type: 'button', class: 'vz-tbtn ' + cls, 'aria-label': label, title: label, text, onclick });
  const toggle = () => { if (!media) return; if (media.paused) media.play().catch(() => {}); else media.pause(); };
  const play = btn('vz-play', 'Reproducir', toggle);
  const now = h('span', { class: 'vz-time' }), end = h('span', { class: 'vz-time' });
  const seek = h('input', { type: 'range', class: 'vz-seek', min: 0, max: 1, step: 'any', value: 0, 'aria-label': 'Instante' });
  const mute = btn('vz-mute', 'Silenciar', () => { if (media) media.muted = !media.muted; });
  const speed = btn('vz-speed', 'Velocidad', () => { if (media) media.playbackRate = SPEEDS[(SPEEDS.indexOf(media.playbackRate) + 1) % SPEEDS.length]; }, '1×');
  /* dentro del APK la pantalla completa del WebView no está disponible */
  const full = document.fullscreenEnabled && !window.Visor?.native
    ? btn('vz-fs', 'Pantalla completa', () => (document.fullscreenElement ? document.exitFullscreen() : fullscreenTarget.requestFullscreen().catch(() => {})), '⛶') : null;
  const root = h('div', { class: 'vz-transport', hidden: true }, h('div', { class: 'vz-seekrow' }, now, seek, end), h('div', { class: 'vz-btnrow' }, play, mute, speed, full));

  const length = () => total || (Number.isFinite(media?.duration) ? media.duration : 0);
  const clock = t => fmt.duration(Math.floor(t), 'auto');
  function paint() {
    if (!media) return;
    const d = length(), t = media.currentTime || 0;
    seek.max = d || 1;
    if (!dragging) seek.value = t;
    seek.style.setProperty('--done', (d ? (+seek.value / d) * 100 : 0) + '%');
    now.textContent = clock(dragging ? +seek.value : t);
    end.textContent = d ? clock(d) : '–:––';
    play.classList.toggle('playing', !media.paused);
    play.setAttribute('aria-label', media.paused ? 'Reproducir' : 'Pausa');
    mute.classList.toggle('muted', media.muted);
    mute.setAttribute('aria-label', media.muted ? 'Activar sonido' : 'Silenciar');
    speed.textContent = media.playbackRate.toLocaleString('es-CO') + '×';
  }
  const loop = () => { paint(); frame = media && !media.paused ? requestAnimationFrame(loop) : 0; };

  seek.addEventListener('input', () => { dragging = true; if (media) media.currentTime = +seek.value; paint(); });
  for (const ev of ['change', 'pointerup', 'pointercancel']) seek.addEventListener(ev, () => { dragging = false; });

  return {
    root, toggle,
    bind(el, duration) {
      off?.abort(); cancelAnimationFrame(frame);
      media = el; total = duration || 0; dragging = false;
      root.hidden = !el;
      if (!el) return;
      off = new AbortController();
      for (const ev of ['play', 'pause', 'ended', 'timeupdate', 'durationchange', 'volumechange', 'ratechange', 'seeked', 'loadedmetadata'])
        el.addEventListener(ev, () => { cancelAnimationFrame(frame); loop(); }, { signal: off.signal });
      /* el ancho de los tiempos se reserva según la duración: la barra no se mueve al avanzar */
      const chars = clock(total || 0).length;
      now.style.minWidth = end.style.minWidth = Math.max(4, chars) + 'ch';
      loop();
    },
  };
}
