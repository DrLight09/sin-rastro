/* Edición directa: vincula un archivo del disco y guarda sobre él, con aviso, copia para deshacer y detección de cambios externos */
(function () {
'use strict';
const V = window.Visor, links = new Map(), orig = V.save;
const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const btn = (text, onclick, cls = 'btn') => h('button', { type: 'button', className: cls, textContent: text, onclick });
const ext = n => (n.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
const supported = typeof window.showOpenFilePicker === 'function';
const entryOf = f => V.workspace.entries.find(e => e.file === f);
function toast(text, undo) {
  const box = document.querySelector('.toasts'); if (!box) return;
  const el = h('div', { className: 'toast ok' }, h('button', { type: 'button', textContent: text }), ...(undo ? [btn('Deshacer', () => { el.remove(); undo(); })] : []));
  box.append(el); setTimeout(() => el.remove(), 12000);
}
function ask(build) {
  return new Promise(res => { const d = h('dialog', { className: 'pwdlg' }); let val = null; d.append(...build(v => { val = v; d.close(); })); d.addEventListener('close', () => { d.remove(); res(val); }); document.body.append(d); d.showModal(); });
}
async function write(handle, data) { const w = await handle.createWritable(); try { await w.write(data); await w.close(); } catch (e) { await w.abort().catch(() => {}); throw e; } }
async function link(e) {
  try {
    const [handle] = await showOpenFilePicker({ multiple: false });
    const f = await handle.getFile();
    if (f.name !== e.name && !await window.Visor.ui.confirm('El archivo elegido se llama «' + f.name + '», no «' + e.name + '». ¿Vincularlo igualmente?')) return;
    if ((f.size !== e.file.size || f.lastModified !== e.file.lastModified) && !await window.Visor.ui.confirm('Ese archivo no coincide con el que cargaste (tamaño o fecha distintos). ¿Vincularlo igualmente?')) return;
    if ((await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('permiso denegado');
    links.set(e.id, { handle, lm: f.lastModified, on: true, prev: null, noask: false });
  } catch (err) { if (err.name !== 'AbortError') await window.Visor.ui.alert('No pude vincular el archivo: ' + err.message); }
}
async function restore(L) {
  if (!L.prev || !await window.Visor.ui.confirm('Se volverá a escribir la versión anterior de «' + L.handle.name + '». ¿Continuar?')) return;
  try { await write(L.handle, L.prev); L.lm = (await L.handle.getFile()).lastModified; L.prev = null; toast('Versión anterior restaurada.'); } catch (e) { await window.Visor.ui.alert('No pude restaurar: ' + e.message); }
}
V.save = async function (blob, name, o = {}) {
  const e = o.src && entryOf(o.src), L = e && links.get(e.id);
  if (!L || !L.on || ext(name) !== ext(L.handle.name)) return orig.apply(this, arguments);
  let choice = L.noask ? 'over' : await ask(end => { const c = h('input', { type: 'checkbox' }); return [h('h2', { textContent: 'Guardar sobre el original' }), h('p', { textContent: 'Se reemplazará «' + L.handle.name + '» en tu equipo. Mientras no cierres la página podrás deshacerlo.' }), h('label', {}, c, ' No volver a preguntar con este archivo'), h('div', { className: 'btns' }, btn('Sobrescribir', () => { L.noask = c.checked; end('over'); }, 'btn primary'), btn('Guardar una copia', () => end('copy')), btn('Cancelar', () => end(null)))]; });
  if (!choice) throw new Error('Guardado cancelado.');
  if (choice === 'copy') return orig.apply(this, arguments);
  try {
    const cur = await L.handle.getFile();
    if (cur.lastModified !== L.lm && !await window.Visor.ui.confirm('«' + cur.name + '» cambió en el disco desde que lo vinculaste. Si sobrescribes, perderás esos cambios. ¿Sobrescribir?')) throw new Error('Guardado cancelado.');
    const big = cur.size > 150e6;
    if (big && !await window.Visor.ui.confirm('El archivo es muy grande: no podré guardar una copia para deshacer. ¿Sobrescribir igualmente?')) throw new Error('Guardado cancelado.');
    const prev = big ? null : new Uint8Array(await cur.arrayBuffer());
    await write(L.handle, blob);
    L.prev = prev; L.lm = (await L.handle.getFile()).lastModified;
    toast('Guardado sobre «' + L.handle.name + '».', prev && (() => restore(L)));
    return 'plain';
  } catch (err) { if (/cancelado/.test(err.message)) throw err; throw new Error('No pude escribir en el original (' + err.message + '). El archivo no se tocó o sigue intacto; guarda una copia.'); }
};
const dlg = h('dialog', { className: 'pwdlg' }); dlg.setAttribute('aria-label', 'Edición directa');
function render() {
  const rows = V.workspace.entries.map(e => {
    const L = links.get(e.id);
    return h('li', {}, h('strong', { textContent: e.name + ' ' }), L ? h('span', {}, h('label', {}, Object.assign(h('input', { type: 'checkbox', checked: L.on }), { onchange: ev => { L.on = ev.target.checked; } }), ' Guardar sobre el original '), btn('Deshacer última sobrescritura', async () => { await restore(L); render(); }), btn('Desvincular', () => { links.delete(e.id); render(); })) : btn('Vincular archivo del disco', async () => { await link(e); render(); }));
  });
  dlg.replaceChildren(h('h2', { textContent: 'Edición directa' }), h('p', { textContent: supported ? 'Vincula un archivo para que «Guardar» actualice el original en vez de descargar una copia. Siempre pregunta antes, avisa si el archivo cambió fuera de la app y guarda una versión anterior para deshacer. Si no lo vinculas, todo sigue como siempre.' : 'Tu navegador no permite escribir en archivos del disco (hace falta Chrome, Edge u otro basado en Chromium en escritorio). Puedes seguir descargando copias.' }), rows.length ? h('ul', {}, ...rows) : h('p', { textContent: 'Carga archivos en «Mis archivos» primero.' }), btn('Cerrar', () => dlg.close()));
  if (!supported) dlg.querySelectorAll('li button').forEach(b => { b.disabled = true; });
}
document.body.append(dlg);
const ref = document.querySelector('#pj-open') || document.querySelector('header button');
const entry = h('button', { type: 'button', className: ref ? ref.className : 'btn', title: 'Guardar sobre el archivo original', onclick: () => { render(); dlg.showModal(); } });
entry.setAttribute('aria-label', 'Edición directa'); entry.append(h('span', { textContent: '✎', 'aria-hidden': 'true' }), h('span', { className: 'hd-t', textContent: ' Directa' }));
(ref ? ref.parentNode : document.body).append(entry);
})();
