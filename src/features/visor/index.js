/* Visor: monta la galería y el visor de un archivo, y los conecta con la app. */
import { h } from '../../shared/dom.js';
import { createGallery } from './gallery/gallery.js';
import { createViewer } from './viewer/viewer.js';
import { clearMedia, keepMedia } from './media.js';
import { openSettings } from './settings.js';
import { startNotices } from './notify.js';
import { createCompare } from './compare/compare.js';
import { state, subscribe, sync, flag, duplicatesReady, computeDuplicates } from './library.js';

const V = window.Visor, { openLayer } = V.router;
let closeGallery = null, closeViewer = null, closeCompare = null, idle;

const dialog = h('dialog', { class: 'vz', 'aria-label': 'Visor de fotos y videos' });
const viewer = createViewer({
  onBack: () => closeViewer?.(),
  onCompare: it => { closeViewer?.(); gallery.select(it); },
});
const comparator = createCompare({ onClose: () => closeCompare?.() });
function compare(list, options) {
  if (list.length < 2) return;
  if (closeCompare) return comparator.open(list, options);   // siguiente grupo, en la misma capa
  gallery.root.hidden = true;
  comparator.open(list, options);
  closeCompare = openLayer(() => { comparator.close(); closeCompare = null; gallery.root.hidden = false; gallery.render(); });
}
function openViewer(list, i, options = {}) {
  gallery.root.hidden = true;
  const source = options.source || (() => { const here = new Set(state.items); return list.filter(x => here.has(x)); });
  viewer.open(list, i, { ...options, source });
  closeViewer = openLayer(() => { viewer.close(); closeViewer = null; gallery.root.hidden = false; gallery.render(); });
}
const gallery = createGallery({
  onClose: () => closeGallery?.(),
  onCompare: compare,
  onOpen: openViewer,
  onSettings: () => openSettings(() => { gallery.render(); viewer.refresh(); comparator.refresh(); arm(); if (flag('ad-mm-bg')) sync(); }),
});
dialog.append(gallery.root, viewer.root, comparator.root);
document.body.append(dialog);

let places = [];
function open() {
  if (dialog.open) return;
  if (!state.items.length) gallery.reset();   // se vuelve donde estabas: pestaña, selección y desplazamiento
  gallery.root.hidden = false;
  dialog.showModal();
  requestAnimationFrame(() => places.forEach(([el, y]) => { el.scrollTop = y; }));
  closeGallery = openLayer(() => { places = [...gallery.root.querySelectorAll('*'), gallery.root].filter(el => el.scrollTop).map(el => [el, el.scrollTop]);
    dialog.close(); closeGallery = null; clearTimeout(idle); });   // los reproductores se conservan y el análisis sigue: solo «Detener» lo para
  gallery.render();
  sync().then(findNow);
}

/* Abre el visor sobre unos archivos concretos y los mide: 1 en grande, 2 a 4 comparados, más en la galería. */
async function show(files) {
  if (dialog.open) return;
  const ids = V.workspace.add(files, { quiet: true }).map(e => e.id);
  open();
  await sync();
  while (dialog.open && state.busy === 'scan') await new Promise(r => setTimeout(r, 100));
  if (!dialog.open || closeViewer || closeCompare) return;
  const picked = ids.map(id => state.items.find(i => i.id === id)).filter(Boolean);
  if (picked.length === 1) openViewer(picked, 0, { measure: true });
  else if (picked.length && picked.length <= 4) compare(picked, { measure: true });
  else if (picked.length) gallery.choose(picked);
}
V.visor = { show };
V.actions.register({
  id: 'quality', order: 30,
  label: 'Calidad y comparar', desc: 'Mide fotos, videos o audios, y compara hasta cuatro lado a lado.',
  accepts: es => V.all(es, 'image', 'video', 'audio'),
  isActive: () => false,
  run: files => { show(files); },
});

/* al terminar el análisis sigue la búsqueda de duplicados, sin esperar */
function findNow() {
  if (flag('ad-mm-auto', true) && !state.halted && !state.missing && !state.busy && state.items.length > 1 && !duplicatesReady() && !closeCompare) computeDuplicates();
  arm();
}
/* duplicados en segundo plano cuando la persona deja de tocar */
function arm() {
  clearTimeout(idle);
  if (!dialog.open || !flag('ad-mm-auto', true)) return;
  idle = setTimeout(() => {
    if (state.busy) return arm();
    if (!state.halted && !state.missing && state.items.length > 1 && !duplicatesReady() && !closeCompare) computeDuplicates();
  }, 5000);
}
for (const ev of ['pointerdown', 'keydown', 'input', 'wheel', 'touchstart']) dialog.addEventListener(ev, arm, { capture: true, passive: true });

/* Esc: primero quita la selección; si no hay, retrocede una capa */
function back() {
  if (closeCompare) closeCompare();
  else if (closeViewer) closeViewer();
  else if (!gallery.clearSelection()) closeGallery?.();
}
dialog.addEventListener('keydown', e => {
  if (e.key === 'Escape') { e.preventDefault(); back(); }
  else if (closeCompare) comparator.key(e);
  else if (closeViewer) viewer.key(e);
});
dialog.addEventListener('keyup', e => comparator.keyup(e));
dialog.addEventListener('cancel', e => { e.preventDefault(); back(); });
dialog.addEventListener('close', () => { closeCompare?.(); closeViewer?.(); closeGallery?.(); });   // por si el navegador lo cierra por su cuenta

let painting = 0;   // repintar la cuadrícula en cada avance la hacía parpadear y frenaba el análisis
/* el «Y de X» y los reproductores siguen a la biblioteca al momento, sin esperar al repintado */
subscribe(() => {
  if (state.busy === 'scan' && !dialog.open) clearMedia();   // el análisis necesita los decodificadores
  else if (!state.busy) keepMedia(state.items);
  viewer.update();
});
subscribe(() => { painting ||= setTimeout(() => { painting = 0; if (dialog.open && !gallery.root.hidden) gallery.render(); }, 150); });
V.on('change', () => { state.halted = false; if (dialog.open || state.busy || flag('ad-mm-bg')) sync().then(findNow); });
V.on('rename', () => { if (dialog.open) gallery.render(); });

/* al pasar a segundo plano no se sigue reproduciendo ni gastando batería */
document.addEventListener('visibilitychange', () => { if (document.hidden) { viewer.pause(); comparator.pause(); } });

/* navegación principal */
startNotices();
const visorNav = V.nav.add({ id: 'visor', domId: 'vz-open', order: 20, label: 'Visor', bar: true, icon: 'M8 5l11 7-11 7z', run: open });
subscribe(() => {   // se ve desde cualquier pantalla que sigue trabajando
  const label = state.busy ? 'Analizando…' : 'Visor';
  if (label !== visorNav.button.textContent) visorNav.update({ label });
});
V.nav.add({ id: 'folder', order: 25, label: 'Carpeta', header: false, bar: true, icon: 'M3 6h6l2 2h10v11H3z', run: () => { open(); gallery.openFolder(); } });
