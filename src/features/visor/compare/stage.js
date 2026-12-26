/* El escenario: los mismos elementos de imagen/video en los tres modos; solo cambia cómo se colocan. */
import { h } from '../../../shared/dom.js';

import { acquire, park } from '../media.js';
import { createScreen } from './screen.js';

export const letter = k => String.fromCharCode(65 + k);

export function createStage(items, sync) {
  const held = items.map(acquire), media = held.map(x => x.el), gone = new AbortController();
  /* el comparador empieza en cero; al salir se devuelve cada video adonde iba en el visor */
  const times = media.map(m => m.currentTime || 0);
  for (const m of media) { m.className = ''; m.onclick = null; if (m.play) { m.muted = true; m.controls = false; if (m.currentTime) m.currentTime = 0; } }
  const layers = media.map((m, k) => {
    const layer = h('div', { class: 'cmpv-layer' }, m, h('span', { class: 'cmpv-tag', text: `${letter(k)} · ${items[k].file.name}` }));
    if (items[k].audio) layer.append(h('p', { class: 'cmpv-fail', text: '♪ Audio: elige su sonido abajo para escucharlo.' }));
    m.addEventListener('error', () => { if (m.getAttribute('src')) layer.append(h('p', { class: 'cmpv-fail', text: 'No se puede mostrar este archivo aquí.' })); }, { signal: gone.signal });
    return layer;
  });
  const handle = h('div', { class: 'cmpv-handle', role: 'slider', tabindex: '0', 'aria-label': 'Divisor de la cortina', 'aria-valuemin': '0', 'aria-valuemax': '100' });
  const root = h('div', { class: 'cmpv-stage' }, layers, handle);

  const view = { mode: 'side', a: 0, b: 1, held: false, split: 50, zoom: 1, x: 50, y: 50 };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function paint() {
    root.dataset.mode = view.mode;
    root.classList.toggle('portrait', items.every(i => i.h > i.w));
    root.classList.toggle('zoomed', view.zoom > 1);
    layers.forEach((layer, k) => {
      const top = view.mode === 'flip' && view.held ? view.b : view.a;
      /* nunca «display: none»: el video perdería su superficie y parpadearía al volver */
      layer.classList.toggle('cmpv-off', view.mode === 'flip' ? k !== top : view.mode === 'curtain' || view.mode === 'diff' ? k !== view.a && k !== view.b : false);
      layer.classList.toggle('cmpv-over', (view.mode === 'curtain' || view.mode === 'diff') && k === view.b);
    });
    handle.hidden = view.mode !== 'curtain';
    handle.setAttribute('aria-valuenow', String(Math.round(view.split)));
    root.style.setProperty('--split', view.split + '%');
    root.style.setProperty('--zoom', view.zoom);
    root.style.setProperty('--ox', view.x + '%');
    root.style.setProperty('--oy', view.y + '%');
    root.style.setProperty('--cols', items.length > 2 ? 2 : items.length);
  }
  const screen = createScreen(items, media, view, { ...sync, tiles: () => layers });
  root.prepend(screen.canvas);
  const set = changes => { Object.assign(view, changes); paint(); screen.update(); };

  /* arrastrar: en cortina mueve el divisor; con zoom desplaza; en «alternar», mantener pulsado enseña B */
  let drag = null;
  root.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    const divider = view.mode === 'curtain' && (view.zoom === 1 || e.target === handle);
    drag = { divider, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY };
    root.setPointerCapture(e.pointerId);
    if (divider) move(e);
  });
  function move(e) {
    if (!drag) return;
    const r = root.getBoundingClientRect();
    if (drag.divider) return set({ split: clamp((e.clientX - r.left) / r.width * 100, 0, 100) });
    if (view.zoom > 1) {
      const k = 100 / (view.zoom - 1);
      set({ x: clamp(view.x - (e.clientX - drag.x) / r.width * k, 0, 100), y: clamp(view.y - (e.clientY - drag.y) / r.height * k, 0, 100) });
      drag.x = e.clientX; drag.y = e.clientY;
    }
  }
  const release = e => {
    const tap = e.type === 'pointerup' && drag && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 10;
    drag = null;
    if (tap && view.mode === 'flip') set({ held: !view.held });
  };
  /* sin menú de «descargar video» al dejar el dedo */
  root.addEventListener('contextmenu', e => e.preventDefault());
  root.addEventListener('pointermove', move);
  root.addEventListener('pointerup', release);
  root.addEventListener('pointercancel', release);
  root.addEventListener('wheel', e => { e.preventDefault(); api.onZoom(clamp(view.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 1, 8)); }, { passive: false });
  handle.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault(); e.stopPropagation();
    set({ split: clamp(view.split + (e.key === 'ArrowLeft' ? -2 : 2), 0, 100) });
  });

  const api = {
    root, media, view, set, screen, urls: held.map(x => x.url),
    onZoom: z => set({ zoom: z }),
    destroy() {
      gone.abort(); screen.destroy();
      media.forEach((m, k) => { if (m.play && Math.abs(m.currentTime - times[k]) > .01) m.currentTime = times[k]; park(m); });
    },
  };
  paint();
  return api;
}
