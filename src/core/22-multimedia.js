/* Visor de imágenes y videos, filtros y detección de duplicados (todo en el dispositivo) */
(function () {
'use strict';
const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const btn = (text, onclick) => h('button', { type: 'button', className: 'btn', textContent: text, onclick });
const setBusy = b => { busy = b; ui(); };
const cache = new Map(), KEEP = 'sr-mm-keep', keep = () => { try { return localStorage.getItem(KEEP) === '1'; } catch (_) { return false; } };
const idb = async (mode, fn) => { const d = await new Promise((ok, no) => { const r = indexedDB.open('sr-mm', 1); r.onupgradeneeded = () => r.result.createObjectStore('a'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); return new Promise((ok, no) => { const tx = d.transaction('a', mode), rq = fn(tx.objectStore('a')); tx.oncomplete = () => { d.close(); ok(rq && rq.result); }; tx.onerror = () => no(tx.error); }); };
const keyOf = e => e.key || e.name + '|' + e.file.size + '|' + e.file.lastModified;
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
const num = (ph, aria) => { const i = h('input', { type: 'number', min: 0, inputMode: 'decimal', placeholder: ph }); i.setAttribute('aria-label', aria || ph); return i; };
const min = num('mín.', 'Duración mínima en segundos'), max = num('máx.', 'Duración máxima en segundos'), mb = num('Sin límite', 'Tamaño mínimo en MB'), height = num('Sin límite', 'Alto mínimo en píxeles'), text = h('input', { type: 'search', placeholder: 'Nombre o formato' });
const info = it => it.w + '×' + it.h + ' · ' + (it.file.size / 1e6).toFixed(1) + ' MB' + (it.video ? ' · ' + it.duration.toFixed(1) + ' s' : '');
async function removeMany(list, what) {
  const W = Visor.workspace, es = list.map(it => W.entries.find(x => x.id === it.id)).filter(Boolean); if (!es.length) return false;
  if (!confirm('¿Quitar ' + what + ' de «Mis archivos»? Los archivos originales de tu equipo o celular NO se borran: tendrás que eliminarlos tú desde tu gestor de archivos.')) return false;
  const pid = Visor.projects.activeId();
  if (pid && confirm('¿Quitar también del proyecto guardado que tienes abierto? Libera espacio en el navegador y no se puede deshacer.')) { try { await Visor.projects.removeItems(pid, es.map(e => e.name)); } catch (err) { alert('No pude quitarlo del proyecto: ' + err.message); return false; } }
  es.forEach(e => W.remove(e.id)); return true;
}
const drop = it => removeMany([it], '«' + it.file.name + '»');
const best = g => g.slice().sort((a, b) => b.w * b.h - a.w * a.h || b.file.size - a.file.size || a.file.lastModified - b.file.lastModified)[0];
const surplus = onlyExact => (dups || []).filter(x => !onlyExact || x.exact).flatMap(({ g }) => { const live = g.filter(i => items.includes(i)); if (live.length < 2) return []; const b = best(live); return live.filter(i => i !== b); });
async function bulkExact() { const l = surplus(true); if (!l.length) { status.textContent = 'No hay duplicados exactos que quitar.'; return; } await removeMany(l, l.length + ' archivos sobrantes de los duplicados exactos (se conserva el mejor de cada grupo)'); }
async function copyList() { const l = surplus(false).map(i => i.file.webkitRelativePath || i.file.name).join('\n'); try { await navigator.clipboard.writeText(l); status.textContent = 'Lista copiada: son los archivos que sobran (se conserva el sugerido de cada grupo). Bórralos desde tu gestor de archivos.'; } catch (_) { prompt('Copia esta lista de archivos sobrantes:', l); } }
const fmtT = t => { t = Math.round(t); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
const likeness = (a, b) => { let n = 0, sum = 0; a.hashes.forEach((x, i) => { const y = b.hashes[i]; if (x && y) { n++; sum += x.filter((v, k) => v !== y[k]).length; } }); return n ? Math.round((1 - sum / n / 64) * 100) + ' %' : '—'; };
function compare(g) {
  clearStage(); const L = g.filter(i => items.includes(i)).slice(0, 4); if (L.length < 2) return;
  const rows = [['Archivo', i => i.file.webkitRelativePath || i.file.name, 0], ['Tamaño', i => (i.file.size / 1e6).toFixed(2) + ' MB'], ['Duración', i => i.video ? fmtT(i.duration) + ' (' + i.duration.toFixed(1) + ' s)' : '—'], ['Resolución', i => i.w + '×' + i.h], ['Formato', i => ((i.file.name.match(/\.([^.]+)$/) || [, ''])[1] || '?').toUpperCase() + (i.file.type ? ' · ' + i.file.type : '')], ['Velocidad de datos', i => i.video && i.duration ? Math.round(i.file.size * 8 / i.duration / 1000) + ' kbps' : '—'], ['Modificado', i => new Date(i.file.lastModified).toLocaleString(), 0], ['Parecido visual con el 1.º', (i, k) => k ? likeness(L[0], i) : '—', 0]];
  const vals = rows.map(([, fn]) => L.map((it, k) => fn(it, k))), vids = [];
  const cols = L.map((it, k) => {
    const m = h(it.video ? 'video' : 'img', { src: URL.createObjectURL(it.file), controls: true, muted: true, alt: it.file.name, preload: 'metadata' }); if (it.video) vids.push(m);
    return h('div', { className: 'mm-col' }, m, h('table', {}, ...rows.map(([lab, , mark], r) => h('tr', {}, h('th', { textContent: lab }), h('td', { textContent: vals[r][k], className: mark !== 0 && new Set(vals[r]).size > 1 ? 'mm-diff' : '' })))),
      btn('Conservar este y quitar los demás', async () => { if (await removeMany(L.filter(x => x !== it), (L.length - 1) + ' archivos de esta comparación')) clearStage(); }), btn('Quitar este', async () => { if (await drop(it)) clearStage(); }));
  });
  const move = p => vids.forEach(v => { if (v.duration) v.currentTime = v.duration * p / 100; });
  const slider = h('input', { type: 'range', min: 0, max: 100, step: .5, value: 0, oninput: e => { vids.forEach(v => v.pause()); move(+e.target.value); } }); slider.setAttribute('aria-label', 'Posición en todos los videos');
  const ctl = vids.length ? h('div', { className: 'mm-cctl' }, h('div', { className: 'btns' }, btn('▶ Todos', () => vids.forEach(v => v.play().catch(() => {}))), btn('⏸ Todos', () => vids.forEach(v => v.pause())), ...[10, 30, 50, 70, 90].map(p => btn(p + ' %', () => { move(p); slider.value = p; }))), slider, h('small', { textContent: 'La posición es proporcional a la duración de cada video. Empiezan sin sonido; activa el de uno solo.' })) : '';
  stage.append(h('div', { className: 'mm-cmp' }, h('div', { className: 'mm-top' }, h('strong', { textContent: 'Comparar ' + L.length + ' archivos · las diferencias aparecen resaltadas' }), btn('Cerrar comparación', clearStage)), ctl, h('div', { className: 'mm-cols' }, ...cols), g.length > 4 ? h('small', { textContent: 'Se comparan los primeros 4 del grupo.' }) : ''));
  stage.scrollIntoView({ block: 'nearest' });
}
const card = (it, list, tag) => h('div', { className: 'mm-item' }, h('button', { type: 'button', className: 'mm-card', onclick: () => open(list, list.indexOf(it)) }, h('img', { src: it.thumb, alt: '' }), h('span', { textContent: (it.file.webkitRelativePath || it.file.name) }), h('small', { textContent: info(it) }), ...(tag ? [h('small', { className: 'mm-tag', textContent: '★ Sugerido para conservar' })] : [])), h('button', { type: 'button', className: 'btn mm-del', textContent: '✕', title: 'Quitar de Mis archivos', 'aria-label': 'Quitar ' + it.file.name + ' de Mis archivos', onclick: () => drop(it) }));
function clearStage() { for (const v of stage.querySelectorAll('video,img')) { v.pause?.(); if (v.src.startsWith('blob:')) URL.revokeObjectURL(v.src); } stage.replaceChildren(); }
function open(list, i) {
  clearStage(); shown = list; at = (i + list.length) % list.length; const it = list[at];
  stage.append(h(it.video ? 'video' : 'img', { src: URL.createObjectURL(it.file), controls: true, alt: it.file.name }), h('div', { className: 'btns' }, btn('◀', () => open(list, at - 1)), h('span', { textContent: (at + 1) + '/' + list.length + ' · ' + it.file.name + ' · ' + info(it) }), btn('▶', () => open(list, at + 1)), btn('Quitar de Mis archivos', () => drop(it)), btn('Cerrar vista', clearStage)));
  stage.scrollIntoView({ block: 'nearest' });
}
let dups = null, dupsFor = '', view = 'list';
const sig = () => items.map(i => i.id).join(',');
const pass = i => { const q = text.value.toLowerCase(); return (!kind.value || (kind.value === 'v') === i.video) && (!min.value || i.duration >= +min.value) && (!max.value || i.duration <= +max.value) && (!mb.value || i.file.size >= mb.value * 1e6) && (!height.value || i.h >= +height.value) && (i.file.name + ' ' + i.file.type).toLowerCase().includes(q); };
const order = (a, b) => sort.value === 'name' ? a.file.name.localeCompare(b.file.name) : sort.value === 'size' ? b.file.size - a.file.size : b[sort.value] - a[sort.value];
function draw() {
  const ready = !!dups && dupsFor === sig(); if (view === 'dups' && (!ready || !dups.length)) view = 'list'; const dv = view === 'dups';
  banner.hidden = !dv; let n;
  if (dv) {
    const alive = new Set(items), groups = dups.map(({ exact, g }) => ({ exact, g: g.filter(i => alive.has(i) && pass(i)).sort(order) })).filter(x => x.g.length > 1);
    grid.replaceChildren(...groups.flatMap(({ exact, g }) => { const b = best(g); return [h('h3', { textContent: (exact ? 'Duplicados exactos (mismos bytes)' : 'Posibles coincidencias (revísalas)') + ': ' + g.length }), h('div', { className: 'mm-gact' }, btn('Comparar', () => compare(g), 'btn primary'), btn('Quitar los demás y conservar el sugerido', () => removeMany(g.filter(i => i !== b), (g.length - 1) + ' archivos de este grupo'))), ...g.map(i => card(i, g, i === b))]; })); n = groups.length;
  } else { const list = items.filter(pass).sort(order); grid.replaceChildren(...list.map(i => card(i, list))); n = list.length; }
  empty.hidden = !!items.length || busy; empty.textContent = scope === 'sel' ? 'No hay imágenes ni videos seleccionados. Marca archivos en la lista o cambia a «Todos».' : 'No hay imágenes ni videos en «Mis archivos».';
  if (!busy) status.textContent = dv ? (n ? n + ' grupos con los filtros actuales' : 'No hay duplicados con los filtros actuales') : n + ' de ' + items.length + ' archivos' + (ready ? ' · ' + dups.length + ' grupos de duplicados' : '') + (items.length && !n ? ' · Ningún archivo coincide con los filtros' : '');
}
const media = f => /^(image|video)\//.test(f.type) || /\.(mkv|mov|m4v|avif|heic)$/i.test(f.name);
let scope = 'all', again = false;
const want = () => { const W = Visor.workspace, all = W.entries.filter(e => media(e.file)); return scope === 'sel' ? all.filter(e => W.isSelected(e.id)) : all; };
async function sync() {
  if (busy) { again = true; return; }
  setBusy(true); stop = false; let bad = 0, n = 0;
  const wasReady = !!dups && dupsFor === sig(), old = new Set(items);
  const w = want(), ids = new Set(Visor.workspace.entries.map(e => e.id)); for (const k of [...cache.keys()]) if (!ids.has(k)) cache.delete(k);
  const rebuild = () => { items = w.map(e => cache.get(e.id)).filter(Boolean); };
  const todo = w.filter(e => !cache.has(e.id)); rebuild();
  for (const e of todo) {
    if (stop) break;
    status.textContent = 'Analizando ' + (++n) + ' de ' + todo.length + '…';
    try {
      let r = keep() ? await idb('readonly', s => s.get(keyOf(e))).catch(() => null) : null;
      if (!r) { r = await probe(e.file); if (keep()) idb('readwrite', s => s.put({ video: r.video, duration: r.duration, w: r.w, h: r.h, hashes: r.hashes, thumb: r.thumb }, keyOf(e))).then(stats).catch(() => {}); }
      cache.set(e.id, Object.assign(r, { file: e.file, id: e.id }));
    } catch (_) { bad++; }
    if (n % 4 === 0) { rebuild(); busy = false; draw(); busy = true; }
  }
  rebuild(); if (wasReady && items.every(i => old.has(i))) { const live = new Set(items); dups = dups.map(({ exact, g }) => ({ exact, g: g.filter(i => live.has(i)) })).filter(x => x.g.length > 1); dupsFor = sig(); }
  setBusy(false); draw(); arm();
  if (bad) status.textContent += ' · ' + bad + ' no compatibles con este navegador';
  if (again) { again = false; sync(); }
}
async function computeDups(auto) {
  if (busy) return; const key = sig();
  if (items.length < 2) { dups = []; dupsFor = key; return; }
  setBusy(true); stop = false; const groups = [], used = new Set();
  try {
    for (const exact of [true, false]) for (let i = 0; i < items.length && !stop; i++) {
      const a = items[i]; if (used.has(a)) continue;
      status.textContent = (auto ? 'Buscando duplicados en segundo plano… ' : exact ? 'Comparando bytes ' : 'Comparando fotogramas ') + (i + 1) + ' de ' + items.length;
      const g = [a];
      for (const b of items.slice(i + 1)) if (!used.has(b) && (exact ? await same(a.file, b.file) : similar(a, b))) g.push(b);
      if (g.length > 1) { g.forEach(x => used.add(x)); groups.push({ exact, g }); }
      await new Promise(r => setTimeout(r));
    }
    if (!stop) { dups = groups; dupsFor = key; }
  } catch (e) { status.textContent = 'No se pudo comparar: ' + e.message; }
  setBusy(false);
}
async function duplicates() {
  if (busy) return;
  if (!dups || dupsFor !== sig()) await computeDups(false);
  if (dups && dupsFor === sig()) { view = 'dups'; draw(); ui(); } else { draw(); ui(); }
}
const f = (label, ...c) => h('label', { className: 'mm-f' }, h('span', { textContent: label }), ...c);
const seg = (a, b, key) => h('div', { className: 'mm-seg', role: 'group' }, ...[a, b].map(([v, t]) => { const x = btn(t, () => { scope = v; ui(); sync(); }); x.dataset.v = v; return x; }));
const scopeSeg = seg(['sel', 'Seleccionados'], ['all', 'Todos'], 'scope');
const stopBtn = btn('Detener', () => { stop = true; }), dupBtn = btn('Buscar duplicados', duplicates), clearF = btn('Limpiar filtros', () => { for (const c of [kind, sort, min, max, mb, height, text]) c.value = c.defaultValue ?? c.options?.[0]?.value ?? ''; kind.value = ''; sort.value = 'name'; draw(); });
const filters = h('details', { className: 'mm-filters', open: true }, h('summary', { textContent: 'Filtros y orden' }), h('div', { className: 'mm-fgrid' }, f('Tipo', kind), f('Ordenar', sort), f('Duración (segundos)', h('div', { className: 'mm-pair' }, min, h('span', { textContent: '–', 'aria-hidden': 'true' }), max)), f('Tamaño mínimo (MB)', mb), f('Alto mínimo (px)', height), f('Buscar', text)), clearF);
const autoBox = h('input', { type: 'checkbox', checked: true, onchange: () => { try { localStorage.setItem('sr-mm-auto', autoBox.checked ? '1' : '0'); } catch (_) {} arm(); } });
try { autoBox.checked = localStorage.getItem('sr-mm-auto') !== '0'; } catch (_) {}
const keepBox = h('input', { type: 'checkbox', checked: keep(), onchange: () => { try { localStorage.setItem(KEEP, keepBox.checked ? '1' : '0'); } catch (_) {} stats(); } });
const saved = h('p', { className: 'help' });
async function stats() { try { const all = await idb('readonly', s => s.getAll()); saved.textContent = all.length ? all.length + ' análisis guardados (≈ ' + Math.max(1, Math.round(all.reduce((a, r) => a + (r.thumb ? r.thumb.length : 0) + 200, 0) / 1024)) + ' KB).' : 'No hay análisis guardados.'; } catch (_) { saved.textContent = ''; } }
const memory = h('details', { className: 'mm-filters' }, h('summary', { textContent: 'Opciones y memoria' }), h('label', {}, autoBox, ' Buscar duplicados automáticamente tras 5 segundos sin tocar nada'), h('p', { className: 'help', textContent: 'Mientras no cierres la aplicación, lo ya analizado se conserva aunque cambies de pantalla. Si lo activas, también se guarda en este dispositivo (miniaturas y huellas, unos 8 KB por archivo) para no volver a analizar los mismos archivos; no guarda los archivos.' }), h('label', {}, keepBox, ' Recordar análisis en este dispositivo'), saved, btn('Borrar análisis guardados', async () => { if (confirm('¿Borrar todos los análisis guardados? Se volverán a calcular cuando hagan falta.')) { await idb('readwrite', s => s.clear()).catch(() => {}); stats(); } }));
const banner = h('div', { className: 'alert warn mm-banner', hidden: true }, 'Mostrando solo duplicados. ', btn('Ver todos', () => { view = 'list'; draw(); ui(); }), btn('Quitar sobrantes exactos', bulkExact), btn('Copiar lista de sobrantes', copyList), h('small', { textContent: 'Quitar solo los saca de esta lista: para borrarlos de tu celular o carpeta hazlo desde tu gestor de archivos (usa «Copiar lista»).' }));
const empty = h('p', { className: 'help', hidden: true });
function ui() {
  stopBtn.hidden = !busy; dupBtn.disabled = busy || items.length < 2 || (!!dups && dupsFor === sig() && !dups.length);
  const ready = !!dups && dupsFor === sig(); dupBtn.textContent = busy ? 'Trabajando…' : ready ? (dups.length ? 'Ver duplicados (' + dups.length + ')' : 'Sin duplicados') : 'Buscar duplicados'; dupBtn.title = busy ? 'Espera a que termine o pulsa Detener' : items.length < 2 ? 'Hacen falta al menos dos archivos' : '';
  for (const b of scopeSeg.children) b.setAttribute('aria-pressed', String(b.dataset.v === scope));
}
dlg.append(h('div', { className: 'mm-top' }, h('h2', { textContent: 'Visor multimedia' }), btn('✕', () => dlg.close())), h('p', { className: 'help', textContent: 'Muestra las imágenes y videos de «Mis archivos». Añádelos con «Añadir archivos» como siempre.' }), h('div', { className: 'btns mm-bar' }, scopeSeg, dupBtn, stopBtn), filters, memory, banner, status, empty, stage, grid);
for (const c of [kind, sort, min, max, mb, height, text]) c.addEventListener('input', () => draw());
let idle;
function arm() { clearTimeout(idle); if (!dlg.open || !autoBox.checked) return; idle = setTimeout(async () => { if (!dlg.open) return; if (busy) return arm(); if (items.length > 1 && dupsFor !== sig()) { await computeDups(true); draw(); ui(); } }, 5000); }
for (const ev of ['pointerdown', 'keydown', 'input', 'wheel', 'touchstart']) dlg.addEventListener(ev, arm, true);
dlg.addEventListener('close', () => { stop = true; clearTimeout(idle); clearStage(); });
dlg.addEventListener('keydown', e => { if (stage.firstChild && !e.target.matches('input,select,video') && /^Arrow(Left|Right)$/.test(e.key)) open(shown, at + (e.key === 'ArrowLeft' ? -1 : 1)); });
Visor.on('change', () => { if (dlg.open) sync(); });
document.body.append(dlg);
const ref = document.querySelector('#pj-open') || document.querySelector('header button');
const entry = h('button', { type: 'button', className: ref ? ref.className : 'btn', textContent: '▶ Visor', title: 'Ver imágenes y videos de Mis archivos', onclick: () => { scope = Visor.workspace.entries.some(e => media(e.file) && Visor.workspace.isSelected(e.id)) ? 'sel' : 'all'; ui(); dlg.showModal(); sync(); } }); entry.setAttribute('aria-label', 'Visor multimedia');
(ref ? ref.parentNode : document.body).append(entry); ui(); stats();
})();
