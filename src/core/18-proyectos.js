/* =====================================================================
   PROYECTOS — para dejar el trabajo a medias y seguir después.
   Es OPCIONAL y solo ocurre cuando tú lo pides: la app sigue sin guardar nada por su cuenta.
   · «En este navegador»: copia los archivos de la bandeja (con las ediciones del editor SVG) en IndexedDB, en este equipo.
   · «Exportar»: un archivo .sinrastro (un .zip con los archivos y un manifiesto) que guardas donde quieras.
   · Guardado automático: solo si lo activas, y solo para el proyecto que ya guardaste.
   No se sube nada a ningún servidor. Cada proyecto se puede ver, renombrar, abrir y borrar.
   ===================================================================== */
(() => {
  'use strict';
  const V = window.Visor, DBN = 'sinrastro-proyectos', ST = 'p', KEY_ACTIVE = 'sinrastro.proyecto.activo';
  const t = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) { if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e) e[k] = v; else e.setAttribute(k, v); }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  };
  const size = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB';
  const when = ms => { try { return new Date(ms).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' }); } catch (_) { return new Date(ms).toISOString(); } };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const BIG = 100 * 1048576;                                                 // desde aquí, el archivo no se marca solo para guardar

  /* ---------- IndexedDB ---------- */
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((ok, no) => {
    if (!window.indexedDB) { no(new Error('Este navegador no permite guardar proyectos aquí.')); return; }
    const r = indexedDB.open(DBN, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'id' });
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error || new Error('No pude abrir el almacenamiento del navegador.'));
  }));
  const tx = async (mode, fn) => { const d = await db(); return new Promise((ok, no) => { const q = d.transaction(ST, mode).objectStore(ST), r = fn(q); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
  const dbAll = () => tx('readonly', q => q.getAll()), dbGet = id => tx('readonly', q => q.get(id)), dbPut = rec => tx('readwrite', q => q.put(rec)), dbDel = id => tx('readwrite', q => q.delete(id));
  const active = { get id() { try { return localStorage.getItem(KEY_ACTIVE) || ''; } catch (_) { return ''; } }, set id(v) { try { v ? localStorage.setItem(KEY_ACTIVE, v) : localStorage.removeItem(KEY_ACTIVE); } catch (_) { /* sin almacenamiento */ } } };

  /* ---------- foto del trabajo actual ---------- */
  function snapshot(include) {
    const es = V.workspace.entries.filter(e => !include || include.has(e.id));
    const edits = new Map(((window.__svg && window.__svg.edited && window.__svg.edited()) || []).map(x => [x.file, x.text]));
    const st = V.shell.state && V.shell.state(), svgSt = window.__svg && window.__svg.state && window.__svg.state();
    const items = es.map(e => {
      const txt = edits.get(e.file), blob = txt != null ? new Blob([txt], { type: 'image/svg+xml' }) : e.file;
      return { name: e.name, type: e.file.type || blob.type || '', lastModified: e.file.lastModified, blob, from: e.from || null, edited: txt != null, selected: V.workspace.isSelected(e.id) };
    });
    const names = st ? V.workspace.entries.filter(e => st.ids.includes(e.id)).map(e => e.name) : [];
    return { items, open: st ? { action: st.action, names } : null, tab: svgSt ? svgSt.tab : null, bytes: items.reduce((n, i) => n + i.blob.size, 0) };
  }
  const signature = () => { const s = snapshot(); return JSON.stringify([s.items.map(i => [i.name, i.blob.size, i.edited, i.selected, i.lastModified]), s.open, s.tab, ((window.__svg && window.__svg.edited && window.__svg.edited()) || []).map(x => x.text.length + ':' + x.text.slice(-40))]); };

  async function saveProject(name, include, id) {
    const snap = snapshot(include); if (!snap.items.length) throw new Error('No hay archivos para guardar.');
    const old = id ? await dbGet(id).catch(() => null) : null, now = Date.now();
    const rec = { id: old ? old.id : uid(), name: name || (old && old.name) || 'Proyecto', created: old ? old.created : now, updated: now, items: snap.items, open: snap.open, tab: snap.tab, bytes: snap.bytes };
    await dbPut(rec); active.id = rec.id;
    if (navigator.storage && navigator.storage.persist) { try { navigator.storage.persist(); } catch (_) { /* da igual */ } }
    return rec;
  }

  /* ---------- abrir ---------- */
  async function openProject(rec, mode) {
    if (mode === 'replace' && V.workspace.entries.length) { document.getElementById('sh-clear').click(); if (V.workspace.entries.length) return false; }   // el botón pregunta si hay cambios sin guardar
    const files = rec.items.map(i => new File([i.blob], i.name, { type: i.type, lastModified: i.lastModified }));
    const es = V.workspace.add(files, { quiet: true });
    es.forEach((e, k) => { if (rec.items[k].from) e.from = rec.items[k].from; });
    V.workspace.select(es.filter((e, k) => rec.items[k].selected !== false).map(e => e.id));
    active.id = rec.id;
    const a = rec.open && V.actions.get(rec.open.action);
    if (a) {
      const chosen = es.filter(e => (rec.open.names || []).includes(e.name));
      if (chosen.length && a.accepts(chosen)) { if (rec.tab && window.__svg) window.__svg.next = { tab: rec.tab }; await V.shell.pick(a, chosen); }
    }
    lastSig = signature(); setTimeout(() => { lastSig = signature(); }, 800);      // recién abierto no hay nada sin guardar: así el navegador no pregunta al cerrar la pestaña
    return true;
  }

  /* ---------- exportar / importar (.sinrastro) ---------- */
  async function exportRecord(rec) {
    if (typeof JSZip === 'undefined') throw new Error('Falta la librería para crear el archivo del proyecto.');
    const z = new JSZip(), man = { app: 'sin-rastro', v: 1, name: rec.name, created: rec.created, updated: rec.updated, open: rec.open, tab: rec.tab, items: [] };
    rec.items.forEach((i, k) => { const p = 'files/' + String(k + 1).padStart(3, '0') + '-' + i.name.replace(/[\\/:*?"<>|]/g, '_'); z.file(p, i.blob, { binary: true }); man.items.push({ path: p, name: i.name, type: i.type, lastModified: i.lastModified, from: i.from, selected: i.selected }); });
    z.file('manifest.json', JSON.stringify(man, null, 1));
    const blob = await z.generateAsync({ type: 'blob', compression: 'STORE' });
    const name = (rec.name || 'proyecto').replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'proyecto';
    await V.save(new Blob([blob], { type: 'application/octet-stream' }), name + '.sinrastro', {});
  }
  async function importFile(f) {
    if (typeof JSZip === 'undefined') throw new Error('Falta la librería para leer el proyecto.');
    let z; try { z = await JSZip.loadAsync(f); } catch (_) { throw new Error('«' + f.name + '» no es un proyecto válido (el archivo está dañado o no es de esta app).'); }
    const mf = z.file('manifest.json'); if (!mf) throw new Error('«' + f.name + '» no es un proyecto de esta app.');
    const man = JSON.parse(await mf.async('string')); if (man.app !== 'sin-rastro' || man.v !== 1 || !Array.isArray(man.items)) throw new Error('«' + f.name + '» no es un proyecto compatible.');
    const items = [];
    for (const i of man.items) { const e = z.file(i.path); if (!e) continue; const b = await e.async('blob'); items.push({ name: String(i.name), type: String(i.type || ''), lastModified: +i.lastModified || Date.now(), blob: new Blob([b], { type: String(i.type || '') }), from: i.from || null, edited: false, selected: i.selected !== false }); }
    if (!items.length) throw new Error('El proyecto no trae archivos.');
    const now = Date.now(), rec = { id: uid(), name: String(man.name || f.name.replace(/\.sinrastro$/i, '')), created: +man.created || now, updated: now, items, open: man.open || null, tab: man.tab || null, bytes: items.reduce((n, i) => n + i.blob.size, 0) };
    await dbPut(rec); return rec;
  }
  /* un .sinrastro soltado o subido como archivo normal se importa como proyecto */
  const ing0 = V.shell.ingest;
  V.shell.ingest = function (files, o) {
    const arr = [...files].filter(Boolean), pk = arr.filter(f => /\.sinrastro$/i.test(f.name));
    if (pk.length) {
      pk.forEach(async f => { try { const r = await importFile(f); openDialog(); toast('Proyecto «' + r.name + '» importado. Ábrelo desde la lista.'); } catch (e) { toast(e.message || String(e), true); } });
      const rest = arr.filter(f => !pk.includes(f)); if (!rest.length) return Promise.resolve(); return ing0(rest, o);
    }
    return ing0(arr, o);
  };
  function toast(msg, bad) { const al = document.getElementById('alert'); if (al) al.replaceChildren(t('p', { class: 'alert ' + (bad ? 'err' : 'ok'), role: 'status', text: msg })); }

  /* ---------- guardado automático (solo si lo activas) ---------- */
  let lastSig = '', busySave = false;
  async function autoSave(force) {
    if (busySave || !(V.prefs && V.prefs.get('autoSave')) || !active.id || !V.workspace.entries.length) return;
    try { const sig = signature(); if (!force && sig === lastSig) return; busySave = true; await saveProject(null, null, active.id); lastSig = sig; refreshBtn(); } catch (e) { console.warn('[Proyectos] guardado automático', e); } finally { busySave = false; }
  }
  setInterval(() => autoSave(false), 4000);
  /* aviso al cerrar o recargar con trabajo que no está guardado en ningún proyecto (el navegador muestra su propio texto) */
  addEventListener('beforeunload', ev => {
    try {
      if (!V.workspace.entries.length || (V.prefs && V.prefs.get('warnClose') === false)) return;
      if (V.prefs && V.prefs.get('autoSave') && active.id) return;          // el autoguardado ya lo cubre
      const conEdicion = window.__svg && window.__svg.edited && window.__svg.edited().length;
      if (!conEdicion && !active.id) return;                                  // solo molesta si hay ediciones o un proyecto en marcha
      if (signature() === lastSig) return;                                    // nada nuevo desde el último guardado
      ev.preventDefault(); ev.returnValue = '';
    } catch (_) { /* sin aviso */ }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') autoSave(true); });
  addEventListener('pagehide', () => autoSave(true));

  /* ---------- botón y ventana ---------- */
  const btn = t('button', { type: 'button', class: 'btn hd-btn', id: 'pj-open', title: 'Guardar el trabajo para seguir después', 'aria-label': 'Proyectos', onclick: () => openDialog() });
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg><span>Proyectos</span>';
  function refreshBtn() { const on = !!(V.prefs && V.prefs.get('autoSave') && active.id); btn.classList.toggle('pj-auto', on); btn.title = on ? 'Proyectos · guardado automático activo' : 'Guardar el trabajo para seguir después'; }
  const cfg = document.getElementById('cfg-open'); if (cfg) cfg.before(btn); else { const hd = document.querySelector('header'); if (hd) hd.append(btn); }
  refreshBtn();

  async function openDialog() {
    const dlg = t('dialog', { class: 'pwdlg cfg-dlg pj-dlg', 'aria-label': 'Proyectos' }), listBox = t('div', { class: 'pj-list' }), msg = t('div', { 'aria-live': 'polite' });
    const say = (x, bad) => msg.replaceChildren(x ? t('p', { class: 'alert ' + (bad ? 'err' : 'ok'), text: x }) : null);
    const es = V.workspace.entries, checks = new Map();
    const nameIn = t('input', { type: 'text', class: 'pj-name', placeholder: 'Nombre del proyecto', 'aria-label': 'Nombre del proyecto', value: '' });
    const activeRec = active.id ? await dbGet(active.id).catch(() => null) : null;
    nameIn.value = activeRec ? activeRec.name : 'Proyecto ' + new Date().toLocaleDateString('es', { day: 'numeric', month: 'short' });
    const fileList = t('div', { class: 'pj-files' }, es.map(e => { const c = t('input', { type: 'checkbox', checked: e.size < BIG, id: 'pjf' + e.id }); checks.set(e.id, c); return t('label', { class: 'svg-check', htmlFor: 'pjf' + e.id }, c, ' ' + e.name + ' · ' + size(e.size) + (e.size >= BIG ? ' (grande: no se marca solo)' : '')); }));
    const inc = () => new Set([...checks].filter(([, c]) => c.checked).map(([id]) => id));
    const act = (b, fn) => async () => { b.disabled = true; try { await fn(); } catch (e) { say(e.message || String(e), true); } finally { b.disabled = false; } };
    const bSave = t('button', { type: 'button', class: 'btn primary', text: activeRec ? 'Actualizar «' + activeRec.name + '»' : 'Guardar en este navegador' });
    bSave.onclick = act(bSave, async () => { const r = await saveProject(nameIn.value.trim(), inc(), activeRec && nameIn.value.trim() === activeRec.name ? activeRec.id : activeRec ? activeRec.id : null); lastSig = signature(); say('Guardado «' + r.name + '» (' + r.items.length + ' archivos, ' + size(r.bytes) + ').'); refreshBtn(); await fill(); });
    const bNew = t('button', { type: 'button', class: 'btn', text: 'Guardar como proyecto nuevo', hidden: !activeRec });
    bNew.onclick = act(bNew, async () => { const r = await saveProject(nameIn.value.trim() || 'Proyecto', inc(), null); lastSig = signature(); say('Guardado como proyecto nuevo «' + r.name + '».'); refreshBtn(); await fill(); });
    const bExp = t('button', { type: 'button', class: 'btn', text: 'Descargar como archivo .sinrastro' });
    bExp.onclick = act(bExp, async () => { const s = snapshot(inc()); if (!s.items.length) throw new Error('Marca al menos un archivo.'); await exportRecord({ name: nameIn.value.trim() || 'Proyecto', created: Date.now(), updated: Date.now(), items: s.items, open: s.open, tab: s.tab }); say('Descargado. Guárdalo donde quieras y ábrelo después con «Importar».'); });
    const auto = t('input', { type: 'checkbox', id: 'pj-auto', checked: !!(V.prefs && V.prefs.get('autoSave')), onchange: () => { V.prefs.set('autoSave', auto.checked); refreshBtn(); if (auto.checked && !active.id) say('El guardado automático empieza cuando guardes el proyecto una vez.', false); } });
    const imp = t('input', { type: 'file', accept: '.sinrastro,.zip', hidden: true, multiple: true });
    imp.onchange = async () => { for (const f of imp.files) { try { const r = await importFile(f); say('Importado «' + r.name + '».'); } catch (e) { say(e.message || String(e), true); } } imp.value = ''; await fill(); };
    const usage = t('p', { class: 'md-info pj-usage' });
    async function fill() {
      let recs = []; try { recs = (await dbAll()).sort((a, b) => b.updated - a.updated); } catch (e) { listBox.replaceChildren(t('p', { class: 'alert warn', text: (e.message || 'No puedo guardar en este navegador.') + ' Puedes usar «Descargar como archivo .sinrastro».' })); bSave.disabled = bNew.disabled = true; return; }
      if (!recs.length) listBox.replaceChildren(t('p', { class: 'md-info', text: 'Todavía no guardaste ningún proyecto.' }));
      else listBox.replaceChildren(...recs.map(r => {
        const nm = t('input', { type: 'text', class: 'pj-name', value: r.name, 'aria-label': 'Nombre del proyecto' });
        nm.onchange = async () => { const v = nm.value.trim(); if (!v) { nm.value = r.name; return; } r.name = v; await dbPut(r); say('Renombrado a «' + v + '».'); };
        const ob = t('button', { type: 'button', class: 'btn primary', text: 'Abrir' });
        ob.onclick = act(ob, async () => {
          let mode = 'replace';
          if (V.workspace.entries.length) { mode = await ask(dlg, 'Ya tienes archivos en la bandeja.', 'Reemplazarlos', 'Añadir a los actuales'); if (!mode) return; }
          dlg.close(); await openProject(r, mode);
        });
        const eb = t('button', { type: 'button', class: 'btn', text: 'Exportar' }); eb.onclick = act(eb, async () => { await exportRecord(r); say('Descargado «' + r.name + '.sinrastro».'); });
        const db_ = t('button', { type: 'button', class: 'btn', text: 'Borrar' });
        db_.onclick = act(db_, async () => { if (!(await V.ui.confirm('¿Borrar el proyecto «' + r.name + '» de este navegador? No se puede deshacer.', { ok: 'Borrar', danger: true }))) return; await dbDel(r.id); if (active.id === r.id) { active.id = ''; refreshBtn(); } say('Proyecto borrado.'); await fill(); });
        return t('div', { class: 'pj-row' + (r.id === active.id ? ' on' : '') }, nm, t('small', { text: r.items.length + (r.items.length === 1 ? ' archivo · ' : ' archivos · ') + size(r.bytes) + ' · guardado ' + when(r.updated) + (r.id === active.id ? ' · proyecto actual' : '') }), t('div', { class: 'btns' }, ob, eb, db_));
      }));
      if (navigator.storage && navigator.storage.estimate) { try { const q = await navigator.storage.estimate(); usage.textContent = 'Espacio del navegador usado: ' + size(q.usage || 0) + (q.quota ? ' de unos ' + size(q.quota) : '') + '.'; } catch (_) { /* sin dato */ } }
    }
    dlg.append(t('h2', { text: 'Proyectos', style: 'margin:0 0 4px' }),
      t('p', { class: 'md-info', style: 'margin:0 0 10px', text: 'Guarda lo que tienes en la bandeja (con las ediciones del editor SVG) para seguir otro día. Se guarda solo en este navegador y este equipo; no se sube nada. Tú decides qué guardar y puedes borrarlo cuando quieras.' }),
      t('h3', { text: 'Guardar lo de ahora', class: 'pj-h' }),
      es.length ? t('div', {}, nameIn, fileList, t('div', { class: 'btns' }, bSave, bNew, bExp),
        t('div', { class: 'cfg-row' }, auto, t('label', { htmlFor: 'pj-auto' }, t('b', { text: 'Guardado automático de este proyecto' }), t('small', { text: 'Mientras lo tengas activo, los cambios se guardan solos cada pocos segundos y al cerrar la pestaña. Los cambios del editor de imágenes se guardan al confirmarlos con «Usar para seguir editando».' }))))
        : t('p', { class: 'md-info', text: 'La bandeja está vacía: sube archivos para poder guardarlos.' }),
      msg, t('h3', { text: 'Mis proyectos', class: 'pj-h' }), listBox, usage,
      t('div', { class: 'btns', style: 'margin-top:12px' }, t('button', { type: 'button', class: 'btn', text: 'Importar proyecto…', onclick: () => imp.click() }), imp, t('button', { type: 'button', class: 'btn primary', text: 'Cerrar', onclick: () => dlg.close() })));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg); dlg.showModal(); fill();
  }
  /* pregunta con dos opciones y «Cancelar» dentro de la misma ventana */
  function ask(dlg, text, a, b) {
    return new Promise(ok => {
      const box = t('div', { class: 'alert warn pj-ask' }, t('p', { text }), t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn primary', text: a, onclick: () => { box.remove(); ok('replace'); } }), t('button', { type: 'button', class: 'btn', text: b, onclick: () => { box.remove(); ok('add'); } }), t('button', { type: 'button', class: 'btn', text: 'Cancelar', onclick: () => { box.remove(); ok(null); } })));
      dlg.querySelector('.pj-list').before(box);
    });
  }
  V.projects = { save: saveProject, list: dbAll, open: openProject, openDialog };
})();
