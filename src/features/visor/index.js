/* Visor: monta la galería y el visor de un archivo, y los conecta con la app. */
import { h, icon } from '../../shared/dom.js';
import { openLayer } from '../../app/router.js';
import { createGallery } from './gallery/gallery.js';
import { createViewer } from './viewer/viewer.js';
import { openSettings } from './settings.js';
import { createCompare } from './compare/compare.js';
import { state, subscribe, sync, stopWork, flag, duplicatesReady, computeDuplicates } from './library.js';

const V = window.Visor;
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
function openViewer(list, i, options) {
  gallery.root.hidden = true;
  viewer.open(list, i, options);
  closeViewer = openLayer(() => { viewer.close(); closeViewer = null; gallery.root.hidden = false; gallery.render(); });
}
const gallery = createGallery({
  onClose: () => closeGallery?.(),
  onCompare: compare,
  onOpen: openViewer,
  onSettings: () => openSettings(() => { gallery.render(); viewer.refresh(); comparator.refresh(); arm(); if (flag('sr-mm-bg')) sync(); }),
});
dialog.append(gallery.root, viewer.root, comparator.root);
document.body.append(dialog);

function open() {
  if (dialog.open) return;
  gallery.reset(); gallery.root.hidden = false;
  dialog.showModal();
  closeGallery = openLayer(() => { dialog.close(); closeGallery = null; clearTimeout(idle); if (!flag('sr-mm-bg')) stopWork(); });
  gallery.render();
  sync().then(arm);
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

/* duplicados en segundo plano cuando la persona deja de tocar */
function arm() {
  clearTimeout(idle);
  if (!dialog.open || !flag('sr-mm-auto', true)) return;
  idle = setTimeout(() => {
    if (state.busy) return arm();
    if (state.items.length > 1 && !duplicatesReady() && !closeCompare) computeDuplicates();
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

subscribe(() => { if (dialog.open && !gallery.root.hidden) gallery.render(); });
V.on('change', () => { if (dialog.open || flag('sr-mm-bg')) sync().then(arm); });
V.on('rename', () => { if (dialog.open) gallery.render(); });

/* botón de la cabecera */
const ref = document.querySelector('#pj-open') || document.querySelector('header button');
const entry = h('button', { type: 'button', class: ref ? ref.className : 'btn', title: 'Ver y comparar tus fotos y videos', 'aria-label': 'Visor multimedia', onclick: open },
  icon('play'), h('span', { class: 'hd-t', text: ' Visor' }));
(ref ? ref.parentNode : document.body).append(entry);
