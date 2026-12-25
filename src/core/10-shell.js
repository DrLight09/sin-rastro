/* =====================================================================
   SHELL — una sola zona de carga, bandeja de archivos y acciones que
   aplican a lo seleccionado. No conoce ninguna función en concreto:
   solo lee el registro (Visor.actions).
   ===================================================================== */
(() => {
  'use strict';
  const V = window.Visor, $ = s => document.querySelector(s), body = document.body;
  const h = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k in e) e[k] = v; else e.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  };
  const size = n => V.format.size(n, 'auto');
  const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);
  const IC = { metadata: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6', tools: 'M12 3 3 8l9 5 9-5zM3 13l9 5 9-5', quality: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6', batch: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4', hash: 'M4 9h16M4 15h16M10 3 8 21M16 3l-2 18', markdown: 'M3 6h18v12H3zM6 15V9l2.5 3L11 9v6M15 9v6M13 13l2 2 2-2', svg: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3', imgedit: 'M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14' };
  const icon = id => { const i = h('i', { class: 'ico', 'aria-hidden': 'true' }); i.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + (IC[id] || 'M5 12h14M12 5l7 7-7 7') + '"/></svg>'; return i; };
  /* Estado: «vista abierta» = la acción que se está mostrando y con qué archivos (open).
     La selección de la bandeja es otra cosa: solo decide qué acciones se ofrecen para lo siguiente.
     Así, marcar o desmarcar archivos nunca cierra ni cambia lo que estás viendo. */
  let open = null;                        // { a, ids: [id…] }
  let hostId = null, entering = false, wasWorking = false, busy = 0;
  const H1 = $('header h1'), LEDE = $('header .lede'), HOME = { h1: H1.textContent, lede: LEDE.textContent, title: document.title };
  const navIds = ['#m-meta', '#m-tools', '#m-batch'];

  /* botón «Volver» en la cabecera: cierra la vista y deja tus archivos en la bandeja */
  const BACK = h('button', { type: 'button', class: 'sh-back', id: 'sh-back', title: 'Volver a tus archivos', 'aria-label': 'Volver a tus archivos', hidden: true, onclick: () => close() });
  BACK.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg><span>Volver</span>';
  H1.before(BACK);

  const setCollapsed = c => { $('#shell').classList.toggle('collapsed', c); $('#sh-toggle').setAttribute('aria-expanded', String(!c)); };
  const isActive = a => typeof a.isActive === 'function' ? !!a.isActive() : (a.render ? body.classList.contains('mode-host') && hostId === a.id : false);
  /* «atrás»: herramienta → tus archivos → inicio */
  const trayScreen = V.router.follow(1, () => clearAll());
  const toolScreen = V.router.follow(2, () => close());
  function syncWorking() {
    if (open && !busy && !isActive(open.a)) open = null;     // el motor se cerró por su cuenta
    const w = !!open;
    body.classList.toggle('is-working', w);
    BACK.hidden = !w;
    toolScreen(w);
    if (w && !wasWorking) setCollapsed(true); else if (!w) setCollapsed(false);
    wasWorking = w;
  }

  /* Cada herramienta conserva su pantalla: cambiar o volver solo la oculta. Se destruye (y se pregunta)
     únicamente si se abre con otros archivos, se quitan los suyos o se vacía la lista. */
  const views = new Map();   // id de acción → { a, ids, node }
  const sameIds = (x, y) => x.length === y.length && x.every(i => y.includes(i));
  async function canDrop(v, files) {
    try { return !v.a.confirmLeave || (await v.a.confirmLeave(files)) !== false; } catch (e) { console.error(e); return true; }
  }
  function drop(id) { views.get(id)?.node?.remove(); views.delete(id); }
  const hideViews = () => views.forEach(v => { if (v.node) v.node.hidden = true; });
  /* files = solo las pantallas que usan esos archivos; sin files = todas */
  async function canLeave(files) {
    const ids = files && V.workspace.entries.filter(e => files.includes(e.file)).map(e => e.id);
    for (const v of views.values()) if ((!ids || v.ids.some(i => ids.includes(i))) && !(await canDrop(v, files))) return false;
    return true;
  }

  function setHeading(a) {
    H1.textContent = a.title || a.label;
    const l = a.lede || a.desc; if (l) LEDE.textContent = l;
    document.title = (a.title || a.label) + ' — sin conexión';
  }
  /* cierra la vista abierta (sin preguntar si force) y vuelve a la bandeja, o al inicio si no hay archivos */
  async function close() {
    open = null; hostId = null;
    entering = true; $('#m-meta').click(); entering = false;
    body.classList.remove('mode-host'); hideViews(); $('#alert').replaceChildren();
    try { show('intro'); } catch (e) { /* el visor de metadatos aún no mostró nada */ }
    H1.textContent = HOME.h1; LEDE.textContent = HOME.lede; document.title = HOME.title;
    render(); syncWorking();
    return true;
  }
  const goHome = () => close();
  /* al usar cualquier botón interno de modo, la pantalla genérica se cierra */
  navIds.forEach(s => $(s).addEventListener('click', () => { if (!entering) { body.classList.remove('mode-host'); hostId = null; } refreshActive(); }));

  async function run(a, entries, opts = {}) {
    const ids = entries.map(e => e.id), prev = views.get(a.id), kept = !!prev && sameIds(prev.ids, ids);
    if (prev && !kept && !opts.keep && !(await canDrop(prev))) return;
    const files = entries.map(e => e.file);
    const ctx = { entries, workspace: V.workspace, host: $('#host-body'), shell };
    open = { a, ids }; busy++;
    try {
      if (a.render) {
        entering = true; $('#m-meta').click(); entering = false;
        body.classList.add('mode-host'); hostId = a.id; setHeading(a);
        hideViews();
        if (kept) prev.node.hidden = false;
        else {
          drop(a.id);
          const node = h('div', { class: 'tool-view' });
          ctx.host.append(node); views.set(a.id, { a, ids, node }); ctx.host = node;
          await a.render(node, files, ctx);
        }
      } else {
        hostId = null; body.classList.remove('mode-host');
        if (!(kept && a.resume?.(files))) await a.run(files, ctx);
        views.set(a.id, { a, ids }); if (a.title) setHeading(a);
      }
    } catch (e) {
      console.error('[Visor] acción', a.id, e); drop(a.id);
      const al = $('#alert'); body.classList.remove('mode-host'); open = null;
      const msg = h('p', { class: 'alert err', role: 'alert', text: 'No pude abrir «' + a.label + '»: ' + (e.message || e) + ' ' });
      const again = h('button', { type: 'button', class: 'btn', text: 'Reintentar' });
      again.addEventListener('click', () => { al.replaceChildren(); run(a, entries, opts); });
      msg.append(again); al.replaceChildren(msg);
    } finally { busy--; }
    render(); refreshActive();
  }

  /* un archivo suelto se abre solo; con varios, la persona elige qué hacer */
  async function ingest(files, opts = {}) {
    files = [...files].filter(Boolean); if (!files.length) return;
    const es = V.workspace.add(files, { from: opts.from });
    if (opts.from) { const al = $('#alert'); if (al) al.replaceChildren(h('p', { class: 'alert ok', role: 'status', text: 'Se añadió «' + es[0].name + '» a tu bandeja (creado desde «' + opts.from + '»). El archivo original no cambió.' })); }
    if (es.length === 1 && V.prefs && V.prefs.get('autoOpen')) {      // por defecto NO se abre nada solo: la persona elige
      const ok = V.actions.forSelection(es).filter(a => a.auto !== false);
      const a = ok.find(isActive) || ok[0];
      if (a) await run(a, es);
    } else { const s = $('#shell'); if (s && s.scrollIntoView) s.scrollIntoView({ block: 'nearest' }); }
  }
  const shell = { ingest, run, goHome, close, pick: (a, es) => run(a, es || V.workspace.selected()), state: () => open ? { action: open.a.id, ids: open.ids.slice() } : null };
  V.shell = shell;

  /* si quitas de la bandeja archivos que están abiertos, la vista se ajusta (o se cierra) */
  function syncOpen() {
    const all = V.workspace.entries;
    for (const [id, v] of views) if (id !== open?.a.id && !v.ids.every(i => all.some(e => e.id === i))) drop(id);
    if (!open) return;
    const left = all.filter(e => open.ids.includes(e.id));
    if (left.length === open.ids.length) return;
    if (!all.length || !left.length) { drop(open.a.id); resetEngines(); close(); return; }
    const a = open.a;
    if (typeof a.update === 'function') { open.ids = left.map(e => e.id); if (views.has(a.id)) views.get(a.id).ids = open.ids; a.update(left.map(e => e.file), left); }
    else if (a.accepts(left)) run(a, left, { keep: true });
    else { drop(a.id); close(); }
  }
  function resetEngines() { try { window.__batch.set([]); window.__tools.set([]); } catch (e) { console.error(e); } }
  async function removeEntry(e) {
    if (open && open.ids.includes(e.id) && !(await canLeave([e.file]))) return;
    V.workspace.remove(e.id);
    if (!V.workspace.selected().length && V.workspace.entries.length) V.workspace.selectAll();   // que nunca quede todo desmarcado sin motivo
  }

  /* ---- dibujo ---- */
  let renaming = null;
  function startRename(e) { renaming = e.id; render(); const i = $('#sh-files .rn'); if (i) { i.focus(); const d = i.value.lastIndexOf('.'); i.setSelectionRange(0, d > 0 ? d : i.value.length); } }
  function render() {
    const es = V.workspace.entries, sel = V.workspace.selected();
    body.classList.toggle('has-files', es.length > 0);
    trayScreen(es.length > 0);
    $('#shell').hidden = !es.length;
    $('#sh-title').textContent = es.length ? 'Tus archivos (' + es.length + ')' : 'Tus archivos';
    const allOn = es.length > 0 && sel.length === es.length;
    const sa = $('#sh-all'); sa.hidden = es.length < 2; sa.textContent = allOn ? 'Desmarcar todos' : 'Marcar todos';
    $('#sh-files').replaceChildren(...es.map(e => {
      const on = V.workspace.isSelected(e.id), shown = !!open && open.ids.includes(e.id);
      return h('li', { class: 'sh-file' + (on ? ' on' : '') + (shown ? ' shown' : '') },
        h('input', { type: 'checkbox', checked: on, 'aria-label': 'Marcar ' + e.name, onchange: () => V.workspace.toggle(e.id) }),
        renaming === e.id ? renameBox(e) : h('button', { type: 'button', class: 'nm', title: (on ? 'Desmarcar' : 'Marcar') + ' · doble clic para cambiar el nombre', text: e.name, onclick: () => V.workspace.toggle(e.id), ondblclick: () => startRename(e) }),
        h('span', { class: 'meta' }, h('span', { class: 'kd', text: V.kinds.label(e.kind) }), h('span', { class: 'sz', text: size(e.size) }), shown ? h('span', { class: 'op', text: 'abierto' }) : null, e.from ? h('span', { class: 'fr', title: 'Archivo creado a partir de «' + e.from + '»', text: 'creado desde ' + e.from }) : null),
        h('button', { type: 'button', class: 'ed', 'aria-label': 'Cambiar el nombre de ' + e.name, title: 'Cambiar el nombre', onclick: () => startRename(e) }, '✎'),
        h('button', { type: 'button', class: 'x', 'aria-label': 'Quitar ' + e.name + ' de la lista', title: 'Quitar de la lista', onclick: () => removeEntry(e) }, '✕'));
    }));
    const apps = sel.length ? V.actions.forSelection(sel) : [];
    $('#sh-hint').textContent = !es.length ? '' : !sel.length ? 'Marca uno o más archivos para ver qué puedes hacer con ellos.'
      : apps.length ? (open ? 'Con lo marcado puedes:' : '¿Qué quieres hacer con ' + (sel.length === 1 ? 'este archivo' : 'estos ' + sel.length + ' archivos') + '?')
      : 'Ninguna función sirve para esta mezcla de archivos. Marca menos, o de un solo tipo.';
    $('#sh-actions').replaceChildren(...apps.map(a => h('button', { type: 'button', class: 'sh-act', 'data-id': a.id, 'aria-pressed': String(isOpen(a, sel)), onclick: () => run(a, V.workspace.selected()) },
      icon(a.id), h('div', { class: 'tx' }, h('b', { text: a.label }), a.desc ? h('small', { text: a.desc }) : null), h('i', { class: 'go', 'aria-hidden': 'true' }))));
    const ss = $('#sh-sum'); if (ss) ss.textContent = open ? plural(open.ids.length, 'archivo abierto', 'archivos abiertos') + ' · ' + plural(sel.length, 'marcado', 'marcados') : sel.length ? sel[0].name + (sel.length > 1 ? ' y ' + (sel.length - 1) + ' más' : '') : '';
  }
  function renameBox(e) {
    let done = false;
    const finish = ok => { if (done) return; done = true; const v = i.value; renaming = null; if (ok && v.trim() && v.trim() !== e.name) { if (!V.workspace.rename(e.id, v)) { const al = $('#alert'); if (al) al.replaceChildren(h('p', { class: 'alert warn', text: 'No pude usar ese nombre (está vacío o ya hay otro archivo con él).' })); } } render(); };
    const i = h('input', { type: 'text', class: 'rn', value: e.name, 'aria-label': 'Nuevo nombre', onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); finish(true); } else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); } }, onblur: () => finish(true) });
    return i;
  }
  /* una tarjeta se resalta solo si es la vista abierta y con los mismos archivos que están marcados */
  const isOpen = (a, sel) => !!open && open.a.id === a.id && isActive(a) && sel.length === open.ids.length && sel.every(e => open.ids.includes(e.id));
  function refreshActive() {
    const sel = V.workspace.selected();
    document.querySelectorAll('#sh-actions .sh-act').forEach(b => { const a = V.actions.get(b.dataset.id); b.setAttribute('aria-pressed', String(!!a && isOpen(a, sel))); });
    syncWorking();
  }
  function renderCaps() {
    const GROUPS = [['Documentos', ['tools', 'markdown']], ['Imagen', ['imgedit', 'svg']], ['Video y audio', ['video-compress', 'video-mp4', 'quality']], ['Para cualquier archivo', []]];
    const groupOf = id => { const i = GROUPS.findIndex(g => g[1].includes(id)); return i < 0 ? GROUPS.length - 1 : i; };
    const card = a => h('li', null, h('button', { type: 'button', 'data-tool': a.id, title: a.desc || a.label }, icon(a.id), h('b', { text: a.label })));
    $('#caps').replaceChildren(...GROUPS.flatMap(([name], i) => {
      const list = V.actions.list().filter(a => groupOf(a.id) === i);
      return list.length ? [h('li', { class: 'caps-h', text: name }), ...list.map(card)] : [];
    }));
  }
  V.on('change', () => { syncOpen(); render(); refreshActive(); }); V.on('actions', () => { renderCaps(); render(); syncWorking(); });
  $('#sh-toggle').addEventListener('click', () => setCollapsed(!$('#shell').classList.contains('collapsed')));
  new MutationObserver(refreshActive).observe(body, { attributes: true, attributeFilter: ['class'] });
  const work = $('#work'); if (work) new MutationObserver(refreshActive).observe(work, { attributes: true, attributeFilter: ['hidden'] });

  /* ---- botones del shell ---- */
  $('#sh-add').addEventListener('click', () => $('#file').click());
  $('#sh-all').addEventListener('click', () => { const es = V.workspace.entries; if (V.workspace.selected().length === es.length) V.workspace.select([]); else V.workspace.selectAll(); });
  /* vacía la lista con todas las comprobaciones de cambios sin guardar; false = la persona se arrepintió */
  async function clearAll() {
    if (!(await window.__batch.guard()) || !(await canLeave())) return false;
    if (!(await window.Visor.projects.guardClear())) return false;
    open = null; [...views.keys()].forEach(drop);
    V.workspace.clear(); resetEngines(); close();
    return true;
  }
  $('#sh-clear').addEventListener('click', clearAll);

  /* ---- aviso visual al arrastrar archivos sobre la página ---- */
  let depth = 0;
  const hasFiles = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; body.classList.add('is-dragging'); } });
  addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; body.classList.remove('is-dragging'); } });
  /* los motores detienen el evento «drop» en fase de captura, así que se limpia al mover el puntero */
  const stopDrag = () => { if (depth || body.classList.contains('is-dragging')) { depth = 0; body.classList.remove('is-dragging'); } };
  addEventListener('drop', stopDrag, true); addEventListener('pointermove', stopDrag, { passive: true }); addEventListener('keydown', stopDrag);

  renderCaps(); render();
})();
