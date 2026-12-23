/* Un archivo a pantalla completa, con sus datos al lado (o debajo en el teléfono). */
import { h, icon } from '../../../shared/dom.js';
import * as fmt from '../../../shared/format.js';
import { measureFps } from '../analysis/probe.js';
import { removeItems } from '../library.js';

const wide = () => matchMedia('(min-width: 800px)').matches;

export function createViewer({ onBack, onCompare }) {
  let list = [], at = 0, url = '', infoOpen = null;
  const button = (name, label, onclick, cls = '') => h('button', { type: 'button', class: 'vz-dark ' + cls, 'aria-label': label, title: label, onclick }, icon(name));

  const title = h('p', { class: 'vz-vtitle' });
  const stage = h('div', { class: 'vz-stage' });
  const info = h('aside', { class: 'vz-info', 'aria-label': 'Datos del archivo' });
  const prev = button('back', 'Anterior', () => go(at - 1), 'vz-prev');
  const next = button('next', 'Siguiente', () => go(at + 1), 'vz-next');
  const infoBtn = button('info', 'Datos del archivo (I)', () => setInfo(info.hidden));
  const root = h('section', { class: 'vz-viewer', hidden: true },
    h('header', { class: 'vz-vbar' }, button('back', 'Volver a la galería', onBack), title, infoBtn,
      button('trash', 'Quitar de Mis archivos', () => remove())),
    h('div', { class: 'vz-vmain' }, h('div', { class: 'vz-stagewrap' }, stage, prev, next), info));

  function setInfo(open) {
    infoOpen = open; info.hidden = !open;
    infoBtn.setAttribute('aria-pressed', String(open));
  }
  function release() {
    const video = stage.querySelector('video');
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); }
    stage.replaceChildren();
    if (url) URL.revokeObjectURL(url);
    url = '';
  }
  function fill(it) {
    const rows = [
      ['Formato', (it.file.name.split('.').pop() || '?').toUpperCase()],
      ['Resolución', `${it.w} × ${it.h}`],
      ['Tamaño', fmt.size(it.file.size)],
      ...(it.video ? [['Duración', fmt.duration(it.duration)], ['Datos por segundo', it.duration ? fmt.rate(it.file.size * 8 / it.duration) : '—'], ['Cuadros por segundo', it.fps == null ? 'Calculando…' : it.fps ? it.fps + ' fps' : 'No disponible']] : []),
      ['Modificado', fmt.date(it.file.lastModified)],
    ];
    info.replaceChildren(
      h('h3', { text: it.file.webkitRelativePath || it.file.name }),
      h('dl', {}, rows.map(([k, v]) => h('div', {}, h('dt', { text: k }), h('dd', { text: v })))),
      h('button', { type: 'button', class: 'btn', text: 'Comparar con otro', onclick: () => onCompare(it) }));
  }
  function go(i) {
    release();
    at = (i + list.length) % list.length;
    const it = list[at];
    url = URL.createObjectURL(it.file);
    const media = it.video
      ? h('video', { src: url, controls: true, autoplay: false, playsInline: true, preload: 'metadata' })
      : h('img', { src: url, alt: it.file.name, onclick: () => stage.classList.toggle('actual') });
    stage.classList.remove('actual');
    stage.append(media);
    title.textContent = `${at + 1} de ${list.length}: ${it.file.name}`;
    prev.hidden = next.hidden = list.length < 2;
    fill(it);
    if (it.video && it.fps == null) measureFps(it.file).then(f => { it.fps = f; if (list[at] === it && !root.hidden) fill(it); });
  }
  async function remove() {
    const it = list[at];
    if (!await removeItems([it], '«' + it.file.name + '»')) return;
    list = list.filter(x => x !== it);
    if (list.length) go(at); else onBack();
  }

  return {
    root,
    open(items, i) { list = items.slice(); root.hidden = false; setInfo(infoOpen ?? wide()); go(i); },
    close() { release(); root.hidden = true; },
    refresh() { if (!root.hidden && list[at]) fill(list[at]); },
    key(e) {
      if (e.target.matches('input,select,textarea,video')) return;
      const video = stage.querySelector('video');
      if (e.key === 'ArrowLeft') go(at - 1);
      else if (e.key === 'ArrowRight') go(at + 1);
      else if (e.key.toLowerCase() === 'i') setInfo(info.hidden);
      else if (e.key === 'Delete') remove();
      else if (e.key === ' ' && video && !e.target.matches('button')) video.paused ? video.play() : video.pause();
      else return;
      e.preventDefault();
    },
  };
}
