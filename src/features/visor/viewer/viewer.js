/* Un archivo a pantalla completa, con sus datos al lado (o debajo en el teléfono). */
import { h, icon } from '../../../shared/dom.js';
import * as fmt from '../../../shared/format.js';
import { onSwipe } from '../swipe.js';
import { acquire } from '../media.js';
import { createTransport } from './transport.js';
import { measureFps } from '../analysis/probe.js';
import { removeItems, retry } from '../library.js';
import { measure, qualityTable } from '../quality-view.js';

const wide = () => matchMedia('(min-width: 800px)').matches;

export function createViewer({ onBack, onCompare }) {
  let list = [], at = 0, shown = null, infoOpen = null, source = null;
  const button = (name, label, onclick, cls = '') => h('button', { type: 'button', class: 'vz-dark ' + cls, 'aria-label': label, title: label, onclick }, icon(name));

  const position = h('span', { class: 'vz-pos' }), name = h('span', { class: 'vz-vname' });
  const title = h('p', { class: 'vz-vtitle', 'aria-live': 'polite' }, position, name);
  const stage = h('div', { class: 'vz-stage' });
  const info = h('aside', { class: 'vz-info', 'aria-label': 'Datos del archivo' });
  const prev = button('back', 'Anterior', () => go(at - 1), 'vz-prev');
  const next = button('next', 'Siguiente', () => go(at + 1), 'vz-next');
  const infoBtn = button('info', 'Datos del archivo (I)', () => setInfo(info.hidden));
  const wrap = h('div', { class: 'vz-stagewrap' });
  const transport = createTransport(wrap);
  wrap.append(h('div', { class: 'vz-screen' }, stage, prev, next), transport.root);
  const root = h('section', { class: 'vz-viewer', hidden: true },
    h('header', { class: 'vz-vbar' }, button('back', 'Volver a la galería', onBack), title, infoBtn,
      button('trash', 'Quitar de Mis archivos', () => remove())),
    h('div', { class: 'vz-vmain' }, wrap, info));

  onSwipe(stage, {
    enabled: () => list.length > 1 && !stage.classList.contains('actual'),
    target: () => stage.querySelector(':scope>.vz-on'),
    go: step => {
      go(at + step);
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) stage.querySelector(':scope>.vz-on')?.animate([{ translate: `${step * 35}% 0`, opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: 180, easing: 'ease-out' });
    },
  });
  function setInfo(open) {
    infoOpen = open; info.hidden = !open;
    infoBtn.setAttribute('aria-pressed', String(open));
    if (open) needFps();
  }
  /* medir los cuadros por segundo abre otro decodificador: solo si los datos están a la vista */
  function needFps() {
    const it = list[at];
    if (!it?.video || it.fps != null || it.measuring || info.hidden) return;
    it.measuring = measureFps(it.file).then(f => { it.fps = f; if (list[at] === it && !root.hidden) fill(it); });
  }
  /* los videos no se sacan del escenario: solo se pausan y se ocultan, así vuelven sin recargarse */
  function release() {
    if (!shown) return;
    shown.gone.abort();
    shown.el.pause?.();
    shown.el.classList.remove('vz-on');
    shown = null;
    transport.bind(null);
  }
  const header = () => {
    position.textContent = `${at + 1} de ${list.length}`;
    name.textContent = list[at].file.name;
    prev.hidden = next.hidden = list.length < 2;
  };
  function fill(it) {
    const rows = [
      ['Formato', (it.file.name.split('.').pop() || '?').toUpperCase()],
      ['Resolución', it.w ? `${it.w} × ${it.h}` : '—'],
      ['Tamaño', fmt.size(it.file.size)],
      ...(it.audio ? [['Duración', fmt.duration(it.duration)]] : []),
      ...(it.video ? [['Duración', fmt.duration(it.duration)], ['Datos por segundo', it.duration ? fmt.rate(it.file.size * 8 / it.duration) : '—'], ['Cuadros por segundo', it.fps == null ? 'Calculando…' : it.fps ? it.fps + ' fps' : 'No disponible']] : []),
      ['Modificado', fmt.date(it.file.lastModified)],
    ];
    info.replaceChildren(
      h('h3', { text: fmt.shortName(it.file) }),
      h('dl', {}, rows.map(([k, v]) => h('div', {}, h('dt', { text: k }), h('dd', { text: v })))),
      h('button', { type: 'button', class: 'btn', text: 'Comparar con otro', onclick: () => onCompare(it) }),
      quality(it));
  }
  /* la caja de medidas es propia de cada archivo, para que repintar los datos no la pierda */
  function quality(it) {
    if (it.box) return it.box;
    const out = h('div', {});
    const button = h('button', { type: 'button', class: 'btn', text: 'Medir calidad', onclick: () => it.run() });
    it.run = async () => {
      if (button.disabled) return;
      button.disabled = true;
      const say = text => out.replaceChildren(h('p', { role: 'status', text }));
      say('Midiendo…');
      try { const r = await measure(it, say); out.replaceChildren(qualityTable([r])); button.hidden = true; }
      catch (e) { say(e.message || 'No pude medirlo.'); button.disabled = false; button.textContent = 'Reintentar'; }
    };
    it.box = h('div', { class: 'vz-quality' }, button, out);
    return it.box;
  }
  function go(i) {
    release();
    at = (i + list.length) % list.length;
    const it = list[at];
    /* «unreadable» solo dice que el análisis falló: se intenta mostrar igual, y el aviso sale si de verdad no se puede */
    const { el: media } = acquire(it), gone = new AbortController();
    shown = { el: media, gone };
    const playable = media.tagName !== 'IMG';
    stage.classList.remove('actual');
    for (const el of [...stage.children]) if (el.tagName !== 'VIDEO' && el.tagName !== 'AUDIO') el.remove();
    if (media.parentElement !== stage) stage.append(media);
    media.classList.add('vz-on');
    const fail = () => {
      if (!media.classList.contains('vz-on')) return;
      media.classList.remove('vz-on');
      transport.bind(null);
      stage.append(h('p', { class: 'vz-nopreview', text: 'No se puede mostrar este archivo aquí. Aun así puedes ver sus datos y medir su contenedor.' }));
    };
    media.addEventListener('error', fail, { once: true, signal: gone.signal });
    if (!playable) media.onclick = () => stage.classList.toggle('actual');
    else {
      media.controls = false; media.muted = false;
      transport.bind(media, it.duration);
      media.addEventListener('click', transport.toggle, { signal: gone.signal });
      if (media.tagName === 'AUDIO') stage.append(h('p', { class: 'vz-note', text: '♪' }));
    }
    if (media.error) fail();
    if (it.unreadable) {
      const again = h('button', { type: 'button', class: 'btn', text: 'Reintentar el análisis', onclick: async () => {
        again.disabled = true; again.textContent = 'Analizando…';
        await retry();
        again.textContent = 'Terminado: cierra y vuelve a abrir el archivo';
      } });
      stage.append(h('div', { class: 'vz-again vz-nopreview' }, h('p', { text: 'No pude analizar este archivo la primera vez.' }), again));
    }
    header();
    fill(it);
    /* los vecinos quedan preparados (ya puestos, detrás): deslizar no espera */
    if (list.length > 1) {
      for (const d of [1, -1]) {
        const near = acquire(list[(at + d + list.length) % list.length]).el;
        if (near.tagName === 'VIDEO' && near.parentElement !== stage) { near.controls = false; stage.append(near); }
      }
      acquire(it);
    }
    needFps();
  }
  /* la lista puede crecer o encoger con el visor abierto (análisis en curso, archivos quitados) */
  function update() {
    if (root.hidden || !source) return;
    const it = list[at], fresh = source();
    if (!fresh.length) return;
    const i = fresh.indexOf(it);
    list = fresh;
    if (i < 0) return go(Math.min(at, fresh.length - 1));
    at = i;
    header();
  }
  async function remove() {
    const it = list[at];
    if (!await removeItems([it], '«' + it.file.name + '»')) return;
    list = list.filter(x => x !== it);
    if (list.length) go(at); else onBack();
  }

  return {
    root,
    update,
    open(items, i, options = {}) {
      source = options.source || null; list = items.slice(); root.hidden = false; setInfo(!!options.measure || (infoOpen ?? wide())); go(i);
      if (options.measure) list[at].run();
    },
    pause() { shown?.el.pause?.(); },
    close() { release(); source = null; root.hidden = true; },
    refresh() { if (!root.hidden && list[at]) fill(list[at]); },
    key(e) {
      if (e.target.matches('input,select,textarea,video,audio')) return;
      if (e.key === 'ArrowLeft') go(at - 1);
      else if (e.key === 'ArrowRight') go(at + 1);
      else if (e.key.toLowerCase() === 'i') setInfo(info.hidden);
      else if (e.key === 'Delete') remove();
      else if (e.key === ' ' && shown && shown.el.tagName !== 'IMG' && !e.target.matches('button')) transport.toggle();
      else return;
      e.preventDefault();
    },
  };
}
