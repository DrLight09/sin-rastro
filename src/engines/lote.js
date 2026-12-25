
/* ============================== Limpiar varios archivos ============================== */
(function () {
'use strict';
const q = s => document.querySelector(s);
const body = document.body, h1 = q('header h1'), lede = q('header .lede'), tab = q('#m-batch');
const items = [];   // { file, state: 'wait'|'busy'|'ok'|'skip'|'err', msg, out, name }
let running = false, lastZip = null, paused = false, stop = false, saved = true;
const unsaved = () => !saved && items.some(i => i.out);

function leave() { body.classList.remove('mode-batch'); tab.setAttribute('aria-pressed', 'false'); }
['#m-meta', '#m-tools'].forEach(s => q(s).addEventListener('click', leave));
tab.addEventListener('click', () => {
  q('#m-meta').click();
  body.classList.add('mode-batch'); tab.setAttribute('aria-pressed', 'true'); q('#m-meta').setAttribute('aria-pressed', 'false');
  h1.textContent = 'Limpiar varios'; lede.textContent = 'Quita los metadatos de muchos archivos de una vez y descárgalos juntos en un ZIP.';
  document.title = 'Limpiar varios archivos — sin conexión';
});
['dragenter', 'dragover', 'dragleave', 'drop'].forEach(t => addEventListener(t, e => {
  if (!body.classList.contains('mode-batch')) return;
  e.preventDefault();
  if (!(e.target.closest && e.target.closest('.bdrop'))) { e.stopImmediatePropagation(); if (t === 'drop' && e.dataTransfer) add([...e.dataTransfer.files]); }
}, true));

const list = q('#blist'), go = q('#bgo'), clearBtn = q('#bclear'), bmsg = q('#bmsg');
const input = h('input', { type: 'file', multiple: true, hidden: true });
const drop = q('#bdrop');
drop.after(input);
drop.addEventListener('click', () => input.click());
input.addEventListener('change', () => { add([...input.files]); input.value = ''; });
drop.addEventListener('dragover', () => drop.classList.add('over'));
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', e => { drop.classList.remove('over'); add([...e.dataTransfer.files]); });

window.__batch = { add: fs => add(fs), set: fs => {
  if (running) return;
  const k = f => f.name + '|' + f.size + '|' + f.lastModified, keep = new Set(fs.map(k));
  // Cambiar la selección no descarta resultados sin descargar; vaciar (lista vacía) ya pasó por guard()
  for (let i = items.length - 1; i >= 0; i--) if (!fs.length || (!keep.has(k(items[i].file)) && !(items[i].out && !saved))) items.splice(i, 1);
  if (!fs.length) saved = true;
  bmsg.replaceChildren(); add(fs);
}, guard: async () => {
  if (running) return false;
  if (unsaved() && !await window.Visor.ui.confirm('Hay archivos limpios que aún no has descargado. Si continúas se perderán. ¿Descartarlos?')) return false;
  saved = true; return true;
} };
addEventListener('beforeunload', e => { if (running || unsaved()) { e.preventDefault(); e.returnValue = ''; } });
function add(fs) {
  if (running) return;
  window.Visor && Visor.workspace.add(fs, { quiet: true });
  for (const f of fs) if (!items.some(i => i.file.name === f.name && i.file.size === f.size && i.file.lastModified === f.lastModified)) items.push({ file: f, state: 'wait', msg: '' });
  lastZip = null; draw();
}
const mk = (text, fn) => h('button', { type: 'button', class: 'btn', hidden: true, onclick: fn }, text);
const pauseBtn = mk('Pausar', () => { paused = !paused; draw(); });
const stopBtn = mk('Detener', () => { stop = true; paused = false; draw(); });
const dlBtn = mk('Descargar resultados', () => send());
const why = h('p', { class: 'help', id: 'bwhy', hidden: true }, '«Vaciar» estará disponible cuando termine la limpieza o la detengas.');
go.after(pauseBtn, stopBtn, dlBtn); go.parentNode.after(why);
async function send() {
  try { if ((await deliver()) === false) return false; saved = true; return true; }
  catch (e) { console.error(e); bmsg.append(h('p', { class: 'alert err' }, 'No pude preparar la descarga: ' + e.message + '. Los resultados siguen aquí.')); return false; }
}
clearBtn.addEventListener('click', async () => { if (!(await window.__batch.guard())) return; items.length = 0; bmsg.replaceChildren(); draw(); });

const LABEL = { wait: 'En espera', busy: 'Limpiando…', ok: 'Limpio', skip: 'Sin cambios', err: 'No se pudo' };
function draw() {
  list.replaceChildren(...items.map((it, k) => h('li', { class: 'frow' },
    h('div', { class: 'nm' }, it.file.name, h('small', null, fmtSize(it.file.size) + (it.msg ? ' · ' + it.msg : ''))),
    h('span', { class: 'tag', text: LABEL[it.state] }),
    it.state === 'wait' || it.state === 'err' || it.state === 'skip' ? h('button', { type: 'button', class: 'mini', 'aria-label': 'Quitar ' + it.file.name, disabled: running, onclick: () => { items.splice(k, 1); draw(); } }, '✕') : null)));
  const todo = items.filter(i => i.state === 'wait').length;
  go.disabled = running || !(todo || items.some(i => i.out));
  go.textContent = todo ? `Limpiar ${todo} ${todo === 1 ? 'archivo' : 'archivos'}` : 'Descargar de nuevo';
  clearBtn.hidden = !items.length; go.hidden = !items.length;
  pauseBtn.hidden = stopBtn.hidden = !running; stopBtn.disabled = stop;
  pauseBtn.textContent = paused ? 'Reanudar' : 'Pausar';
  stopBtn.textContent = stop ? 'Deteniendo tras este archivo…' : 'Detener';
  dlBtn.hidden = running || !todo || !items.some(i => i.out);
  why.hidden = !running;
  for (const b of [clearBtn, q('#sh-clear')]) { b.disabled = running; b.title = running ? 'Detén la limpieza o espera a que termine' : ''; }
}

async function clean(it) {
  if (window.__svg && window.__svg.is(it.file)) {          // SVG: lo limpia el módulo 62-svg.js
    const r = await window.__svg.clean(it.file);
    if (r.skip) { it.state = 'skip'; it.msg = 'no tenía metadatos que quitar'; return; }
    it.out = r.bytes; it.state = 'ok'; it.removed = r.removed; it.left = []; it.msg = r.removed.length + ' ' + (r.removed.length === 1 ? 'cosa quitada' : 'cosas quitadas'); return;
  }
  const { u8, handler, model } = await analyze(it.file);
  const off = new Set(); for (const t of model.toggles) for (const id of t.disables || []) off.add(id);
  const changes = {}, toggles = {};
  for (const f of model.fields) if (!off.has(f.id) && f.value) changes[f.id] = '';
  for (const t of model.toggles) toggles[t.id] = true;
  if (!Object.keys(changes).length && !Object.keys(toggles).length) { it.state = 'skip'; it.msg = 'no tenía metadatos que quitar'; return; }
  const out = await handler.write(u8, model, changes, toggles, { enabled: false });
  const chk = await handler.read(out.bytes, null);
  const left = chk.toggles.filter(t => toggles[t.id]).map(t => t.label);
  const removed = model.toggles.map(t => t.label).concat(model.fields.filter(f => changes[f.id] !== undefined).map(f => 'Campo vaciado: ' + f.label));
  const flags = (chk.findings || []).filter(f => f.level === 'flag').length;
  it.out = out.bytes; it.state = 'ok'; it.removed = removed; it.left = left;
  it.msg = removed.length + ' ' + (removed.length === 1 ? 'cosa quitada' : 'cosas quitadas') + (left.length ? ' · ojo: quedó ' + left.join('; ') : '') + (flags ? ` · ${flags} rastro${flags === 1 ? '' : 's'} que esta limpieza no toca` : '');
}
const dot = n => { const i = n.lastIndexOf('.'); return i > 0 ? [n.slice(0, i), n.slice(i)] : [n, '']; };

async function deliver() {
  const done = items.filter(i => i.out);
  if (!done.length) return;
  const used = new Set(), named = done.map(it => { let [b, e] = dot(it.file.name), n = b + '-limpio' + e, k = 2; while (used.has(n)) n = b + '-limpio-' + k++ + e; used.add(n); return [it, n]; });
  if (named.length === 1) { const [it, n] = named[0]; if (window.Visor && Visor.save) return Visor.save(new Blob([it.out], { type: MIME[extOf(n)] || 'application/octet-stream' }), n, { src: it.file }); return download(it.out, n, MIME[extOf(n)] || 'application/octet-stream'); }
  const zip = new JSZip(), rep = ['Informe de limpieza', '====================', ''];
  for (const [it, n] of named) { zip.file(n, it.out, it.file.lastModified && window.Visor && Visor.zipDate ? { date: Visor.zipDate(it.file.lastModified) } : undefined); rep.push(`${it.file.name} → ${n}`, ...it.removed.map(r => '  - ' + r), ...(it.left.length ? ['  ! No se pudo quitar: ' + it.left.join('; ')] : []), ''); }
  for (const it of items.filter(i => i.state !== 'ok')) rep.push(`${it.file.name}: ${LABEL[it.state]}${it.msg ? ' (' + it.msg + ')' : ''}`);
  zip.file('informe.txt', rep.join('\n'));
  download(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), 'archivos-limpios.zip', 'application/zip');
}

go.addEventListener('click', async () => {
  if (running) return;
  running = true; stop = paused = false; bmsg.replaceChildren(); draw();
  for (const it of items.filter(i => i.state === 'wait')) {
    while (paused && !stop) await new Promise(r => setTimeout(r, 200));
    if (stop) break;
    it.state = 'busy'; it.msg = ''; draw(); await new Promise(r => setTimeout(r));
    try { await clean(it); }
    catch (e) { it.state = 'err'; it.msg = e && e.needPassword ? 'tiene contraseña: ábrelo en la pestaña Metadatos' : (e && e.message) || 'error al leerlo'; console.error(e); }
    if (it.out) saved = false;
  }
  running = false; draw();
  if (stop) { bmsg.append(h('p', { class: 'alert warn' }, 'Limpieza detenida. Lo ya limpiado se conserva: descárgalo o continúa con los pendientes.')); return; }
  const ok = items.filter(i => i.state === 'ok').length, bad = items.filter(i => i.state === 'err').length, skip = items.filter(i => i.state === 'skip').length;
  if (ok && !(await send())) return;
  if (!ok && skip && !bad) { bmsg.append(h('p', { class: 'alert ok' }, 'Ningún archivo tenía metadatos que quitar: ya estaban limpios y no hacía falta descargar nada.')); return; }
  bmsg.append(h('p', { class: 'alert ' + (ok ? 'ok' : 'err') }, ok ? `Listo: ${ok} ${ok === 1 ? 'archivo limpio' : 'archivos limpios'} descargados${skip ? `, ${skip} sin nada que quitar` : ''}${bad ? `, ${bad} con error` : ''}. Los originales no se tocaron.` : 'No se pudo limpiar ningún archivo.'));
});
draw();
})();
