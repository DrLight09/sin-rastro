/* =====================================================================
   NÚCLEO — tipos de archivo, espacio de trabajo y registro de acciones.
   Todo cuelga de window.Visor. Las funciones nuevas solo usan esta API
   (ver LEEME.md): Visor.actions.register({...}).
   ===================================================================== */
window.Visor = (() => {
  'use strict';
  const native = !!window.Capacitor?.isNativePlatform?.(), here = native ? 'este teléfono' : 'este navegador';
  const ext = n => (String(n).split('.').pop() || '').toLowerCase();

  /* ---- pantalla encendida mientras alguien la necesite ---- */
  const reasons = new Set();
  let lock = null;
  async function screen() {
    const on = reasons.size > 0, plugin = native && window.Capacitor.Plugins.Adentro;
    if (plugin) return plugin.keepAwake({ on });
    if (!on) { lock?.release().catch(() => {}); lock = null; }
    else if (!lock || lock.released) lock = await navigator.wakeLock?.request('screen').catch(() => null);
  }
  function awake(reason, on) {
    if (on === reasons.has(reason)) return;
    if (on) reasons.add(reason); else reasons.delete(reason);
    screen();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && reasons.size) screen(); });

  /* ---- eventos mínimos ---- */
  const subs = {};
  const on = (ev, fn) => { (subs[ev] = subs[ev] || []).push(fn); return () => { subs[ev] = subs[ev].filter(f => f !== fn); }; };
  const emit = (ev, data) => (subs[ev] || []).slice().forEach(fn => { try { fn(data); } catch (e) { console.error('[Visor]', ev, e); } });

  /* ---- tipos de archivo (se pueden añadir con Visor.kinds.register) ---- */
  const kindList = [];
  const kinds = {
    register(k) { kindList.push(Object.assign({ order: 50 }, k)); kindList.sort((a, b) => a.order - b.order); },
    of(file) { for (const k of kindList) if (k.test(file)) return k.id; return 'other'; },
    label(id) { const k = kindList.find(x => x.id === id); return k ? k.label : 'Otro'; },
  };
  kinds.register({ id: 'pdf', label: 'PDF', order: 10, test: f => f.type === 'application/pdf' || ext(f.name) === 'pdf' });
  kinds.register({ id: 'office', label: 'Documento', order: 20, test: f => /^(docx|xlsx|pptx|odt|ods|odp|dotx|xltx|potx)$/.test(ext(f.name)) });
  kinds.register({ id: 'image', label: 'Imagen', order: 30, test: f => /^image\//.test(f.type) || /^(jpe?g|png|webp|gif|avif|bmp|heic)$/.test(ext(f.name)) });
  kinds.register({ id: 'video', label: 'Video', order: 40, test: f => /^video\//.test(f.type) || /^(mp4|m4v|mov|mkv|webm|avi)$/.test(ext(f.name)) });
  kinds.register({ id: 'audio', label: 'Audio', order: 45, test: f => /^audio\//.test(f.type) || /^(mp3|m4a|wav|flac|ogg|opus|aac)$/.test(ext(f.name)) });

  /* ---- espacio de trabajo: los archivos se guardan una vez y se comparten ---- */
  let seq = 0;
  const entries = [], selected = new Set();
  const workspace = {
    get entries() { return entries.slice(); },
    /* Añade archivos. Devuelve sus entradas (las ya existentes se reconocen por nombre+tamaño+fecha).
       Con { quiet: true } no cambia la selección (lo usan los motores cuando reciben archivos por su cuenta). */
    add(files, opts = {}) {
      /* papelera y archivos a medio escribir de Android («.trashed-…», «.pending-…») y, al abrir carpetas, todo lo oculto */
      const oculto = path => /(^|\/)\.(trashed|pending)-/i.test(path) || (path.includes('/') && /(^|\/)\./.test(path));
      const out = []; let added = false;
      /* el mismo documento del teléfono elegido por dos caminos (carpeta y subcarpeta) no es un duplicado */
      const doc = f => { const r = window.Visor.phone?.ref(f); return r ? r.provider + '/' + r.doc : null; };
      const known = new Map(entries.map(e => [doc(e.file), e]).filter(x => x[0]));
      for (const f of [...files]) {
        if (!f || oculto(f.webkitRelativePath || f.name)) continue;
        const key = (f.webkitRelativePath || f.name) + '|' + f.size + '|' + f.lastModified;   // la ruta: dos copias en carpetas distintas son dos archivos
        const id = doc(f);
        let e = entries.find(x => x.key === key) || (id && known.get(id));
        if (!e) { e = { id: ++seq, file: f, kind: kinds.of(f), name: f.name, size: f.size, key, from: opts.from || null }; entries.push(e); added = true; if (id) known.set(id, e); }
        out.push(e);
      }
      if (!opts.quiet && out.length) { selected.clear(); out.forEach(e => selected.add(e.id)); emit('change'); }
      else if (added) emit('change');
      return out;
    },
    /* cambia el nombre de un archivo de la bandeja (el mismo archivo, con otro nombre; las vistas abiertas lo ven al instante) */
    rename(id, newName) {
      const e = entries.find(x => x.id === id); if (!e) return false;
      let n = String(newName || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim(); if (!n) return false;
      const oe = ext(e.name); if (oe && !/\.[A-Za-z0-9]{1,8}$/.test(n)) n += '.' + oe;
      if (n === e.name) return true;
      if (entries.some(x => x !== e && x.name === n)) return false;
      try { Object.defineProperty(e.file, 'name', { value: n, configurable: true }); }
      catch (_) { e.file = new File([e.file], n, { type: e.file.type, lastModified: e.file.lastModified }); }
      e.name = n; e.key = n + '|' + e.size + '|' + e.file.lastModified; emit('rename', e); emit('change'); return true;
    },
    remove(id) { const i = entries.findIndex(e => e.id === id); if (i < 0) return; entries.splice(i, 1); selected.delete(id); emit('change'); },
    clear() { entries.length = 0; selected.clear(); emit('change'); },
    selected() { return entries.filter(e => selected.has(e.id)); },
    isSelected: id => selected.has(id),
    select(ids) { selected.clear(); ids.forEach(i => selected.add(i)); emit('change'); },
    toggle(id) { selected.has(id) ? selected.delete(id) : selected.add(id); emit('change'); },
    selectAll() { entries.forEach(e => selected.add(e.id)); emit('change'); },
  };

  /* ---- registro de acciones ----
     {
       id, label, desc, order,            identidad y texto de la tarjeta
       accepts(entries) → boolean,        ¿aplica a esta selección? (entries = [{file, kind, name, size}])
       run(files, ctx)                    abre una pantalla propia (motores existentes), o bien
       render(host, files, ctx)           dibuja dentro de la pantalla genérica #host-body (funciones nuevas)
       title, lede                        encabezado de la pantalla (opcional)
       auto: false                        no se abre sola al subir un único archivo
       isActive()                         (opcional) para resaltar la tarjeta
     } */
  const list = [];
  const actions = {
    register(a) {
      if (!a || !a.id || !a.label || typeof a.accepts !== 'function' || (typeof a.run !== 'function' && typeof a.render !== 'function'))
        throw new Error('Visor.actions.register: hace falta id, label, accepts() y run() o render().');
      const i = list.findIndex(x => x.id === a.id); if (i >= 0) list.splice(i, 1);
      list.push(Object.assign({ order: 100 }, a)); list.sort((x, y) => x.order - y.order); emit('actions');
    },
    list: () => list.slice(),
    get: id => list.find(a => a.id === id),
    forSelection(es) { return list.filter(a => { try { return !!a.accepts(es); } catch (e) { console.error('[Visor] accepts', a.id, e); return false; } }); },
  };

  /* ---- ayudas para escribir accepts() ---- */
  const is = (e, ...k) => k.includes(e.kind);
  const all = (es, ...k) => es.length > 0 && es.every(e => k.includes(e.kind));

  return { native, here, awake, ext, on, emit, kinds, workspace, actions, is, all, shell: { ingest() { throw new Error('Visor.shell aún no está listo'); } } };
})();
