/* Visor de imágenes y videos, filtros y detección de duplicados (todo en el dispositivo) */
(function () {
'use strict';
const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const btn = (text, onclick) => h('button', { type: 'button', className: 'btn', textContent: text, onclick });
let nb = 0; const setBusy = b => { nb += b ? 1 : -1; busy = nb > 0; ui(); };
const FMT = 'sr-mm-fmt', fmt = { dur: 'auto', size: 'auto', date: 'local', rate: 'kbps' };
try { Object.assign(fmt, JSON.parse(localStorage.getItem(FMT) || '{}')); } catch (_) {}
const p2 = n => String(n).padStart(2, '0');
function fmtDur(t) {
  if (!Number.isFinite(t)) return '—';
  const r = Math.round(t), hh = Math.floor(r / 3600), mm = Math.floor(r % 3600 / 60), ss = r % 60;
  if (fmt.dur === 'sec') return Math.round(t * 10) / 10 + ' s';
  if (fmt.dur === 'min') return (t / 60).toFixed(2) + ' min';
  if (fmt.dur === 'hours') return (t / 3600).toFixed(3) + ' h';
  if (fmt.dur === 'text') return [hh && hh + ' h', (hh || mm) && mm + ' min', ss + ' s'].filter(Boolean).join(' ');
  return hh ? hh + ':' + p2(mm) + ':' + p2(ss) : mm + ':' + p2(ss);
}
const fmtSize = b => fmt.size === 'mb' ? (b / 1e6).toFixed(2) + ' MB' : fmt.size === 'gb' ? (b / 1e9).toFixed(3) + ' GB' : b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' KB';
const fmtDate = ms => { const d = new Date(ms); return fmt.date === 'iso' ? d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) : d.toLocaleString(); };
const fmtRate = bps => fmt.rate === 'mbps' ? (bps / 1e6).toFixed(2) + ' Mbps' : Math.round(bps / 1e3) + ' kbps';
const durUnit = () => fmt.dur === 'sec' ? ['segundos', 1] : fmt.dur === 'hours' ? ['horas', 3600] : ['minutos', 60];
const sizeUnit = () => fmt.size === 'gb' ? ['GB', 1e9] : ['MB', 1e6];
let stageFn = null;
const cache = new Map(), KEEP = 'sr-mm-keep', keep = () => { try { return localStorage.getItem(KEEP) === '1'; } catch (_) { return false; } };
const idb = async (mode, fn) => { const d = await new Promise((ok, no) => { const r = indexedDB.open('sr-mm', 1); r.onupgradeneeded = () => r.result.createObjectStore('a'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); return new Promise((ok, no) => { const tx = d.transaction('a', mode), rq = fn(tx.objectStore('a')); tx.oncomplete = () => { d.close(); ok(rq && rq.result); }; tx.onerror = () => no(tx.error); }); };
const keyOf = e => e.key || e.name + '|' + e.file.size + '|' + e.file.lastModified;
let items = [], shown = [], stop = false, busy = false, at = 0;
const wait = (el, ev) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('tiempo agotado')), 10000); el.addEventListener(ev, () => { clearTimeout(t); ok(); }, { once: true }); el.addEventListener('error', () => { clearTimeout(t); no(new Error('no se puede leer')); }, { once: true }); });
const cv = h('canvas', { width: 9, height: 8 }), cx = cv.getContext('2d', { willReadFrequently: true }), c16 = h('canvas', { width: 16, height: 16 }), x16 = c16.getContext('2d', { willReadFrequently: true });
/* Firma de un fotograma: 16×16 en gris, restando la media y normalizando (la correlación resultante no cambia con brillo ni contraste).
   Devuelve null si es liso (negro o un solo tono): no aporta información para comparar. */
function sigOf(src) {
  x16.drawImage(src, 0, 0, 16, 16); const d = x16.getImageData(0, 0, 16, 16).data, g = new Float32Array(256); let m = 0;
  for (let i = 0; i < 256; i++) { g[i] = d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11; m += g[i]; }
  m /= 256; let ss = 0, mx = 0; for (let i = 0; i < 256; i++) { g[i] -= m; ss += g[i] * g[i]; mx = Math.max(mx, Math.abs(g[i])); }
  if (Math.sqrt(ss / 256) < 8) return null;
  const k = 127 / mx, v = new Int8Array(256); let n = 0; for (let i = 0; i < 256; i++) { v[i] = Math.round(g[i] * k); n += v[i] * v[i]; }
  return { v, n: Math.sqrt(n) };
}
const ncc = (a, b) => { let d = 0; for (let i = 0; i < 256; i++) d += a.v[i] * b.v[i]; return d / (a.n * b.n); };
function thumb(src, w, ht) { const k = 160 / Math.max(w, ht), c = h('canvas', { width: w * k || 1, height: ht * k || 1 }); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .7); }
/* Índice temporal: los tiempos son ABSOLUTOS y salen de una cuadrícula de paso 5·2ⁿ s, así dos videos de distinta duración
   comparten instantes (el de 6 min y el de 12 min coinciden en cada múltiplo de 20 s). Más 8 s de inicio (cada 1 s) y 6 del final. */
