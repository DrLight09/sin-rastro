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
  const size = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB';
  const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);
  const IC = { metadata: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6', tools: 'M12 3 3 8l9 5 9-5zM3 13l9 5 9-5', quality: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6', batch: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4', hash: 'M4 9h16M4 15h16M10 3 8 21M16 3l-2 18', markdown: 'M3 6h18v12H3zM6 15V9l2.5 3L11 9v6M15 9v6M13 13l2 2 2-2' };
  const icon = id => { const i = h('i', { class: 'ico', 'aria-hidden': 'true' }); i.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + (IC[id] || 'M5 12h14M12 5l7 7-7 7') + '"/></svg>'; return i; };
  /* «trabajando» = ya se eligió una acción: la lista de archivos se pliega y las acciones pasan a ser navegación */
  const setCollapsed = c => { $('#shell').classList.toggle('collapsed', c); $('#sh-toggle').setAttribute('aria-expanded', String(!c)); };
  function syncWorking() {
    const w = !!document.querySelector('#sh-actions .sh-act[aria-pressed="true"]');
    body.classList.toggle('is-working', w);
    if (w && !wasWorking) setCollapsed(true); else if (!w) setCollapsed(false);
    wasWorking = w;
  }

  const H1 = $('header h1'), LEDE = $('header .lede'), HOME = { h1: H1.textContent, lede: LEDE.textContent, title: document.title };
  const navIds = ['#m-meta', '#m-tools', '#m-qual', '#m-batch'];
  let hostId = null, entering = false, wasWorking = false;

  function setHeading(a) {
    H1.textContent = a.title || a.label;
    const l = a.lede || a.desc; if (l) LEDE.textContent = l;
    document.title = (a.title || a.label) + ' — sin conexión';
  }
  function goHome() {
    $('#m-meta').click();
    try { show('intro'); } catch (e) { /* el visor de metadatos aún no mostró nada */ }
    H1.textContent = HOME.h1; LEDE.textContent = HOME.lede; document.title = HOME.title;
  }
  /* al usar cualquier botón interno de modo, la pantalla genérica se cierra */
  navIds.forEach(s => $(s).addEventListener('click', () => { if (!entering) { body.classList.remove('mode-host'); hostId = null; } refreshActive(); }));

  const isActive = a => typeof a.isActive === 'function' ? !!a.isActive() : (a.render ? body.classList.contains('mode-host') && hostId === a.id : false);

  async function run(a, entries) {
    const files = entries.map(e => e.file);
    const ctx = { entries, workspace: V.workspace, host: $('#host-body'), shell };
    try {
      if (a.render) {
        entering = true; $('#m-meta').click(); entering = false;
        body.classList.add('mode-host'); hostId = a.id; setHeading(a);
        ctx.host.replaceChildren(); await a.render(ctx.host, files, ctx);
      } else {
        hostId = null; await a.run(files, ctx); if (a.title) setHeading(a);
      }
    } catch (e) {
      console.error('[Visor] acción', a.id, e);
      const al = $('#alert'); body.classList.remove('mode-host');
      al.replaceChildren(h('p', { class: 'alert err', text: 'No pude abrir «' + a.label + '»: ' + (e.message || e) }));
    }
    refreshActive();
  }

  /* un archivo suelto se abre solo; con varios, la persona elige qué hacer */
  async function ingest(files) {
    files = [...files].filter(Boolean); if (!files.length) return;
    const es = V.workspace.add(files);
    if (es.length === 1) {
      const ok = V.actions.forSelection(es).filter(a => a.auto !== false);
      const a = ok.find(isActive) || ok[0];
      if (a) await run(a, es);
    } else { const s = $('#shell'); if (s && s.scrollIntoView) s.scrollIntoView({ block: 'nearest' }); }
  }
  const shell = { ingest, run, goHome, pick: (a, es) => run(a, es || V.workspace.selected()) };
  V.shell = shell;

  /* ---- dibujo ---- */
  function render() {
    const es = V.workspace.entries, sel = V.workspace.selected();
    body.classList.toggle('has-files', es.length > 0);
    $('#shell').hidden = !es.length;
    $('#sh-title').textContent = es.length ? 'Tus archivos (' + es.length + ')' : 'Tus archivos';
    $('#sh-all').hidden = es.length < 2 || sel.length === es.length;
    $('#sh-files').replaceChildren(...es.map(e => {
      const on = V.workspace.isSelected(e.id);
      return h('li', { class: 'sh-file' + (on ? ' on' : '') },
        h('input', { type: 'checkbox', checked: on, 'aria-label': 'Seleccionar ' + e.name, onchange: () => V.workspace.toggle(e.id) }),
        h('button', { type: 'button', class: 'nm', title: 'Usar solo este archivo', text: e.name, onclick: () => V.workspace.select([e.id]) }),
        h('span', { class: 'meta' }, h('span', { class: 'kd', text: V.kinds.label(e.kind) }), h('span', { class: 'sz', text: size(e.size) })),
        h('button', { type: 'button', class: 'x', 'aria-label': 'Quitar ' + e.name + ' de la lista', title: 'Quitar de la lista', onclick: () => V.workspace.remove(e.id) }, '✕'));
    }));
    const apps = sel.length ? V.actions.forSelection(sel) : [];
    $('#sh-hint').textContent = !es.length ? '' : !sel.length ? 'Marca al menos un archivo para ver qué puedes hacer con él.'
      : apps.length ? '¿Qué quieres hacer con ' + (sel.length === 1 ? 'este archivo' : 'estos ' + sel.length + ' archivos') + '?'
      : 'Ninguna función aplica a esta mezcla de archivos. Marca menos archivos o de un solo tipo.';
    $('#sh-actions').replaceChildren(...apps.map(a => h('button', { type: 'button', class: 'sh-act', 'data-id': a.id, 'aria-pressed': String(isActive(a)), onclick: () => run(a, V.workspace.selected()) },
      icon(a.id), h('div', { class: 'tx' }, h('b', { text: a.label }), a.desc ? h('small', { text: a.desc }) : null), h('i', { class: 'go', 'aria-hidden': 'true' }))));
    const ss = $('#sh-sum'); if (ss) ss.textContent = sel.length ? sel[0].name + (sel.length > 1 ? ' y ' + (sel.length - 1) + ' más' : '') : '';
  }
  function refreshActive() {
    document.querySelectorAll('#sh-actions .sh-act').forEach(b => { const a = V.actions.get(b.dataset.id); b.setAttribute('aria-pressed', String(!!a && isActive(a))); });
    syncWorking();
  }
  function renderCaps() {
    $('#caps').replaceChildren(...V.actions.list().map(a => h('li', null, h('b', { text: a.label }), a.desc ? h('span', { text: a.desc }) : null)));
  }
  V.on('change', () => { render(); syncWorking(); }); V.on('actions', () => { renderCaps(); render(); syncWorking(); });
  $('#sh-toggle').addEventListener('click', () => setCollapsed(!$('#shell').classList.contains('collapsed')));
  new MutationObserver(refreshActive).observe(body, { attributes: true, attributeFilter: ['class'] });
  const work = $('#work'); if (work) new MutationObserver(refreshActive).observe(work, { attributes: true, attributeFilter: ['hidden'] });

  /* ---- botones del shell ---- */
  $('#sh-add').addEventListener('click', () => $('#file').click());
  $('#sh-all').addEventListener('click', () => V.workspace.selectAll());
  $('#sh-clear').addEventListener('click', () => {
    if (typeof confirmDiscard === 'function' && !confirmDiscard()) return;
    V.workspace.clear();
    try { window.__batch.set([]); window.__tools.set([]); window.__qual.clear(); } catch (e) { console.error(e); }
    goHome(); render();
  });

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
