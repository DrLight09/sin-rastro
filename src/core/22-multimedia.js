/* Visor de imágenes y videos, filtros y detección de duplicados (todo en el dispositivo) */
(function () {
'use strict';
const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const btn = (text, onclick) => h('button', { type: 'button', className: 'btn', textContent: text, onclick });
const setBusy = b => { busy = b; ui(); };
let items = [], shown = [], stop = false, busy = false, at = 0;
const wait = (el, ev) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('tiempo agotado')), 10000); el.addEventListener(ev, () => { clearTimeout(t); ok(); }, { once: true }); el.addEventListener('error', () => { clearTimeout(t); no(new Error('no se puede leer')); }, { once: true }); });
const cv = h('canvas', { width: 9, height: 8 }), cx = cv.getContext('2d', { willReadFrequently: true });
function dhash(src) {
  cx.drawImage(src, 0, 0, 9, 8); const d = cx.getImageData(0, 0, 9, 8).data, g = [], bits = [];
  for (let i = 0; i < d.length; i += 4) g.push(d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits.push(g[y * 9 + x] > g[y * 9 + x + 1]);
  return Math.max(...g) - Math.min(...g) < 12 ? null : bits;
}
function thumb(src, w, ht) { const k = 160 / Math.max(w, ht), c = h('canvas', { width: w * k || 1, height: ht * k || 1 }); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .7); }
async function probe(file) {
  const url = URL.createObjectURL(file), video = file.type.startsWith('video/') || /\.(mp4|m4v|webm|mov|mkv|ogv)$/i.test(file.name);
  const it = { file, video, duration: 0, hashes: [] };
  try {
    const el = video ? h('video', { muted: true, preload: 'auto' }) : new Image();
    const ready = wait(el, video ? 'loadeddata' : 'load'); el.src = url; await ready;
    it.w = video ? el.videoWidth : el.naturalWidth; it.h = video ? el.videoHeight : el.naturalHeight;
    if (!it.w) throw new Error('sin imagen');
    if (video) {
      it.duration = Number.isFinite(el.duration) ? el.duration : 0;
      for (const p of [.1, .3, .5, .7, .9]) { const seek = wait(el, 'seeked'); el.currentTime = it.duration * p; await seek; it.hashes.push(dhash(el)); if (p === .1) it.thumb = thumb(el, it.w, it.h); }
      el.removeAttribute('src'); el.load();
    } else { it.hashes.push(dhash(el)); it.thumb = thumb(el, it.w, it.h); }
    return it;
  } finally { URL.revokeObjectURL(url); }
}
async function same(a, b) {
  if (a.size !== b.size) return false;
  for (let i = 0; i < a.size && !stop; i += 4e6) {
    const [x, y] = await Promise.all([a, b].map(async f => new Uint8Array(await f.slice(i, i + 4e6).arrayBuffer())));
    if (x.some((v, k) => v !== y[k])) return false;
  }
  return !stop;
}
function similar(a, b) {
  if (a.video !== b.video || Math.abs(a.duration - b.duration) > Math.max(2, a.duration * .05) || Math.abs(a.w / a.h - b.w / b.h) > .05) return false;
  let n = 0, sum = 0;
  a.hashes.forEach((x, i) => { const y = b.hashes[i]; if (x && y) { n++; sum += x.filter((v, k) => v !== y[k]).length; } });
  return n >= (a.video ? 3 : 1) && sum / n <= 8;
}
const dlg = h('dialog', { className: 'pwdlg mm-dlg' }); dlg.setAttribute('aria-label', 'Visor multimedia');
const status = h('p', { className: 'help' }), grid = h('div', { className: 'mm-grid' }), stage = h('div', { className: 'mm-stage' });
const opt = (label, list) => { const s = h('select', {}, ...list.map(([v, t]) => new Option(t, v))); s.setAttribute('aria-label', label); return s; };
const kind = opt('Tipo', [['', 'Todo'], ['v', 'Videos'], ['i', 'Imágenes']]), sort = opt('Orden', [['name', 'Por nombre'], ['duration', 'Por duración'], ['size', 'Por tamaño'], ['h', 'Por resolución']]);
const num = ph => { const i = h('input', { type: 'number', min: 0, placeholder: ph }); i.setAttribute('aria-label', ph); return i; };
const min = num('Segundos mín.'), max = num('Segundos máx.'), mb = num('MB mín.'), height = num('Alto mín. (px)'), text = h('input', { type: 'search', placeholder: 'Nombre o formato' });
const info = it => it.w + '×' + it.h + ' · ' + (it.file.size / 1e6).toFixed(1) + ' MB' + (it.video ? ' · ' + it.duration.toFixed(1) + ' s' : '');
const card = (it, list) => h('button', { type: 'button', className: 'mm-card', onclick: () => open(list, list.indexOf(it)) }, h('img', { src: it.thumb, alt: '' }), h('span', { textContent: (it.file.webkitRelativePath || it.file.name) }), h('small', { textContent: info(it) }));
function clearStage() { const v = stage.querySelector('video,img'); if (v) { v.pause?.(); URL.revokeObjectURL(v.src); } stage.replaceChildren(); }
function open(list, i) {
  clearStage(); shown = list; at = (i + list.length) % list.length; const it = list[at];
  stage.append(h(it.video ? 'video' : 'img', { src: URL.createObjectURL(it.file), controls: true, alt: it.file.name }), h('div', { className: 'btns' }, btn('◀', () => open(list, at - 1)), h('span', { textContent: (at + 1) + '/' + list.length + ' · ' + it.file.name + ' · ' + info(it) }), btn('▶', () => open(list, at + 1)), btn('Cerrar vista', clearStage)));
  stage.scrollIntoView({ block: 'nearest' });
}
function draw() {
  const q = text.value.toLowerCase();
  const list = items.filter(i => (!kind.value || (kind.value === 'v') === i.video) && (!min.value || i.duration >= +min.value) && (!max.value || i.duration <= +max.value) && (!mb.value || i.file.size >= mb.value * 1e6) && (!height.value || i.h >= +height.value) && (i.file.name + ' ' + i.file.type).toLowerCase().includes(q));
  list.sort((a, b) => sort.value === 'name' ? a.file.name.localeCompare(b.file.name) : sort.value === 'size' ? b.file.size - a.file.size : b[sort.value] - a[sort.value]);
  grid.replaceChildren(...list.map(i => card(i, list)));
  empty.hidden = !!items.length || busy; empty.textContent = scope === 'sel' ? 'No hay imágenes ni videos seleccionados. Marca archivos en la lista o cambia a «Todos».' : 'No hay imágenes ni videos en «Mis archivos».';
  if (!busy) status.textContent = list.length + ' de ' + items.length + ' archivos';
}
const media = f => /^(image|video)\//.test(f.type) || /\.(mkv|mov|m4v|avif|heic)$/i.test(f.name);
let scope = 'all', again = false;
const want = () => { const W = Visor.workspace, all = W.entries.filter(e => media(e.file)); return scope === 'sel' ? all.filter(e => W.isSelected(e.id)) : all; };
async function sync() {
  if (busy) { again = true; return; }
  setBusy(true); stop = false; let bad = 0, n = 0;
  const w = want(); items = items.filter(i => w.some(e => e.id === i.id));
  const todo = w.filter(e => !items.some(i => i.id === e.id));
  for (const e of todo) {
    if (stop) break;
    status.textContent = 'Analizando ' + (++n) + ' de ' + todo.length + '…';
    try { items.push(Object.assign(await probe(e.file), { id: e.id })); } catch (_) { bad++; }
    if (n % 4 === 0) { busy = false; draw(); busy = true; }
  }
  setBusy(false); draw();
  if (bad) status.textContent += ' · ' + bad + ' no compatibles con este navegador';
  if (again) { again = false; sync(); }
}
async function duplicates() {
  if (busy) return; setBusy(true); stop = false; const groups = [], used = new Set();
  try {
    for (const exact of [true, false]) for (let i = 0; i < items.length && !stop; i++) {
      const a = items[i]; if (used.has(a)) continue;
      status.textContent = (exact ? 'Comparando bytes ' : 'Comparando fotogramas ') + (i + 1) + ' de ' + items.length;
      const g = [a];
      for (const b of items.slice(i + 1)) if (!used.has(b) && (exact ? await same(a.file, b.file) : similar(a, b))) g.push(b);
      if (g.length > 1) { g.forEach(x => used.add(x)); groups.push({ exact, g }); }
      await new Promise(r => setTimeout(r));
    }
    grid.replaceChildren(...groups.flatMap(({ exact, g }) => [h('h3', { textContent: (exact ? 'Duplicados exactos (mismos bytes)' : 'Posibles coincidencias (revísalas)') + ': ' + g.length }), ...g.map(i => card(i, g))]));
    status.textContent = stop ? 'Comparación detenida: resultados parciales.' : groups.length + ' grupos encontrados. Cambia un filtro para volver a la lista.';
  } catch (e) { status.textContent = 'No se pudo comparar: ' + e.message; }
  setBusy(false);
}
const f = (label, ...c) => h('label', { className: 'mm-f' }, h('span', { textContent: label }), ...c);
const seg = (a, b, key) => h('div', { className: 'mm-seg', role: 'group' }, ...[a, b].map(([v, t]) => { const x = btn(t, () => { scope = v; ui(); sync(); }); x.dataset.v = v; return x; }));
const scopeSeg = seg(['sel', 'Seleccionados'], ['all', 'Todos'], 'scope');
const stopBtn = btn('Detener', () => { stop = true; }), dupBtn = btn('Buscar duplicados', duplicates), clearF = btn('Limpiar filtros', () => { for (const c of [kind, sort, min, max, mb, height, text]) c.value = c.defaultValue ?? c.options?.[0]?.value ?? ''; kind.value = ''; sort.value = 'name'; draw(); });
const filters = h('details', { className: 'mm-filters', open: true }, h('summary', { textContent: 'Filtros y orden' }), h('div', { className: 'mm-fgrid' }, f('Tipo', kind), f('Ordenar', sort), f('Duración mín. (s)', min), f('Duración máx. (s)', max), f('Tamaño mín. (MB)', mb), f('Alto mín. (px)', height), f('Buscar', text)), clearF);
const empty = h('p', { className: 'help', hidden: true });
function ui() {
  stopBtn.hidden = !busy; dupBtn.disabled = busy || items.length < 2;
  for (const b of scopeSeg.children) b.setAttribute('aria-pressed', String(b.dataset.v === scope));
}
dlg.append(h('div', { className: 'mm-top' }, h('h2', { textContent: 'Visor multimedia' }), btn('✕', () => dlg.close())), h('p', { className: 'help', textContent: 'Muestra las imágenes y videos de «Mis archivos». Añádelos con «Añadir archivos» como siempre.' }), h('div', { className: 'btns mm-bar' }, scopeSeg, dupBtn, stopBtn), filters, status, empty, stage, grid);
for (const c of [kind, sort, min, max, mb, height, text]) c.addEventListener('input', () => { if (!busy) draw(); });
dlg.addEventListener('close', () => { stop = true; clearStage(); });
dlg.addEventListener('keydown', e => { if (stage.firstChild && !e.target.matches('input,select,video') && /^Arrow(Left|Right)$/.test(e.key)) open(shown, at + (e.key === 'ArrowLeft' ? -1 : 1)); });
Visor.on('change', () => { if (dlg.open) sync(); });
document.body.append(dlg);
const ref = document.querySelector('#pj-open') || document.querySelector('header button');
const entry = h('button', { type: 'button', className: ref ? ref.className : 'btn', textContent: '▶ Visor', title: 'Ver imágenes y videos de Mis archivos', onclick: () => { scope = Visor.workspace.entries.some(e => media(e.file) && Visor.workspace.isSelected(e.id)) ? 'sel' : 'all'; ui(); dlg.showModal(); sync(); } }); entry.setAttribute('aria-label', 'Visor multimedia');
(ref ? ref.parentNode : document.body).append(entry); ui();
})();
