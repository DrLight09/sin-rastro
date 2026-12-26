/* =====================================================================
   PROYECTOS — para dejar el trabajo a medias y seguir después.
   Es OPCIONAL y solo ocurre cuando tú lo pides: la app sigue sin guardar nada por su cuenta.
   · «En este navegador»: copia los archivos de la bandeja (con las ediciones del editor SVG) en IndexedDB, en este equipo.
   · «Exportar»: un archivo .adentro (un .zip con los archivos y un manifiesto) que guardas donde quieras.
   · Guardado automático: solo si lo activas, y solo para el proyecto que ya guardaste.
   No se sube nada a ningún servidor. Cada proyecto se puede ver, renombrar, abrir y borrar.
   ===================================================================== */
(() => {
  'use strict';
  const V = window.Visor, DBN = 'adentro-proyectos', ST = 'p', KEY_ACTIVE = 'adentro.proyecto.activo';
  const t = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) { if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e) e[k] = v; else e.setAttribute(k, v); }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  };
  const size = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB';
  const when = ms => { try { return new Date(ms).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' }); } catch (_) { return new Date(ms).toISOString(); } };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const TAB = Math.random().toString(36).slice(2) + Date.now().toString(36);   // identifica esta pestaña
  const DRAFT = 'auto-draft-' + TAB;                                         // copia automática de seguridad de ESTA pestaña (no es un proyecto: no sale en la lista)
  /* latido: cada pestaña abierta avisa que está viva (y qué proyecto tiene), para no confundir «otra pestaña trabajando» con «trabajo perdido» */
  const ALIVE_MS = 120000;                                                    // Chrome frena los temporizadores de pestañas en segundo plano (≈1 vez por minuto): 2 min de margen
  const ALIVE = 'ad-alive', readAlive = () => { try { return JSON.parse(localStorage.getItem(ALIVE) || '{}') || {}; } catch (_) { return {}; } };
  const beat = () => { try { const m = readAlive(), now = Date.now(); for (const k in m) if (!m[k] || now - m[k].t > 600000) delete m[k]; m[TAB] = { t: now, p: active.id }; localStorage.setItem(ALIVE, JSON.stringify(m)); } catch (_) { /* sin almacenamiento */ } };
  const unbeat = () => { try { const m = readAlive(); delete m[TAB]; localStorage.setItem(ALIVE, JSON.stringify(m)); } catch (_) { /* nada */ } };
  const isAlive = id => { const m = readAlive()[id]; return !!m && Date.now() - m.t < ALIVE_MS; };
  const openElsewhere = pid => { const m = readAlive(), now = Date.now(); return !!pid && Object.keys(m).some(k => k !== TAB && now - m[k].t < ALIVE_MS && m[k].p === pid); };
  beat(); setInterval(beat, 4000); addEventListener('pageshow', beat); addEventListener('pagehide', unbeat); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') beat(); });
  const BIG = 100 * 1048576;                                                 // desde aquí, el archivo no se marca solo para guardar

  /* ---------- IndexedDB ---------- */
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((ok, no) => {
    if (!window.indexedDB) { no(new Error('Este navegador no permite guardar proyectos aquí.')); return; }
    const r = indexedDB.open(DBN, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'id' });
    const to = setTimeout(() => no(new Error(window.Visor.native ? 'El almacenamiento de proyectos tarda demasiado. Cierra la app del todo y vuelve a abrirla.' : 'El navegador tarda demasiado en abrir el almacenamiento de proyectos. Cierra otras pestañas de esta app o reinicia el navegador e inténtalo otra vez.')), 15000);
    r.onblocked = () => { clearTimeout(to); no(new Error('El almacenamiento está bloqueado por otra pestaña de esta app. Ciérrala e inténtalo de nuevo.')); };
    r.onsuccess = () => { clearTimeout(to); r.result.onversionchange = () => { r.result.close(); dbp = null; }; window.Legado.moveProjects(r.result, ST).then(() => ok(r.result), no); };
    r.onerror = () => { clearTimeout(to); no(r.error || new Error('No pude abrir el almacenamiento de proyectos.')); };
  }), dbp.catch(() => { dbp = null; }), dbp);
  const tx = async (mode, fn) => { const d = await db(); return new Promise((ok, no) => { const q = d.transaction(ST, mode).objectStore(ST), r = fn(q); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
  const dbAll = () => tx('readonly', q => q.getAll()), dbGet = id => tx('readonly', q => q.get(id)), dbPut = rec => tx('readwrite', q => q.put(rec)), dbDel = id => tx('readwrite', q => q.delete(id));
  const active = { get id() { try { return sessionStorage.getItem(KEY_ACTIVE) || ''; } catch (_) { return ''; } }, set id(v) { try { v ? sessionStorage.setItem(KEY_ACTIVE, v) : sessionStorage.removeItem(KEY_ACTIVE); } catch (_) { /* sin almacenamiento */ } } };   // por pestaña: así dos pestañas con proyectos distintos no se pisan

  /* ---------- foto del trabajo actual ---------- */
  function snapshot(include) {
    const es = V.workspace.entries.filter(e => !include || include.has(e.id));
    const edits = new Map(((window.__svg && window.__svg.edited && window.__svg.edited()) || []).map(x => [x.file, x.text]));
    const refs = new Map(((window.__svg && window.__svg.refs && window.__svg.refs()) || []).map(r => [r.file, r]));
    const st = V.shell.state && V.shell.state(), svgSt = window.__svg && window.__svg.state && window.__svg.state();
    const items = es.map(e => {
      const txt = edits.get(e.file), blob = txt != null ? new Blob([txt], { type: 'image/svg+xml' }) : e.file;
      return { name: e.name, type: e.file.type || blob.type || '', lastModified: e.file.lastModified, blob, from: e.from || null, edited: txt != null, selected: V.workspace.isSelected(e.id), ref: refs.has(e.file) ? { blob: refs.get(e.file).blob, name: refs.get(e.file).refName, meta: refs.get(e.file).meta } : null };
    });
    const names = st ? V.workspace.entries.filter(e => st.ids.includes(e.id)).map(e => e.name) : [];
    return { items, open: st ? { action: st.action, names } : null, tab: svgSt ? svgSt.tab : null, bytes: items.reduce((n, i) => n + i.blob.size, 0) };
  }
  const signature = () => { const s = snapshot(); return JSON.stringify([s.items.map(i => [i.name, i.blob.size, i.edited, i.selected, i.lastModified]), s.open, s.tab, ((window.__svg && window.__svg.edited && window.__svg.edited()) || []).map(x => x.text.length + ':' + x.text.slice(-40)), s.items.map(i => i.ref ? JSON.stringify(i.ref.meta) + i.ref.name : '')]); };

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
    if (!rec.auto && openElsewhere(rec.id) && !(await V.ui.confirm('El proyecto «' + rec.name + '» ya está abierto en otra pestaña. Si lo editas en las dos, la última que guarde pisa a la otra. ¿Abrirlo de todos modos?', { ok: 'Abrirlo', cancel: 'Cancelar' }))) return false;
    if (mode === 'replace' && V.workspace.entries.length) { document.getElementById('sh-clear').click(); if (V.workspace.entries.length) return false; }   // el botón pregunta si hay cambios sin guardar
    const far = rec.items.filter(i => i.native);
    const got = far.length && V.phone ? await V.phone.restore(far.map(i => i.native)) : new Map();
    const items = rec.items.filter(i => !i.native || got.has(i.native.uri));
    if (!items.length) throw new Error('Los archivos ya no están en el teléfono o cambiaron.');
    const files = items.map(i => i.native ? got.get(i.native.uri) : new File([i.blob], i.name, { type: i.type, lastModified: i.lastModified }));
    if (items.length < rec.items.length) toast((rec.items.length - items.length) + ' archivo(s) se movieron o cambiaron y no se recuperaron.', true);
    const es = V.workspace.add(files, { quiet: true });
    es.forEach((e, k) => { if (items[k].from) e.from = items[k].from; });
    V.workspace.select(es.filter((e, k) => items[k].selected !== false).map(e => e.id));
    if (!rec.auto) active.id = rec.id;
    const a = rec.open && V.actions.get(rec.open.action);
    if (a) {
      const chosen = es.filter(e => (rec.open.names || []).includes(e.name));
      if (chosen.length && a.accepts(chosen)) { const refs = rec.items.filter(i => i.ref && i.ref.blob).map(i => ({ name: i.name, refName: i.ref.name, blob: i.ref.blob, meta: i.ref.meta })); if ((rec.tab || refs.length) && window.__svg) window.__svg.next = { tab: rec.tab, refs }; await V.shell.pick(a, chosen); }
    }
    lastSig = signature(); setTimeout(() => { lastSig = signature(); }, 800);      // recién abierto no hay nada sin guardar: así el navegador no pregunta al cerrar la pestaña
    return true;
  }

  /* ---------- exportar / importar (.adentro) ---------- */
  async function exportRecord(rec) {
    if (typeof JSZip === 'undefined') throw new Error('Falta la librería para crear el archivo del proyecto.');
    const z = new JSZip(), man = { app: 'adentro', v: 1, name: rec.name, created: rec.created, updated: rec.updated, open: rec.open, tab: rec.tab, items: [] };
    rec.items.forEach((i, k) => { const p = 'files/' + String(k + 1).padStart(3, '0') + '-' + i.name.replace(/[\\/:*?"<>|]/g, '_'); z.file(p, i.blob, { binary: true }); const mi = { path: p, name: i.name, type: i.type, lastModified: i.lastModified, from: i.from, selected: i.selected }; if (i.ref && i.ref.blob) { const rp = 'refs/' + String(k + 1).padStart(3, '0') + '-' + String(i.ref.name || 'referencia').replace(/[\\/:*?"<>|]/g, '_'); z.file(rp, i.ref.blob, { binary: true }); mi.ref = { path: rp, name: i.ref.name, type: i.ref.blob.type || '', meta: i.ref.meta }; } man.items.push(mi); });
    z.file('manifest.json', JSON.stringify(man, null, 1));
    const blob = await z.generateAsync({ type: 'blob', compression: 'STORE' });
    const name = (rec.name || 'proyecto').replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'proyecto';
    await V.save(new Blob([blob], { type: 'application/octet-stream' }), name + '.adentro', {});
  }
  async function importFile(f) {
    if (typeof JSZip === 'undefined') throw new Error('Falta la librería para leer el proyecto.');
    let z; try { z = await JSZip.loadAsync(f); } catch (_) { throw new Error('«' + f.name + '» no es un proyecto válido (el archivo está dañado o no es de esta app).'); }
    const mf = z.file('manifest.json'); if (!mf) throw new Error('«' + f.name + '» no es un proyecto de esta app.');
    const man = JSON.parse(await mf.async('string')); if (!['adentro', window.Legado.app].includes(man.app) || man.v !== 1 || !Array.isArray(man.items)) throw new Error('«' + f.name + '» no es un proyecto compatible.');
    const items = [];
    for (const i of man.items) { const e = z.file(i.path); if (!e) continue; const b = await e.async('blob'); items.push({ name: String(i.name), type: String(i.type || ''), lastModified: +i.lastModified || Date.now(), blob: new Blob([b], { type: String(i.type || '') }), from: i.from || null, edited: false, selected: i.selected !== false, ref: i.ref && z.file(i.ref.path) ? { blob: new Blob([await z.file(i.ref.path).async('blob')], { type: String(i.ref.type || '') }), name: String(i.ref.name || 'referencia'), meta: i.ref.meta || {} } : null }); }
    if (!items.length) throw new Error('El proyecto no trae archivos.');
    const now = Date.now(), rec = { id: uid(), name: String(man.name || f.name.replace(window.Legado.file, '')), created: +man.created || now, updated: now, items, open: man.open || null, tab: man.tab || null, bytes: items.reduce((n, i) => n + i.blob.size, 0) };
    await dbPut(rec); return rec;
  }
  /* un .adentro soltado o subido como archivo normal se importa como proyecto */
  const ing0 = V.shell.ingest;
  V.shell.ingest = function (files, o) {
    const arr = [...files].filter(Boolean), pk = arr.filter(f => window.Legado.file.test(f.name));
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
  /* ---------- copia automática de seguridad: si el PC se reinicia o se cierra la pestaña, el trabajo se puede recuperar ---------- */
  let lastDraft = '', busyDraft = false, hadFiles = false;
  const draftOn = () => !(V.prefs && V.prefs.get('autoDraft') === false);
  async function autoDraft(force) {
    if (busyDraft || !draftOn()) return;
    try {
      if (!V.workspace.entries.length) { if (hadFiles) { hadFiles = false; lastDraft = ''; await dbDel(DRAFT); } return; }      // vaciaste la bandeja a propósito: no queda copia
      hadFiles = true; const sig = signature(); if (!force && sig === lastDraft) return;
      const include = new Set(V.workspace.entries.filter(e => e.size < BIG || V.phone?.ref(e.file)).map(e => e.id)); if (!include.size) return;
      busyDraft = true; const snap = snapshot(include), now = Date.now();
      /* los grandes del teléfono no se copian: se guarda dónde están */
      V.workspace.entries.filter(e => include.has(e.id)).forEach((e, k) => {
        const item = snap.items[k], ref = V.phone?.ref(e.file);
        if (!ref || e.size < BIG || item.edited) return;
        item.native = { uri: ref.uri, path: e.file.webkitRelativePath || e.file.name, name: e.file.name, size: e.size };
        item.blob = null; snap.bytes -= e.size;
      });
      await dbPut({ id: DRAFT, auto: true, owner: TAB, name: 'Copia automática', created: now, updated: now, items: snap.items, open: snap.open, tab: snap.tab, bytes: snap.bytes }); lastDraft = sig;
    } catch (e) { console.warn('[Proyectos] copia automática', e); } finally { busyDraft = false; }
  }
  setInterval(() => autoDraft(false), 5000);
  async function offerRecovery() {
    try {
      if (!draftOn() || V.workspace.entries.length) return;
      const all = (await dbAll()).filter(r => r.auto && r.items && r.items.length), now = Date.now();
      for (const r of all) if (now - r.updated > 7 * 864e5) { await dbDel(r.id); r.stale = true; }                    // copias de más de una semana: se borran
      const cand = all.filter(r => !r.stale && r.id !== DRAFT && !(!V.native && r.owner && isAlive(r.owner))).sort((a, b) => b.updated - a.updated)[0];   // solo si esa pestaña ya no está abierta
      if (!cand) return;
      const claim = (() => { try { return JSON.parse(localStorage.getItem('ad-rec') || 'null'); } catch (_) { return null; } })();
      if (claim && claim.rid === cand.id && claim.tab !== TAB && now - claim.t < 20000) return;                       // otra pestaña recién abierta ya lo está ofreciendo
      try { localStorage.setItem('ad-rec', JSON.stringify({ rid: cand.id, t: now, tab: TAB })); } catch (_) { /* nada */ }
      const names = cand.items.slice(0, 3).map(i => i.name).join(', ') + (cand.items.length > 3 ? '…' : '');
      const ok = await V.ui.confirm('Encontré trabajo que se quedó sin guardar (' + names + '), copiado automáticamente el ' + when(cand.updated) + '. ¿Quieres recuperarlo? Incluye tus ediciones y la imagen de referencia. Si eliges «Descartar», se borra.', { ok: 'Recuperar', cancel: 'Descartar' });
      if (!ok) { await dbDel(cand.id); return; }
      hadFiles = true; lastDraft = '';
      /* la copia vieja se borra solo cuando ya existe la nueva: si la app muere aquí, no se pierde */
      if (await openProject(cand, 'replace')) { await autoDraft(true); if (lastDraft) await dbDel(cand.id); }
    } catch (e) { console.warn('[Proyectos] recuperación', e); }
  }
  setTimeout(offerRecovery, 700);
  /* aviso al cerrar o recargar con trabajo que no está guardado en ningún proyecto (el navegador muestra su propio texto) */
  addEventListener('beforeunload', ev => {
    try {
      if (!V.workspace.entries.length || (V.prefs && V.prefs.get('warnClose') === false)) return;
      if (V.prefs && V.prefs.get('autoSave') && active.id) return;          // el autoguardado ya lo cubre
      const conEdicion = window.__svg && window.__svg.edited && window.__svg.edited().length;
      if (!conEdicion && !active.id) return;                                  // solo molesta si hay ediciones o un proyecto en marcha
      if (signature() === lastSig) return;                                    // nada nuevo desde el último guardado
      if (draftOn() && signature() === lastDraft) return;                     // la copia automática ya tiene todo: no se pierde nada
      ev.preventDefault(); ev.returnValue = '';
    } catch (_) { /* sin aviso */ }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { autoSave(true); autoDraft(true); } });
  addEventListener('pagehide', () => { autoSave(true); autoDraft(true); });

  /* ---------- carpetas → proyectos: subes una carpeta (o varias) y cada una queda guardada como proyecto ---------- */
  const JUNK = /^(~\$|thumbs\.db$|desktop\.ini$)/i, MAXF = 400;
  const asFile = en => new Promise((ok, no) => en.file(ok, no));
  async function walk(en, prefix, out) {                                      // recorre una carpeta soltada (el navegador la entrega por tandas)
    if (en.isFile) { out.push({ file: await asFile(en), path: prefix + en.name }); return; }
    if (!en.isDirectory) return; const rd = en.createReader(); let batch;
    do { batch = await new Promise((ok, no) => rd.readEntries(ok, no)); for (const c of batch) await walk(c, prefix + en.name + '/', out); } while (batch.length);
  }
  const prog = (() => { let el; return { show(t) { if (!el) { el = document.createElement('div'); el.className = 'toast ok'; el.setAttribute('role', 'status'); el.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:1001'; document.body.append(el); } el.textContent = t; return new Promise(r => setTimeout(r, 30)); }, hide() { if (el) el.remove(); el = null; } }; })();
  async function createFolderProjects(list) {
    list = list.filter(x => !/(^|\/)\./.test(x.path));   // papelera de Android y demás ocultos
    try {
      /* en el teléfono se carga directo: así se puede borrar y recuperar sin copiar; el proyecto se guarda después si quieres */
      if (V.native || await V.ui.confirm('Cargaste una carpeta con ' + list.length + ' archivos. ¿La cargo solo en «Mis archivos» (rápido, sin límite de tamaño) o la guardo además como proyecto (queda guardada en ' + (window.Visor.native ? 'el teléfono' : 'el navegador') + ', con límites de tamaño)?', { ok: 'Solo cargar', cancel: 'Crear proyecto' })) {
        const fl = list.filter(x => { const seg = x.path.split('/'); return !seg.some((q, i) => q.startsWith('.') || (i === seg.length - 1 && JUNK.test(q))); }).map(x => x.file);
        await prog.show('Cargando ' + fl.length + ' archivos…'); await V.shell.ingest(fl); const n = V.workspace.entries.length;
        toast(fl.length + ' archivos leídos. En «Mis archivos» hay ' + n + (V.native ? '; los repetidos no se añaden dos veces.' : '.')); return;
      }
      await prog.show('Preparando ' + list.length + ' archivos…'); return await createFolderProjects0(list);
    } finally { prog.hide(); }
  }
  async function createFolderProjects0(list) {                                 // list: [{ file, path: 'Carpeta/sub/archivo.ext' }]
    const roots = new Map();
    for (const x of list) {
      const seg = x.path.split('/'); if (seg.length < 2 || seg.some((q, i) => q.startsWith('.') || (i === seg.length - 1 && JUNK.test(q)))) continue;      // sin ocultos ni basura del sistema
      (roots.get(seg[0]) || roots.set(seg[0], []).get(seg[0])).push(x);
    }
    let groups = [...roots].map(([name, files]) => ({ name, files }));
    if (groups.length === 1) {                                                // una carpeta con subcarpetas: ¿un proyecto por subcarpeta?
      const top = groups[0], subs = new Map(), loose = [];
      for (const x of top.files) { const seg = x.path.split('/'); if (seg.length > 2) (subs.get(seg[1]) || subs.set(seg[1], []).get(seg[1])).push(x); else loose.push(x); }
      if (subs.size >= 2 && await V.ui.confirm('La carpeta «' + top.name + '» tiene ' + subs.size + ' subcarpetas con archivos. ¿Creo un proyecto por cada subcarpeta?', { ok: 'Uno por subcarpeta', cancel: 'Un solo proyecto' })) {
        groups = [...subs].map(([name, files]) => ({ name, files })); if (loose.length) groups.unshift({ name: top.name + ' (sueltos)', files: loose });
      }
    }
    const names = (await dbAll().catch(() => [])).filter(r => !r.auto).map(r => r.name), made = []; let big = 0, cut = 0; const extras = [], now = Date.now();
    for (const gp of groups) {
      let files = gp.files.filter(x => x.file.size < BIG || (big++, extras.push(x.file), false)); if (!files.length) continue;
      if (files.length > MAXF) { cut += files.length - MAXF; extras.push(...files.slice(MAXF).map(x => x.file)); files = files.slice(0, MAXF); }
      files.sort((a, b) => a.path.localeCompare(b.path, 'es', { numeric: true }));
      const cnt = new Map(); files.forEach(x => { const b = x.path.split('/').pop(); cnt.set(b, (cnt.get(b) || 0) + 1); });
      const items = files.map(x => { const seg = x.path.split('/'), b = seg[seg.length - 1]; return { name: cnt.get(b) > 1 && seg.length > 2 ? seg[seg.length - 2] + ' - ' + b : b, type: x.file.type || '', lastModified: x.file.lastModified, blob: x.file, from: null, edited: false, selected: true, ref: null }; });
      let nm = gp.name, n = 2; while (names.includes(nm)) nm = gp.name + ' (' + n++ + ')'; names.push(nm);
      const rec = { id: uid(), name: nm, created: now, updated: now, items, open: null, tab: null, bytes: items.reduce((a, i) => a + i.blob.size, 0) };
      await prog.show('Guardando «' + nm + '» (' + items.length + ' archivos)… puede tardar un momento'); await dbPut(rec); made.push(rec);
    }
    const note = (big ? ' ' + big + ' archivo(s) de 100 MB o más no caben en un proyecto: están cargados en «Mis archivos» mientras no cierres la página.' : '') + (cut ? ' Se incluyeron los primeros ' + MAXF + ' archivos por proyecto (' + cut + ' más están cargados en «Mis archivos», fuera del proyecto).' : '');
    const addExtras = () => { if (extras.length) V.workspace.add(extras, { quiet: true }); };
    if (!made.length) { addExtras(); toast(extras.length ? 'Los ' + extras.length + ' archivos son demasiado grandes para guardarse en un proyecto; los cargué en «Mis archivos».' : 'No encontré archivos que guardar en esa carpeta.', !extras.length); return; }
    if (made.length === 1) { toast('Proyecto «' + made[0].name + '» creado con ' + made[0].items.length + (made[0].items.length === 1 ? ' archivo.' : ' archivos.') + note); await openProject(made[0], 'replace'); addExtras(); }
    else { toast('Creé ' + made.length + ' proyectos: ' + made.map(r => '«' + r.name + '»').join(', ') + '.' + note); addExtras(); openDialog(); }
  }
  const folder = V.folderPicker('Subir carpeta', files => createFolderProjects(files.map(f => ({ file: f, path: f.webkitRelativePath || f.name }))).catch(err => toast(err.message || String(err), true)));
  document.body.append(folder.input);
  const pickFolder = folder.open;
  /* soltar una o varias carpetas en cualquier parte de la página */
  addEventListener('drop', e => {
    const items = e.dataTransfer && e.dataTransfer.items; if (!items || !items.length) return;
    const ents = [...items].map(i => i.kind === 'file' && i.webkitGetAsEntry ? i.webkitGetAsEntry() : null).filter(Boolean);
    if (!ents.some(x => x.isDirectory)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    (async () => {
      try { const out = [], loose = []; for (const en of ents) { if (en.isDirectory) await walk(en, '', out); else loose.push(await asFile(en)); } if (loose.length) V.shell.ingest(loose); await createFolderProjects(out); }
      catch (err) { toast(err.message || String(err), true); }
    })();
  }, true);
  { const lk = document.getElementById('intro-folder'); if (lk) lk.addEventListener('click', pickFolder); }

  /* ---------- botón y ventana ---------- */
  const btn = V.nav.add({ id: 'projects', domId: 'pj-open', order: 30, label: 'Proyectos', bar: true,
    icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    run: () => { if (btn.dataset.busy) return; btn.dataset.busy = '1'; openDialog().catch(e => toast('No pude abrir Proyectos: ' + (e.message || e), true)).finally(() => { delete btn.dataset.busy; }); } }).button;
  function refreshBtn() { const on = !!(V.prefs && V.prefs.get('autoSave') && active.id); btn.classList.toggle('pj-auto', on); btn.title = on ? 'Proyectos · guardado automático activo' : 'Guardar el trabajo para seguir después'; }
  refreshBtn();

  async function openDialog() {
    const dlg = t('dialog', { class: 'pwdlg cfg-dlg pj-dlg', 'aria-label': 'Proyectos' }), listBox = t('div', { class: 'pj-list' }), msg = t('div', { 'aria-live': 'polite' });
    const say = (x, bad) => msg.replaceChildren(x ? t('p', { class: 'alert ' + (bad ? 'err' : 'ok'), text: x }) : '');
    const es = V.workspace.entries, checks = new Map();
    const nameIn = t('input', { type: 'text', class: 'pj-name', placeholder: 'Nombre del proyecto', 'aria-label': 'Nombre del proyecto', value: '' });
    nameIn.value = 'Proyecto ' + new Date().toLocaleDateString('es', { day: 'numeric', month: 'short' });
    nameIn.addEventListener('input', () => { nameIn.dataset.touched = '1'; });
    let activeRec = null;
    const fileList = t('div', { class: 'pj-files' }, es.map(e => { const c = t('input', { type: 'checkbox', checked: e.size < BIG, id: 'pjf' + e.id }); checks.set(e.id, c); return t('label', { class: 'svg-check', htmlFor: 'pjf' + e.id }, c, ' ' + e.name + ' · ' + size(e.size) + (e.size >= BIG ? ' (grande: no se marca solo)' : '')); }));
    const inc = () => new Set([...checks].filter(([, c]) => c.checked).map(([id]) => id));
    const act = (b, fn) => async () => { b.disabled = true; try { await fn(); } catch (e) { say(e.message || String(e), true); } finally { b.disabled = false; } };
    const bSave = t('button', { type: 'button', class: 'btn primary', text: activeRec ? 'Actualizar «' + activeRec.name + '»' : 'Guardar en ' + window.Visor.here + '' });
    bSave.onclick = act(bSave, async () => { const r = await saveProject(nameIn.value.trim(), inc(), activeRec && nameIn.value.trim() === activeRec.name ? activeRec.id : activeRec ? activeRec.id : null); lastSig = signature(); say('Guardado «' + r.name + '» (' + r.items.length + ' archivos, ' + size(r.bytes) + ').'); refreshBtn(); await fill(); });
    const bNew = t('button', { type: 'button', class: 'btn', text: 'Guardar como proyecto nuevo', hidden: true });
    if (active.id) {   // se lee sin bloquear el diálogo; mientras tanto no se puede guardar para no crear un duplicado por error
      bSave.disabled = true; bSave.textContent = 'Leyendo el proyecto activo…';
      dbGet(active.id).then(r => { if (r) { activeRec = r; if (!nameIn.dataset.touched) nameIn.value = r.name; bNew.hidden = false; } }).catch(() => {}).finally(() => { bSave.disabled = false; bSave.textContent = activeRec ? 'Actualizar «' + activeRec.name + '»' : 'Guardar en ' + window.Visor.here + ''; });
    }
    bNew.onclick = act(bNew, async () => { const r = await saveProject(nameIn.value.trim() || 'Proyecto', inc(), null); lastSig = signature(); say('Guardado como proyecto nuevo «' + r.name + '».'); refreshBtn(); await fill(); });
    const bExp = t('button', { type: 'button', class: 'btn', text: (V.native ? 'Guardar' : 'Descargar') + ' como archivo .adentro' });
    bExp.onclick = act(bExp, async () => { const s = snapshot(inc()); if (!s.items.length) throw new Error('Marca al menos un archivo.'); await exportRecord({ name: nameIn.value.trim() || 'Proyecto', created: Date.now(), updated: Date.now(), items: s.items, open: s.open, tab: s.tab }); say('Descargado. Guárdalo donde quieras y ábrelo después con «Importar».'); });
    const auto = t('input', { type: 'checkbox', id: 'pj-auto', checked: !!(V.prefs && V.prefs.get('autoSave')), onchange: () => { V.prefs.set('autoSave', auto.checked); refreshBtn(); if (auto.checked && !active.id) say('El guardado automático empieza cuando guardes el proyecto una vez.', false); } });
    const draft = t('input', { type: 'checkbox', id: 'pj-draft', checked: draftOn(), onchange: async () => { V.prefs.set('autoDraft', draft.checked); if (!draft.checked) { try { await dbDel(DRAFT); } catch (_) { /* nada */ } } else autoDraft(true); } });
    const imp = t('input', { type: 'file', accept: window.Legado.accept + ',.zip', hidden: true, multiple: true });
    imp.onchange = async () => { for (const f of imp.files) { try { const r = await importFile(f); say('Importado «' + r.name + '».'); } catch (e) { say(e.message || String(e), true); } } imp.value = ''; await fill(); };
    const usage = t('p', { class: 'md-info pj-usage' });
    async function fill() {
      listBox.replaceChildren(t('p', { class: 'md-info', text: 'Leyendo proyectos guardados…' }));
      const loadP = dbAll(), slow = setTimeout(() => listBox.append(t('p', { class: 'md-info', text: 'Está tardando. Es normal si tienes proyectos muy pesados: espera un momento, no se ha perdido nada.' })), 3000);
      loadP.then(() => clearTimeout(slow), () => clearTimeout(slow));
      let recs = [], allRecs = []; try { allRecs = await loadP; recs = allRecs.filter(r => !r.auto).sort((a, b) => b.updated - a.updated); } catch (e) { listBox.replaceChildren(t('p', { class: 'alert warn', text: (e.message || 'No puedo guardar en ' + window.Visor.here + '.') + ' Puedes usar «Descargar como archivo .adentro».' })); bSave.disabled = bNew.disabled = true; return; }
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
        const eb = t('button', { type: 'button', class: 'btn', text: 'Exportar' }); eb.onclick = act(eb, async () => { await exportRecord(r); say('Descargado «' + r.name + '.adentro».'); });
        const db_ = t('button', { type: 'button', class: 'btn', text: 'Borrar' });
        db_.onclick = act(db_, async () => { if (!(await V.ui.confirm('¿Borrar el proyecto «' + r.name + '» de ' + window.Visor.here + '? No se puede deshacer.', { ok: 'Borrar', danger: true }))) return; await dbDel(r.id); if (active.id === r.id) { active.id = ''; refreshBtn(); } say('Proyecto borrado.'); await fill(); });
        return t('div', { class: 'pj-row' + (r.id === active.id ? ' on' : '') }, nm, t('small', { text: r.items.length + (r.items.length === 1 ? ' archivo · ' : ' archivos · ') + size(r.bytes) + ' · guardado ' + when(r.updated) + (r.id === active.id ? ' · proyecto actual' : '') }), t('div', { class: 'btns' }, ob, eb, db_));
      }));
      if (navigator.storage && navigator.storage.estimate) { try { const q = await navigator.storage.estimate(); const aut = allRecs.filter(r => r.auto), au = aut.reduce((a, r) => a + (r.bytes || 0), 0), pj = recs.reduce((a, r) => a + (r.bytes || 0), 0), other = Math.max(0, (q.usage || 0) - au - pj);
          usage.textContent = (V.native ? 'Espacio de la app usado: ' : 'Espacio del navegador usado: ') + size(q.usage || 0) + (q.quota ? ' de unos ' + size(q.quota) : '') + '. Proyectos guardados: ' + size(pj) + ' · copias automáticas de recuperación: ' + size(au) + ' · otros (la propia aplicación y los análisis del visor): ' + size(other) + '.' + (q.quota && q.usage / q.quota > .85 ? ' ⚠ Queda poco espacio: puede que no se puedan guardar ni abrir proyectos pesados. Borra los que no necesites.' : '');
          if (aut.length) usage.append(' ', t('button', { type: 'button', class: 'btn sm', text: 'Borrar copias automáticas', onclick: async () => { if (!await window.Visor.ui.confirm('Se borrarán las copias automáticas de recuperación (no tus proyectos). Si luego se cierra una pestaña por error, no podrás recuperar ese trabajo. ¿Continuar?')) return; for (const r of aut) await dbDel(r.id).catch(() => {}); say('Copias automáticas borradas.'); fill(); } })); } catch (_) { /* sin dato */ } }
    }
    const autoRows = t('details', { class: 'pj-adv' }, t('summary', { text: 'Copias de seguridad automáticas' }),
      t('div', { class: 'cfg-row' }, draft, t('label', { htmlFor: 'pj-draft' }, t('b', { text: 'Copia automática de seguridad' }), t('small', { text: 'Guarda sola, en ' + window.Visor.here + ', lo que tienes abierto (con tus ediciones y la referencia) por si el PC se reinicia o se cierra la pestaña. Al volver a abrir la app te ofrece recuperarlo.' }))),
      t('div', { class: 'cfg-row' }, auto, t('label', { htmlFor: 'pj-auto' }, t('b', { text: 'Guardado automático de este proyecto' }), t('small', { text: 'Mientras lo tengas activo, los cambios se guardan solos cada pocos segundos y al cerrar la pestaña.' }))));
    dlg.append(t('div', { class: 'pj-head' }, t('h2', { text: 'Proyectos' }), t('p', { class: 'md-info', text: 'Todo se guarda solo en ' + window.Visor.here + '; no se sube nada. Tú decides qué guardar y puedes borrarlo cuando quieras.' })),
      t('section', { class: 'pj-sec' }, t('div', { class: 'pj-sech' }, t('h3', { text: 'Mis proyectos', class: 'pj-h' }), t('div', { class: 'pj-tools' },
        t('button', { type: 'button', class: 'btn sm', text: 'Subir carpeta…', title: 'Cada carpeta se guarda como un proyecto (también puedes arrastrar una o varias carpetas a la página)', onclick: () => { dlg.close(); pickFolder(); } }),
        t('button', { type: 'button', class: 'btn sm', text: 'Importar…', title: 'Abrir un archivo .adentro', onclick: () => imp.click() }), imp)), listBox),
      es.length ? t('section', { class: 'pj-sec pj-save' }, t('h3', { text: 'Guardar lo de ahora', class: 'pj-h' }), nameIn, fileList, t('div', { class: 'btns' }, bSave, bNew, bExp))
        : t('p', { class: 'md-info', text: 'La bandeja está vacía: sube archivos para poder guardarlos.' }),
      msg, es.length ? autoRows : '', usage,
      t('div', { class: 'btns pj-foot' }, t('button', { type: 'button', class: 'btn primary', text: 'Cerrar', onclick: () => dlg.close() })));
    const close = V.router.openLayer(() => dlg.close(), 5);   // «atrás» del teléfono vuelve a Inicio
    dlg.addEventListener('close', () => { close(); dlg.remove(); });
    document.body.append(dlg); dlg.showModal(); fill();
  }
  /* pregunta con dos opciones y «Cancelar» dentro de la misma ventana */
  function ask(dlg, text, a, b) {
    return new Promise(ok => {
      const box = t('div', { class: 'alert warn pj-ask' }, t('p', { text }), t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn primary', text: a, onclick: () => { box.remove(); ok('replace'); } }), t('button', { type: 'button', class: 'btn', text: b, onclick: () => { box.remove(); ok('add'); } }), t('button', { type: 'button', class: 'btn', text: 'Cancelar', onclick: () => { box.remove(); ok(null); } })));
      dlg.querySelector('.pj-list').before(box);
    });
  }
  V.projects = { save: saveProject, list: dbAll, open: openProject, openDialog, remove: dbDel, removeItems: async (id, names) => { const rec = (await dbAll()).find(r => r.id === id); if (!rec) return; rec.items = rec.items.filter(i => !names.includes(i.name)); rec.bytes = rec.items.reduce((a, i) => a + i.blob.size, 0); rec.updated = Date.now(); await dbPut(rec); }, activeId: () => active.id, clearActive: () => { active.id = ''; } };
})();
