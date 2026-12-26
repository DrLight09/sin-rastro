/* Barra de reproducción propia. La nativa de Android se medía sola y cambiaba de tamaño al cargar;
   esta tiene su tamaño definitivo desde el primer instante y toma la duración del análisis, sin esperar al video. */
import { h, icon, mount as put } from '../../../shared/dom.js';
import { hasAudio } from '../analysis/tracks.js';
import * as fmt from '../../../shared/format.js';

const SPEEDS = [1, 1.5, 2, .5];

export function createTransport(fullscreenTarget) {
  let media = null, total = 0, off = null, dragging = false, frame = 0;
  let quiet = false, audio = null;   // audio: true, false o null (todavía no se sabe)
  /* cada botón cambia de icono solo cuando cambia su estado: la barra se repinta en cada cuadro */
  const glyph = (node, name, label) => {
    if (node.dataset.icon === name) return;
    node.dataset.icon = name; put(node, icon(name)); node.setAttribute('aria-label', label); node.title = label;
  };
  /* volumen 0 en vez de «muted»: la salida de audio sigue abierta y el video no da el tirón al reconfigurarla */
  const sound = () => { if (media) { media.muted = false; media.volume = quiet ? 0 : 1; } };
  const btn = (cls, label, onclick, text = '') => h('button', { type: 'button', class: 'vz-tbtn ' + cls, 'aria-label': label, title: label, text, onclick });
  const toggle = () => { if (!media) return; if (media.paused) media.play().catch(() => {}); else media.pause(); };
  const play = btn('vz-play', 'Reproducir', toggle);
  const now = h('span', { class: 'vz-time' }), end = h('span', { class: 'vz-time' });
  const seek = h('input', { type: 'range', class: 'vz-seek', min: 0, max: 1, step: 'any', value: 0, 'aria-label': 'Instante' });
  const mute = btn('vz-mute', 'Silenciar', () => { quiet = !quiet; sound(); paint(); });
  const speed = btn('vz-speed', 'Velocidad', () => { if (media) media.playbackRate = SPEEDS[(SPEEDS.indexOf(media.playbackRate) + 1) % SPEEDS.length]; }, '1×');
  /* dentro del APK la pantalla completa del WebView no está disponible */
  const full = document.fullscreenEnabled && !window.Visor?.native
    ? btn('vz-fs', 'Pantalla completa', () => (document.fullscreenElement ? document.exitFullscreen() : fullscreenTarget.requestFullscreen().catch(() => {}))) : null;
  if (full) glyph(full, 'expand', 'Pantalla completa');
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
    glyph(play, media.paused ? 'play' : 'pause', media.paused ? 'Reproducir' : 'Pausa');
    mute.disabled = audio !== true;
    glyph(mute, quiet || audio === false ? 'muted' : 'volume', audio === false ? 'Este archivo no tiene sonido' : quiet ? 'Activar sonido' : 'Silenciar');
    speed.textContent = media.playbackRate.toLocaleString('es-CO') + '×';
  }
  const loop = () => { paint(); frame = media && !media.paused ? requestAnimationFrame(loop) : 0; };

  seek.addEventListener('input', () => { dragging = true; if (media) media.currentTime = +seek.value; paint(); });
  for (const ev of ['change', 'pointerup', 'pointercancel']) seek.addEventListener(ev, () => { dragging = false; });

  return {
    root, toggle,
    bind(el, duration, file) {
      off?.abort(); cancelAnimationFrame(frame);
      media = el; total = duration || 0; dragging = false; audio = null;
      root.hidden = !el;
      if (!el) return;
      off = new AbortController();
      sound();
      hasAudio(file).then(found => {
        if (media !== el) return;
        /* formato que no se puede leer (p. ej. AVI): se deja usar el control */
        audio = found ?? true; paint();
      });
      for (const ev of ['play', 'pause', 'ended', 'timeupdate', 'durationchange', 'volumechange', 'ratechange', 'seeked', 'loadedmetadata'])
        el.addEventListener(ev, () => { cancelAnimationFrame(frame); loop(); }, { signal: off.signal });
      /* el ancho de los tiempos se reserva según la duración: la barra no se mueve al avanzar */
      const chars = clock(total || 0).length;
      now.style.minWidth = end.style.minWidth = Math.max(4, chars) + 'ch';
      loop();
    },
  };
}