const HEAD = [0, 1, 2, 3, 4, 5, 6, 7], gridStep = d => d <= 200 ? 5 : d <= 400 ? 10 : d <= 800 ? 20 : d <= 1600 ? 40 : 80;
async function sampleVideo(el, it) {
  const at = async t => { if (stop) throw new Error('stop'); if (Math.abs(el.currentTime - t) > .001) { const sk = wait(el, 'seeked'); el.currentTime = t; await sk; } return sigOf(el); };
  const D = it.duration, st = gridStep(D), times = new Set(HEAD.filter(t => t < D - .2));
  for (let t = st; t < D - .2; t += st) times.add(t);
  for (const t of [...times].sort((a, b) => a - b)) { it.s.push({ t, f: await at(t) }); if (t === 0) it.thumb = thumb(el, it.w, it.h); }
  for (let k = 0; k < 6; k++) { let t = D - .5 - k, f = null, tries = 0; while (t > 1 && !(f = await at(t)) && tries++ < 8) t -= 1; it.e.push({ k, t, f }); }
}
async function probe(file) {
  const url = URL.createObjectURL(file), video = file.type.startsWith('video/') || /\.(mp4|m4v|webm|mov|mkv|ogv)$/i.test(file.name);
  const it = { file, video, duration: 0, s: [], e: [], v: 3 };
  try {
    const el = video ? h('video', { muted: true, preload: 'auto' }) : new Image();
    const ready = wait(el, video ? 'loadeddata' : 'load'); el.src = url; await ready;
    it.w = video ? el.videoWidth : el.naturalWidth; it.h = video ? el.videoHeight : el.naturalHeight;
    if (!it.w) throw new Error('sin imagen');
    if (video) { it.duration = Number.isFinite(el.duration) ? el.duration : 0; await sampleVideo(el, it); el.removeAttribute('src'); el.load(); }
    else { it.s.push({ t: 0, f: sigOf(el) }); it.thumb = thumb(el, it.w, it.h); }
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
/* Un candidato de alineación es un conjunto de pares de fotogramas que se corresponderían si el contenido fuera el mismo:
   mismos instantes absolutos (el corto dentro del largo), inicio desplazado ±3 s (uno empieza tarde) o final desplazado. */
const TAU = .9;
function align(a, b) {
  const out = [], bs = new Map(b.s.map(x => [x.t, x.f])), put = (kind, list, shared, shift) => out.push({ kind, shift, shared: Math.max(0, shared), pairs: list.filter(([x, y]) => x && y) });
  put('mismos instantes', a.s.map(x => [x.f, bs.get(x.t)]), Math.min(a.duration, b.duration), 0);
  if (a.video) {
    for (let sh = -3; sh <= 3; sh++) if (sh) put('inicio desplazado', a.s.filter(x => x.t < 8).map(x => [x.f, bs.get(x.t + sh)]), Math.min(a.duration, b.duration - sh) - Math.max(0, -sh), sh);
    for (let sh = -2; sh <= 2; sh++) put('final', a.e.map(x => [x.f, (b.e[x.k + sh] || {}).f]), Math.min(a.duration, b.duration), sh);
  }
  return out;
}
function judge(c, a) {
  const P = c.pairs, need = a.video ? (a.duration <= 20 ? 3 : 4) : 1, thr = a.video ? TAU : .95;
  if (P.length < need) return null;
  const maxFail = Math.floor(P.length * .15); let fail = 0, sum = 0;
  for (const [x, y] of P) { const q = ncc(x, y); sum += q; if (q < thr && ++fail > maxFail) return null; }
  if (P.length > 2) { let diff = 0; for (let i = 1; i < P.length; i++) if (ncc(P[i][0], P[i - 1][0]) < .97) diff++; if (diff < 2) return null; }   // si todos los fotogramas son casi iguales entre sí, no hay evidencia
  return { sim: sum / P.length, n: P.length, kind: c.kind, shared: c.shared, shift: c.shift };
}
function matchPair(a, b) {
  if (a.video !== b.video || Math.abs(a.w / a.h - b.w / b.h) > .08) return null;
  let best = null;
  for (const c of align(a, b)) { const r = judge(c, a); if (r && (!best || r.n > best.n || r.n === best.n && r.sim > best.sim)) best = r; }
  return best;
}
const similar = (a, b) => !!matchPair(a, b);
window.__mm = { matchPair, align, ncc };
const dlg = h('dialog', { className: 'pwdlg mm-dlg' }); dlg.setAttribute('aria-label', 'Visor multimedia');
const status = h('p', { className: 'help' }), grid = h('div', { className: 'mm-grid' }), stage = h('div', { className: 'mm-stage' });
const opt = (label, list) => { const s = h('select', {}, ...list.map(([v, t]) => new Option(t, v))); s.setAttribute('aria-label', label); return s; };
const kind = opt('Tipo', [['', 'Todo'], ['v', 'Videos'], ['i', 'Imágenes']]), sort = opt('Orden', [['name', 'Nombre'], ['size', 'Tamaño'], ['duration', 'Duración'], ['h', 'Resolución'], ['rate', 'Calidad (datos por segundo)'], ['date', 'Fecha de modificación'], ['count', 'Archivos por grupo (duplicados)']]);
const num = (ph, aria) => { const i = h('input', { type: 'number', min: 0, step: 'any', inputMode: 'decimal', placeholder: ph }); i.setAttribute('aria-label', aria || ph); return i; };
const min = num('mín.', 'Duración mínima en segundos'), max = num('máx.', 'Duración máxima en segundos'), mb = num('Sin límite', 'Tamaño mínimo en MB'), height = num('Sin límite', 'Alto mínimo en píxeles'), text = h('input', { type: 'search', placeholder: 'Nombre o formato' });
const info = it => it.w + '×' + it.h + ' · ' + fmtSize(it.file.size) + (it.video ? ' · ' + fmtDur(it.duration) : '');
async function removeMany(list, what) {
  const W = Visor.workspace, es = list.map(it => W.entries.find(x => x.id === it.id)).filter(Boolean); if (!es.length) return false;
  if (!await window.Visor.ui.confirm('¿Quitar ' + what + ' de «Mis archivos»? Los archivos originales de tu equipo o celular NO se borran: tendrás que eliminarlos tú desde tu gestor de archivos.')) return false;
  const pid = Visor.projects.activeId();
  if (pid && await window.Visor.ui.confirm('¿Quitar también del proyecto guardado que tienes abierto? Libera espacio en el navegador y no se puede deshacer.')) { try { await Visor.projects.removeItems(pid, es.map(e => e.name)); } catch (err) { await window.Visor.ui.alert('No pude quitarlo del proyecto: ' + err.message); return false; } }
  es.forEach(e => W.remove(e.id)); return true;
}
const drop = it => removeMany([it], '«' + it.file.name + '»');
const qual = i => i.video ? (i.duration ? i.file.size / i.duration : 0) : i.file.size / Math.max(1, i.w * i.h);
const qcmp = (a, b) => { const x = qual(a), y = qual(b); return Math.abs(x - y) <= .02 * Math.max(x, y) ? 0 : y - x; };
const dcmp = (a, b) => { const d = a.file.lastModified - b.file.lastModified; return Math.abs(d) <= 60000 ? 0 : d; };
const why = (g, b) => { const o = g.filter(x => x !== b); if (o.some(x => x.w * x.h !== b.w * b.h)) return 'mayor resolución'; if (o.some(x => qcmp(b, x) !== 0)) return 'mayor calidad (más datos por segundo)'; if (o.some(x => x.file.size !== b.file.size)) return 'más pesado'; if (o.some(x => dcmp(b, x) < 0)) return 'más antiguo'; return 'son prácticamente idénticos'; };
const best = g => g.slice().sort((a, b) => b.w * b.h - a.w * a.h || qcmp(a, b) || b.file.size - a.file.size || dcmp(a, b) || a.file.name.localeCompare(b.file.name))[0];
const surplus = onlyExact => live().filter(x => !onlyExact || x.exact).flatMap(({ g }) => { const b = best(g); return g.filter(i => i !== b); });
async function bulkExact() { const l = surplus(true); if (!l.length) { status.textContent = 'No hay duplicados exactos que quitar.'; return; } await removeMany(l, l.length + ' archivos sobrantes de los duplicados exactos (se conserva el mejor de cada grupo)'); }
async function copyList() { const l = surplus(false).map(i => i.file.webkitRelativePath || i.file.name).join('\n'); try { await navigator.clipboard.writeText(l); status.textContent = 'Lista copiada: son los archivos que sobran (se conserva el sugerido de cada grupo). Bórralos desde tu gestor de archivos.'; } catch (_) { await window.Visor.ui.prompt('Copia esta lista de archivos sobrantes (selecciónala y cópiala):', { value: l, ok: 'Cerrar' }); } }
async function fpsOf(it) {
  if (it.fps != null) return it.fps;
  const v = h('video', { muted: true, playsInline: true, preload: 'auto' }), url = URL.createObjectURL(it.file);
  try {
    if (!v.requestVideoFrameCallback) return it.fps = 0;
    v.src = url; await wait(v, 'loadeddata'); const ts = [];
    await new Promise(res => { const t = setTimeout(res, 3000), tick = (_, m) => { ts.push(m.mediaTime); if (ts.length >= 40) { clearTimeout(t); res(); } else v.requestVideoFrameCallback(tick); }; v.requestVideoFrameCallback(tick); v.play().catch(res); });
    v.pause(); const d = ts.slice(1).map((x, i) => x - ts[i]).filter(x => x > 0).sort((a, b) => a - b);
    return it.fps = d.length >= 5 ? Math.round(100 / d[d.length >> 1]) / 100 : 0;
  } catch (_) { return it.fps = 0; } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
}
const fpsText = i => !i.video ? '—' : i.fps == null ? 'Calculando…' : i.fps ? i.fps + ' fps' : 'No disponible en este navegador';
const fmtT = t => { t = Math.round(t); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
const likeness = (a, b) => {
  let best = null;
  for (const c of align(a, b)) {
    const n = c.pairs.length; if (n < (a.video ? 2 : 1)) continue;
    const sim = c.pairs.reduce((t, [x, y]) => t + ncc(x, y), 0) / n, score = sim * Math.min(1, n / 4);
    if (!best || score > best.score) best = { score, sim, shared: c.shared };
  }
  return best ? Math.round(Math.max(0, best.sim) * 100) + ' %' + (a.video ? ' en ' + fmtDur(best.shared) + ' en común' : '') : 'sin fotogramas comparables';
};
const cmpDlg = h('dialog', { className: 'mm-full' }); cmpDlg.setAttribute('aria-label', 'Comparar archivos'); document.body.append(cmpDlg);
let cmpUrls = [], cmpFs = null;
const cmpFree = () => { cmpDlg.querySelectorAll('video').forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); }); cmpUrls.forEach(u => URL.revokeObjectURL(u)); cmpUrls = []; cmpDlg.replaceChildren(); };
cmpDlg.addEventListener('close', () => { cmpFree(); stageFn = null; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); });
document.addEventListener('fullscreenchange', () => { if (cmpFs) cmpFs.textContent = document.fullscreenElement ? 'Salir de pantalla completa' : 'Pantalla completa'; });
const parseT = txt => { const p = txt.trim().split(':').map(Number); return !p.length || p.some(x => !Number.isFinite(x)) ? NaN : p.reduce((a, x) => a * 60 + x, 0); };
const clock = t => { t = Math.round(+t); const hh = Math.floor(t / 3600), mm = Math.floor(t % 3600 / 60); return (hh ? hh + ':' + p2(mm) : mm) + ':' + p2(t % 60); };
function compare(g) {
  const L = g.filter(i => items.includes(i)).slice(0, 4); if (L.length < 2) return;
  cmpFree(); stageFn = () => compare(g);
  const urls = cmpUrls = L.map(i => URL.createObjectURL(i.file)), tag = k => String.fromCharCode(65 + k), cmpStatus = h('span', { className: 'help' });
  const vids = L.map((it, k) => h(it.video ? 'video' : 'img', it.video ? { src: urls[k], muted: true, playsInline: true, preload: 'metadata' } : { src: urls[k], alt: it.file.name }));
  const vv = vids.filter(m => m.localName === 'video'), maxDur = Math.max(0, ...L.map(i => i.duration || 0));
  /* datos y acciones */
  const rows = [['Archivo', i => i.file.webkitRelativePath || i.file.name, 0], ['Tamaño', i => fmtSize(i.file.size)], ['Duración', i => i.video ? fmtDur(i.duration) : '—'], ['Resolución', i => i.w + '×' + i.h], ['Fotogramas por segundo', fpsText], ['Formato', i => ((i.file.name.match(/\.([^.]+)$/) || [, ''])[1] || '?').toUpperCase() + (i.file.type ? ' · ' + i.file.type : '')], ['Velocidad de datos', i => i.video && i.duration ? fmtRate(i.file.size * 8 / i.duration) : '—'], ['Modificado', i => fmtDate(i.file.lastModified), 0], ['Parecido visual con el A', (i, k) => k ? likeness(L[0], i) : '—', 0]];
  const vals = rows.map(([, fn]) => L.map((it, k) => fn(it, k))), fpsTd = [];
  const cols = L.map((it, k) => h('div', { className: 'mm-col' }, h('strong', { textContent: tag(k) }), h('table', {}, ...rows.map(([lab, , mark], r) => h('tr', {}, h('th', { textContent: lab }), ((td) => { if (r === 4) fpsTd[k] = td; return td; })(h('td', { textContent: vals[r][k], className: r !== 4 && mark !== 0 && new Set(vals[r]).size > 1 ? 'mm-diff' : '' }))))),
    btn('Conservar este y quitar los demás', async () => { if (await removeMany(L.filter(x => x !== it), (L.length - 1) + ' archivos de esta comparación')) cmpDlg.close(); }), btn('Quitar este', async () => { if (await drop(it)) cmpDlg.close(); })));
  const data = h('details', { className: 'mm-data' }, h('summary', { textContent: 'Datos de cada archivo y acciones (las diferencias aparecen resaltadas)' }), h('div', { className: 'mm-cols' }, ...cols));
  /* lado a lado, con zoom sincronizado */
  const zoom = h('input', { type: 'range', min: 1, max: 6, step: .1, value: 1 }); zoom.setAttribute('aria-label', 'Zoom');
  let ox = 50, oy = 50; const applyZoom = () => vids.forEach(m => { m.style.transformOrigin = ox + '% ' + oy + '%'; m.style.transform = +zoom.value > 1 ? 'scale(' + zoom.value + ')' : ''; }); zoom.oninput = applyZoom;
  const cells = vids.map((m, k) => { const c = h('div', { className: 'mm-cell' }, m, h('div', { className: 'mm-cap', textContent: tag(k) + ' · ' + L[k].file.name + ' · ' + L[k].w + '×' + L[k].h })); c.addEventListener('pointermove', e => { if (+zoom.value <= 1) return; const r = c.getBoundingClientRect(); ox = (e.clientX - r.left) / r.width * 100; oy = (e.clientY - r.top) / r.height * 100; applyZoom(); }); return c; });
  const side = h('div', { className: 'mm-side', style: '--r:' + (L.length > 2 ? 2 : 1) + ';--rm:' + L.length }, ...cells);
  const off = L.map(() => 0), offIn = [], tAt = (k, t) => Math.max(0, Math.min(t + off[k], (L[k].duration || 0) - .05));
  const seekAll = t => L.forEach((it, k) => { if (it.video) vids[k].currentTime = tAt(k, t); });
  const move = p => seekAll(maxDur * p / 100);
  const pos = h('input', { type: 'range', min: 0, max: maxDur || 1, step: .1, value: 0, oninput: e => { vv.forEach(v => v.pause()); seekAll(+e.target.value); } }); pos.setAttribute('aria-label', 'Posición en todos los videos');
  const sideCtl = h('div', { className: 'mm-ctl' }, ...(vv.length ? [btn('▶ Todos', () => { seekAll(+pos.value); vv.forEach(v => v.play().catch(() => {})); }), btn('⏸ Todos', () => vv.forEach(v => v.pause())), ...[10, 30, 50, 70, 90].map(p => btn(p + ' %', () => { move(p); pos.value = maxDur * p / 100; })), pos] : []), h('label', {}, 'Zoom ', zoom));
  /* cortina de fotogramas: mismo instante en A y B, con un divisor que se arrastra */
  const selA = opt('Archivo A', L.map((it, k) => [k, tag(k) + ' · ' + it.file.name])), selB = opt('Archivo B', L.map((it, k) => [k, tag(k) + ' · ' + it.file.name])); selB.value = '1';
  const hv = L.map((it, k) => it.video ? h('video', { src: urls[k], muted: true, playsInline: true, preload: 'auto' }) : null);
  const cA = h('canvas'), cB = h('canvas'), line = h('div', { className: 'mm-line' }), capA = h('div', { className: 'mm-cap' }), capB = h('div', { className: 'mm-cap mm-capr' });
  const wrap = h('div', { className: 'mm-cwrap' }, cA, cB, line, capA, capB), curtain = h('div', { className: 'mm-curtain' }, wrap);
  const fit = () => { if (!cA.width) return; const sc = Math.min(curtain.clientWidth / cA.width, curtain.clientHeight / cA.height); wrap.style.width = cA.width * sc + 'px'; wrap.style.height = cA.height * sc + 'px'; };
  new ResizeObserver(fit).observe(curtain);
  Object.entries({ role: 'slider', tabindex: '0', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '50', 'aria-label': 'Divisor entre A y B: arrástralo o usa las flechas' }).forEach(([k, v]) => line.setAttribute(k, v));
  line.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setX(+line.getAttribute('aria-valuenow') + (e.key === 'ArrowLeft' ? -2 : 2)); } });
  const setX = v => { v = Math.max(0, Math.min(100, v)); cB.style.clipPath = 'inset(0 0 0 ' + v + '%)'; line.style.setProperty('--kt', v > 90 ? '-100%' : v < 10 ? '0%' : '-50%'); line.style.left = 'calc(' + v + '% - 1.5px)'; line.setAttribute('aria-valuenow', String(Math.round(v))); };
  const drag = e => { const r = wrap.getBoundingClientRect(); setX((e.clientX - r.left) / r.width * 100); };
  wrap.addEventListener('pointerdown', e => { wrap.setPointerCapture(e.pointerId); drag(e); wrap.onpointermove = drag; }); wrap.addEventListener('pointerup', () => { wrap.onpointermove = null; });
  const timeTxt = h('input', { type: 'text', value: '0:00', size: 7, inputMode: 'numeric', onchange: () => { const t = parseT(timeTxt.value); if (Number.isFinite(t)) time.value = Math.min(Math.max(t, 0), maxDur); timeTxt.value = clock(time.value); render(); } }); timeTxt.setAttribute('aria-label', 'Momento (minutos:segundos)');
  const time = h('input', { type: 'range', min: 0, max: maxDur || 1, step: .1, value: 0, oninput: () => { timeTxt.value = clock(time.value); render(); } }); time.setAttribute('aria-label', 'Momento del fotograma');
  const nudge = d => btn((d > 0 ? '+' : '−') + Math.abs(d) + ' s', () => { time.value = Math.min(Math.max(+time.value + d, 0), maxDur); timeTxt.value = clock(time.value); render(); });
  const frame = async (k, t) => { const v = hv[k]; if (!v) return vids[k]; if (v.readyState < 1) await wait(v, 'loadedmetadata'); const tt = Math.min(Math.max(0, t), Math.max(0, (v.duration || 0) - .05)); if (Math.abs(v.currentTime - tt) > .001) { const sk = wait(v, 'seeked'); v.currentTime = tt; await sk; } return v; };
  let tok = 0;
  async function render() {
    const my = ++tok, a = +selA.value, b = +selB.value, cw = L[a].w, ch = L[a].h; cmpStatus.textContent = 'Cargando fotogramas…';
    try {
      const [fa, fb] = await Promise.all([frame(a, +time.value + off[a]), frame(b, +time.value + off[b])]); if (my !== tok) return;
      cA.width = cB.width = cw; cA.height = cB.height = ch;
      const ga = cA.getContext('2d'), gb = cB.getContext('2d'); gb.fillStyle = '#000'; gb.fillRect(0, 0, cw, ch); ga.drawImage(fa, 0, 0, cw, ch);
      const sc = Math.min(cw / L[b].w, ch / L[b].h), dw = L[b].w * sc, dh = L[b].h * sc; gb.drawImage(fb, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
      capA.textContent = tag(a) + ' · ' + L[a].file.name; capB.textContent = tag(b) + ' · ' + L[b].file.name; fit(); cmpStatus.textContent = 'Fotograma en ' + (+time.value).toFixed(1) + ' s (' + fmtDur(+time.value) + ')';
    } catch (e) { if (my === tok) cmpStatus.textContent = 'No pude leer el fotograma: ' + e.message; }
  }
  selA.addEventListener('change', render); selB.addEventListener('change', render);
  const curtainCtl = h('div', { className: 'mm-ctl' }, h('label', {}, 'A ', selA), h('label', {}, 'B ', selB), nudge(-1), nudge(-.1), time, timeTxt, nudge(.1), nudge(1));
  const sig16 = src => { x16.drawImage(src, 0, 0, 16, 16); const d = x16.getImageData(0, 0, 16, 16).data, g = []; for (let i = 0; i < d.length; i += 4) g.push(d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11); return g; };
  const dist16 = (p, q) => p.reduce((t, v, i) => t + Math.abs(v - q[i]), 0) / p.length;
  let aTok = 0;
  const refresh = () => { if (curtain.hidden) seekAll(+pos.value); else render(); };
  async function autoAlign(k) {
    if (!hv[0] || !hv[k]) { cmpStatus.textContent = 'La alineación automática solo funciona entre videos.'; return; }
    const T = curtain.hidden ? +pos.value : +time.value, my = ++aTok;
    try {
      cmpStatus.textContent = 'Buscando en ' + tag(k) + ' el mismo momento que ' + tag(0) + ' en ' + clock(T) + '…';
      const ref = sig16(await frame(0, T + off[0]));
      if (Math.max(...ref) - Math.min(...ref) < 25) { cmpStatus.textContent = 'Ese fotograma es casi uniforme (negro o liso). Elige un momento con imagen y vuelve a alinear.'; return; }
      const dur = L[k].duration, c = T + off[0], lo = Math.max(0, c - 10), hi = Math.min(dur - .05, c + 10), n = Math.max(1, Math.ceil((hi - lo) / .5));
      let best = [Infinity, c]; const tryT = async t => { const d = dist16(ref, sig16(await frame(k, t))); if (d < best[0]) best = [d, t]; };
      for (let i = 0; i <= n; i++) { if (my !== aTok) return; cmpStatus.textContent = 'Buscando… ' + Math.round(i / n * 80) + ' %'; await tryT(Math.min(hi, lo + i * .5)); }
      const c2 = best[1]; for (let t = Math.max(0, c2 - .5); t <= Math.min(dur - .05, c2 + .5); t += .05) { if (my !== aTok) return; await tryT(t); }
      off[k] = Math.round((best[1] - T) * 100) / 100; offIn[k].value = off[k];
      cmpStatus.textContent = 'Desfase de ' + tag(k) + ': ' + (off[k] > 0 ? '+' : '') + off[k] + ' s · ' + (best[0] > 12 ? 'no coincide bien (diferencia ' + best[0].toFixed(1) + '), revisa a ojo' : 'buen ajuste');
      refresh();
    } catch (e) { cmpStatus.textContent = 'No pude alinear: ' + e.message; }
  }
  const alignable = L[0].video && L.some((it, k) => k && it.video);
  L.forEach((it, k) => { if (k) offIn[k] = h('input', { type: 'number', step: .1, value: 0, onchange: () => { off[k] = +offIn[k].value || 0; refresh(); } }); });
  const alignRow = h('div', { className: 'mm-ctl', hidden: !alignable }, h('strong', { textContent: 'Alinear:' }), ...L.flatMap((it, k) => k && it.video ? [h('label', {}, 'Desfase ' + tag(k) + ' (s) ', offIn[k]), btn('Alinear ' + tag(k) + ' con ' + tag(0) + ' automáticamente', () => autoAlign(k))] : []), h('small', { textContent: 'Si uno empieza antes o después, el desfase hace que el mismo momento coincida. Primero elige un momento con imagen.' }));
  const tabS = btn('Lado a lado', () => show(false)), tabC = btn('Cortina de fotogramas', () => show(true));
  const show = c => { side.hidden = sideCtl.hidden = c; curtain.hidden = curtainCtl.hidden = !c; tabS.setAttribute('aria-pressed', String(!c)); tabC.setAttribute('aria-pressed', String(c)); vv.forEach(v => v.pause()); if (c) render(); else cmpStatus.textContent = 'Pasa el dedo o el cursor por un video con zoom para mirar el mismo detalle en todos.'; };
  cmpFs = document.fullscreenEnabled && cmpDlg.requestFullscreen ? btn('Pantalla completa', () => document.fullscreenElement ? document.exitFullscreen() : cmpDlg.requestFullscreen().catch(() => {})) : null;
  cmpDlg.append(h('div', { className: 'mm-top' }, h('strong', { textContent: 'Comparar ' + L.length + ' archivos' }), h('div', { className: 'mm-seg' }, tabS, tabC), ...(cmpFs ? [cmpFs] : []), btn('✕ Cerrar', () => cmpDlg.close())), alignRow, sideCtl, curtainCtl, cmpStatus, h('div', { className: 'mm-main' }, side, curtain), data);
  setX(50); show(false); if (!cmpDlg.open) cmpDlg.showModal();
  (async () => { for (let k = 0; k < L.length; k++) { if (!L[k].video) continue; await fpsOf(L[k]); if (!fpsTd[k] || !fpsTd[k].isConnected) return; fpsTd[k].textContent = fpsText(L[k]); } const t = L.map(fpsText), d = L.some(i => i.video) && new Set(t).size > 1; fpsTd.forEach(td => { if (td.isConnected) td.className = d ? 'mm-diff' : ''; }); })();
}
const card = (it, list, tag) => h('div', { className: 'mm-item' }, h('button', { type: 'button', className: 'mm-card', onclick: () => open(list, list.indexOf(it)) }, h('img', { src: it.thumb, alt: '' }), h('span', { textContent: (it.file.webkitRelativePath || it.file.name) }), h('small', { textContent: info(it) }), ...(tag ? [h('small', { className: 'mm-tag', textContent: '★ Sugerido: ' + tag })] : [])), h('button', { type: 'button', className: 'btn mm-del', textContent: '✕', title: 'Quitar de Mis archivos', 'aria-label': 'Quitar ' + it.file.name + ' de Mis archivos', onclick: () => drop(it) }));
function clearStage() { stageFn = null; for (const v of stage.querySelectorAll('video,img')) { v.pause?.(); if (v.src.startsWith('blob:')) URL.revokeObjectURL(v.src); } stage.replaceChildren(); }
function open(list, i) {
  clearStage(); shown = list; at = (i + list.length) % list.length; const it = list[at]; stageFn = () => open(list, at);
  stage.append(h(it.video ? 'video' : 'img', { src: URL.createObjectURL(it.file), controls: true, alt: it.file.name }), h('div', { className: 'mm-vinfo' }, h('span', { textContent: (at + 1) + '/' + list.length + ' · ' + it.file.name + ' · ' + info(it) }), btn('✕ Cerrar', clearStage)), h('div', { className: 'mm-nav' }, btn('◀', () => open(list, at - 1)), btn('Quitar de Mis archivos', () => drop(it)), btn('▶', () => open(list, at + 1))));
  stage.scrollIntoView({ block: 'nearest' });
}
let dups = null, dupsSet = new Set(), view = 'list';
const isReady = () => !!dups && items.every(i => dupsSet.has(i));
const live = () => { const a = new Set(items); return (dups || []).map(({ exact, g }) => ({ exact, g: g.filter(i => a.has(i)) })).filter(x => x.g.length > 1); };
const sig = () => items.map(i => i.id).join(',');
const pass = i => { const q = text.value.toLowerCase(); return (!kind.value || (kind.value === 'v') === i.video) && (!min.value || i.duration >= +min.value * durUnit()[1]) && (!max.value || i.duration <= +max.value * durUnit()[1]) && (!mb.value || i.file.size >= mb.value * sizeUnit()[1]) && (!height.value || i.h >= +height.value) && (i.file.name + ' ' + i.file.type).toLowerCase().includes(q); };
let desc = false;
const sortKey = { name: i => i.file.name, size: i => i.file.size, duration: i => i.duration, h: i => i.w * i.h, rate: qual, date: i => i.file.lastModified, count: i => i.file.name };
const order = (a, b) => { const k = sortKey[sort.value] || sortKey.name, x = k(a), y = k(b), c = typeof x === 'string' ? x.localeCompare(y, undefined, { numeric: true }) : x - y; return desc ? -c : c; };
const dirLabel = () => sort.value === 'name' || sort.value === 'count' && false ? (desc ? 'Z → A' : 'A → Z') : desc ? 'Mayor → menor' : 'Menor → mayor';
function draw(quiet) {
  const ready = isReady(), L = live(); if (view === 'dups' && (!ready || !L.length)) view = 'list'; const dv = view === 'dups';
  banner.hidden = !dv; let n;
  if (dv) {
    const groups = L.map(({ exact, g }) => ({ exact, g: g.filter(pass).sort(order) })).filter(x => x.g.length > 1).sort((A, B) => (sort.value === 'count' ? (desc ? B.g.length - A.g.length : A.g.length - B.g.length) : order(A.g[0], B.g[0])) || (B.exact - A.exact));
    grid.replaceChildren(...groups.flatMap(({ exact, g }) => { const b = best(g); return [h('h3', { textContent: (exact ? 'Duplicados exactos (mismos bytes)' : 'Posibles coincidencias (revísalas)') + ': ' + g.length }), h('div', { className: 'mm-gact' }, btn('Comparar', () => compare(g), 'btn primary'), btn('Quitar los demás y conservar el sugerido', () => removeMany(g.filter(i => i !== b), (g.length - 1) + ' archivos de este grupo'))), ...g.map(i => card(i, g, i === b && why(g, b)))]; })); n = groups.length;
  } else { const list = items.filter(pass).sort(order); grid.replaceChildren(...list.map(i => card(i, list))); n = list.length; }
  empty.hidden = !!items.length || busy || syncing; empty.textContent = scope === 'sel' ? 'No hay imágenes ni videos seleccionados. Marca archivos en la lista o cambia a «Todos».' : 'No hay imágenes ni videos en «Mis archivos».';
  if (!quiet && !busy && !syncing) status.textContent = dv ? (n ? n + ' grupos con los filtros actuales' : 'No hay duplicados con los filtros actuales') : n + ' de ' + items.length + ' archivos' + (ready ? ' · ' + L.length + ' grupos de duplicados' : '') + (items.length && !n ? ' · Ningún archivo coincide con los filtros' : '');
}
const media = f => /^(image|video)\//.test(f.type) || /\.(mkv|mov|m4v|avif|heic)$/i.test(f.name);
let scope = 'all', again = false, syncing = false;
const want = () => { const W = Visor.workspace, all = W.entries.filter(e => media(e.file)); return scope === 'sel' ? all.filter(e => W.isSelected(e.id)) : all; };
async function sync() {
  if (syncing) { again = true; return; }
  syncing = true; setBusy(true); stop = false; let bad = 0, n = 0;
  const w = want(), ids = new Set(Visor.workspace.entries.map(e => e.id)); for (const k of [...cache.keys()]) if (!ids.has(k)) cache.delete(k);
  const rebuild = () => { items = w.map(e => cache.get(e.id)).filter(Boolean); };
  const todo = w.filter(e => !cache.has(e.id)); rebuild();
  for (const e of todo) {
    if (stop) break;
    status.textContent = 'Analizando ' + (++n) + ' de ' + todo.length + '…';
    try {
      let r = keep() ? await idb('readonly', s => s.get(keyOf(e))).catch(() => null) : null;
      if (r && r.v !== 3) r = null;
      if (!r) { r = await probe(e.file); if (keep()) idb('readwrite', s => s.put({ video: r.video, duration: r.duration, w: r.w, h: r.h, s: r.s, e: r.e, v: r.v, thumb: r.thumb }, keyOf(e))).then(stats).catch(() => {}); }
      cache.set(e.id, Object.assign(r, { file: e.file, id: e.id }));
    } catch (err) { if (err.message !== 'stop') bad++; }
    if (n % 4 === 0) { rebuild(); draw(true); }
  }
  rebuild(); syncing = false;
  setBusy(false); draw(); arm();
  if (bad) status.textContent += ' · ' + bad + ' no compatibles con este navegador';
  syncing = false;
  if (again) { again = false; sync(); }
}
async function computeDups(auto) {
  if (busy) return; const snap = items.slice();
  if (snap.length < 2) { dups = []; dupsSet = new Set(snap); return; }
  setBusy(true); stop = false; const groups = [], used = new Set();
  try {
    for (const exact of [true, false]) for (let i = 0; i < snap.length && !stop; i++) {
      const a = snap[i]; if (used.has(a)) continue;
      status.textContent = (auto ? 'Buscando duplicados en segundo plano… ' : exact ? 'Comparando bytes ' : 'Comparando fotogramas ') + (i + 1) + ' de ' + snap.length;
      const g = [a];
      for (const b of snap.slice(i + 1)) if (!used.has(b) && (exact ? await same(a.file, b.file) : similar(a, b))) g.push(b);
      if (g.length > 1) { g.forEach(x => used.add(x)); groups.push({ exact, g }); }
      await new Promise(r => setTimeout(r));
    }
    if (!stop) { dups = groups; dupsSet = new Set(snap); }
  } catch (e) { status.textContent = 'No se pudo comparar: ' + e.message; }
  setBusy(false);
}
async function duplicates() {
  if (busy) return;
  if (!isReady()) await computeDups(false);
  if (isReady()) { view = 'dups'; draw(); ui(); } else { draw(); ui(); }
}
const f = (label, ...c) => h('label', { className: 'mm-f' }, h('span', { textContent: label }), ...c);
const durLbl = h('span'), sizeLbl = h('span');
const seg = (a, b, key) => h('div', { className: 'mm-seg', role: 'group' }, ...[a, b].map(([v, t]) => { const x = btn(t, () => { scope = v; ui(); sync(); }); x.dataset.v = v; return x; }));
const scopeSeg = seg(['sel', 'Seleccionados'], ['all', 'Todos'], 'scope');
const dirBtn = btn(dirLabel(), () => { desc = !desc; dirBtn.textContent = dirLabel(); draw(); }); dirBtn.title = 'Cambiar el sentido del orden';
sort.addEventListener('input', () => { desc = sort.value !== 'name'; dirBtn.textContent = dirLabel(); });
const sortWrap = h('div', { className: 'mm-sort' }, h('span', { textContent: 'Ordenar por' }), sort, dirBtn);
const stopBtn = btn('Detener', () => { stop = true; stopBtn.disabled = true; status.textContent = 'Deteniendo…'; }), dupBtn = btn('Buscar duplicados', duplicates), clearF = btn('Limpiar filtros', () => { for (const c of [min, max, mb, height, text]) c.value = ''; kind.value = ''; draw(); });
const filters = h('details', { className: 'mm-filters', open: true }, h('summary', { textContent: 'Filtros y orden' }), h('div', { className: 'mm-fgrid' }, f('Tipo', kind), h('label', { className: 'mm-f' }, durLbl, h('div', { className: 'mm-pair' }, min, h('span', { textContent: '–', 'aria-hidden': 'true' }), max)), h('label', { className: 'mm-f' }, sizeLbl, mb), f('Alto mínimo (px)', height), f('Buscar', text)), clearF);
const autoBox = h('input', { type: 'checkbox', checked: true, onchange: () => { try { localStorage.setItem('sr-mm-auto', autoBox.checked ? '1' : '0'); } catch (_) {} arm(); } });
try { autoBox.checked = localStorage.getItem('sr-mm-auto') !== '0'; } catch (_) {}
const BG = 'sr-mm-bg', bgBox = h('input', { type: 'checkbox', checked: false, onchange: () => { try { localStorage.setItem(BG, bgBox.checked ? '1' : '0'); } catch (_) {} if (bgBox.checked) bgSync(); } });
try { bgBox.checked = localStorage.getItem(BG) === '1'; } catch (_) {}
const bgSync = () => { const k = scope; scope = 'all'; sync(); scope = k; };
const keepBox = h('input', { type: 'checkbox', checked: keep(), onchange: () => { try { localStorage.setItem(KEEP, keepBox.checked ? '1' : '0'); } catch (_) {} stats(); } });
const saved = h('p', { className: 'help' });
async function stats() { try { const all = await idb('readonly', s => s.getAll()); saved.textContent = all.length ? all.length + ' análisis guardados (≈ ' + Math.max(1, Math.round(all.reduce((a, r) => a + (r.thumb ? r.thumb.length : 0) + 200, 0) / 1024)) + ' KB).' : 'No hay análisis guardados.'; } catch (_) { saved.textContent = ''; } }
const fsel = (key, label, list, after) => { const x = opt(label, list); x.value = fmt[key]; x.addEventListener('change', () => { fmt[key] = x.value; try { localStorage.setItem(FMT, JSON.stringify(fmt)); } catch (_) {} if (after) after(); applyFmt(); }); return x; };
const resetUnits = () => { min.value = max.value = mb.value = ''; };
const fmtGrid = h('div', { className: 'mm-fgrid' },
  f('Duración', fsel('dur', 'Formato de duración', [['auto', 'Automático (1:05 · 1:02:03)'], ['text', 'Texto (1 h 2 min 3 s)'], ['sec', 'Segundos'], ['min', 'Minutos'], ['hours', 'Horas']], resetUnits)),
  f('Tamaño', fsel('size', 'Formato de tamaño', [['auto', 'Automático (KB, MB, GB)'], ['mb', 'Megabytes'], ['gb', 'Gigabytes']], resetUnits)),
  f('Fecha', fsel('date', 'Formato de fecha', [['local', 'Del sistema'], ['iso', 'Año-mes-día']])),
  f('Velocidad de datos', fsel('rate', 'Unidad de velocidad', [['kbps', 'kbps'], ['mbps', 'Mbps']])));
