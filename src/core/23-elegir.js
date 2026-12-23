/* Elegir un archivo de «Mis archivos» (Visor.pickFile) y decidir qué hacer con el proyecto al vaciar (Visor.projects.guardClear) */
(function () {
'use strict';
const V = window.Visor;
V.ui.alert = t => V.ui.confirm(t, { ok: 'Entendido', cancel: 'Cerrar' }).then(() => {});
const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const btn = (text, onclick, cls = 'btn') => h('button', { type: 'button', className: cls, textContent: text, onclick });
function ask(build) {
  return new Promise(res => {
    const d = h('dialog', { className: 'pwdlg' }), msg = h('p', { className: 'alert err', hidden: true });
    let val = null; const end = v => { val = v; d.close(); };
    d.append(...build(end, msg), msg);
    d.addEventListener('close', () => { d.remove(); res(val); });
    document.body.append(d); d.showModal();
  });
}
V.pickFile = ({ title, match }) => ask(end => {
  const list = V.workspace.entries.filter(e => match(e.file));
  return [h('h2', { textContent: title }), list.length ? h('div', { className: 'btns' }, ...list.map(e => btn(e.name, () => end(e.file)))) : h('p', { textContent: 'No hay archivos compatibles en «Mis archivos».' }), btn('Cancelar', () => end(null))];
});
V.projects.guardClear = async () => {
  if (!V.workspace.entries.length) return true;
  const active = V.projects.activeId();
  return await ask((end, msg) => {
    const run = fn => async () => { try { await fn(); end(true); } catch (e) { msg.hidden = false; msg.textContent = 'No pude completar la acción: ' + e.message + '. Nada se ha vaciado.'; } };
    return [h('h2', { textContent: 'Vaciar «Mis archivos»' }), h('p', { textContent: 'Los archivos y las ediciones se perderán, salvo que los guardes en un proyecto.' }),
      h('div', { className: 'btns' },
        btn(active ? 'Guardar proyecto y vaciar' : 'Guardar como proyecto y vaciar', run(async () => { const name = active ? null : await window.Visor.ui.prompt('Nombre del proyecto', { value: 'Proyecto', ok: 'Guardar' }); if (!active && name === null) throw new Error('guardado cancelado'); await V.projects.save(name || undefined, null, active || undefined); }), 'btn primary'),
        active ? btn('Eliminar proyecto y vaciar', run(async () => { if (!await window.Visor.ui.confirm('¿Eliminar el proyecto guardado? No se puede deshacer.')) throw new Error('eliminación cancelada'); await V.projects.remove(active); V.projects.clearActive(); })) : '',
        btn('Vaciar sin guardar', () => end(true)), btn('Cancelar', () => end(false)))];
  }) === true;
};
})();