function applyFmt() { durLbl.textContent = 'Duración (' + durUnit()[0] + ')'; sizeLbl.textContent = 'Tamaño mínimo (' + sizeUnit()[0] + ')'; draw(); if (stageFn) stageFn(); }
const memory = h('details', { className: 'mm-filters' }, h('summary', { textContent: 'Opciones y memoria' }), h('p', { className: 'help', textContent: 'Cómo se muestran los datos (los filtros usan las mismas unidades):' }), fmtGrid, h('label', {}, autoBox, ' Buscar duplicados automáticamente tras 5 segundos sin tocar nada'), h('label', {}, bgBox, ' Analizar los archivos en segundo plano en cuanto los añades (así el visor ya los tiene analizados; gasta batería y procesador)'), h('p', { className: 'help', textContent: 'Mientras no cierres la aplicación, lo ya analizado se conserva aunque cambies de pantalla. Si lo activas, también se guarda en este dispositivo (miniaturas y huellas, unos 8 KB por archivo) para no volver a analizar los mismos archivos; no guarda los archivos.' }), h('label', {}, keepBox, ' Recordar análisis en este dispositivo'), saved, btn('Borrar análisis guardados', async () => { if (await window.Visor.ui.confirm('¿Borrar todos los análisis guardados? Se volverán a calcular cuando hagan falta.')) { await idb('readwrite', s => s.clear()).catch(() => {}); stats(); } }));
const banner = h('div', { className: 'alert warn mm-banner', hidden: true }, 'Mostrando solo duplicados. ', btn('Ver todos', () => { view = 'list'; draw(); ui(); }), btn('Quitar sobrantes exactos', bulkExact), btn('Copiar lista de sobrantes', copyList), h('small', { textContent: 'Quitar solo los saca de esta lista: para borrarlos de tu celular o carpeta hazlo desde tu gestor de archivos (usa «Copiar lista»).' }));
const empty = h('p', { className: 'help', hidden: true });
function ui() {
  stopBtn.hidden = !busy; if (!busy) stopBtn.disabled = false; dupBtn.disabled = busy || items.length < 2 || (isReady() && !live().length);
  const ready = isReady(), L = live(); dupBtn.textContent = busy ? 'Trabajando…' : ready ? (L.length ? 'Ver duplicados (' + L.length + ')' : 'Sin duplicados') : 'Buscar duplicados'; dupBtn.title = busy ? 'Espera a que termine o pulsa Detener' : items.length < 2 ? 'Hacen falta al menos dos archivos' : '';
  for (const b of scopeSeg.children) b.setAttribute('aria-pressed', String(b.dataset.v === scope));
}
dlg.append(h('div', { className: 'mm-top' }, h('h2', { textContent: 'Visor multimedia' }), btn('✕', () => dlg.close())), h('p', { className: 'help', textContent: 'Muestra las imágenes y videos de «Mis archivos». Añádelos con «Añadir archivos» como siempre.' }), h('div', { className: 'btns mm-bar' }, scopeSeg, dupBtn, stopBtn, sortWrap), filters, memory, banner, status, empty, stage, grid);
for (const c of [kind, sort, min, max, mb, height, text]) c.addEventListener('input', () => draw());
let idle;
function arm() { clearTimeout(idle); if (!dlg.open || !autoBox.checked) return; idle = setTimeout(async () => { if (!dlg.open) return; if (busy) return arm(); if (items.length > 1 && !isReady()) { await computeDups(true); draw(); ui(); } }, 5000); }
for (const ev of ['pointerdown', 'keydown', 'input', 'wheel', 'touchstart']) dlg.addEventListener(ev, arm, true);
dlg.addEventListener('close', () => { if (!bgBox.checked) stop = true; clearTimeout(idle); clearStage(); });
dlg.addEventListener('keydown', e => { if (stage.firstChild && !e.target.matches('input,select,video') && /^Arrow(Left|Right)$/.test(e.key)) open(shown, at + (e.key === 'ArrowLeft' ? -1 : 1)); });
Visor.on('change', () => { if (dlg.open) sync(); else if (bgBox.checked) bgSync(); });
document.body.append(dlg);
const ref = document.querySelector('#pj-open') || document.querySelector('header button');
const entry = h('button', { type: 'button', className: ref ? ref.className : 'btn', title: 'Ver imágenes y videos de Mis archivos', onclick: () => { scope = Visor.workspace.entries.some(e => media(e.file) && Visor.workspace.isSelected(e.id)) ? 'sel' : 'all'; ui(); dlg.showModal(); sync(); } }); entry.setAttribute('aria-label', 'Visor multimedia'); entry.append(h('span', { textContent: '▶', 'aria-hidden': 'true' }), h('span', { className: 'hd-t', textContent: ' Visor' }));
(ref ? ref.parentNode : document.body).append(entry); ui(); stats(); applyFmt();
})();
