/* =====================================================================
   AJUSTES — preferencias de pantalla (nunca archivos): botón «Instalar app»,
   abrir solo la primera acción, y ocultar la lista de archivos mientras editas.
   Se recuerdan en este navegador (localStorage). Si no está disponible, funcionan igual durante la sesión.
   API: Visor.prefs.get(clave) · set(clave, valor) · on(fn)
   ===================================================================== */
(() => {
  'use strict';
  const KEY = 'adentro.ajustes', DEF = { showInstall: true, autoOpen: false, hideTray: false, zipDate: false, warnClose: true };
  const P = Object.assign({}, DEF), subs = [];
  try { Object.assign(P, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* sin almacenamiento */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) { /* sin almacenamiento */ } };
  const t = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) { if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e) e[k] = v; else e.setAttribute(k, v); }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  };
  const SVG = d => '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';

  const files = Visor.nav.add({ id: 'tray', domId: 'sh-hide', order: 10, label: 'Ocultar archivos', icon: 'M3 5h18v14H3zM9 5v14',
    run: () => prefs.set('hideTray', !P.hideTray), visible: () => document.body.classList.contains('is-working') });
  Visor.nav.add({ id: 'settings', domId: 'cfg-open', order: 40, label: 'Ajustes', bar: true, icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z', run: () => openScreen() });
  function apply() {
    const b = document.body;
    b.classList.toggle('hide-install', !P.showInstall);
    b.classList.toggle('tray-hidden', !!P.hideTray);
    files.button.title = P.hideTray ? 'Mostrar la lista de archivos' : 'Ocultar la lista de archivos para tener más espacio';
    files.button.setAttribute('aria-pressed', String(!!P.hideTray));
    files.update({ label: P.hideTray ? 'Mostrar archivos' : 'Ocultar archivos' });
  }
  const prefs = {
    get: k => P[k],
    set(k, v) { P[k] = v; save(); apply(); subs.forEach(f => { try { f(k, v); } catch (e) { console.error(e); } }); },
    reset() { Object.assign(P, DEF); save(); apply(); },
    on: f => subs.push(f),
  };
  Visor.prefs = prefs;

  /* pantalla completa (como el Visor): «atrás» del teléfono, Esc o la flecha la cierran */
  let screen = null;
  function openScreen() {
    if (screen) return;
    const dlg = screen = t('dialog', { class: 'cfg-screen', 'aria-label': 'Ajustes' });
    const close = Visor.router.openLayer(() => { screen = null; dlg.close(); dlg.remove(); }, 5);
    const V = window.Visor;
    const row = (title, desc, control, id) => t('div', { class: 'cfg-item' }, t('label', { htmlFor: id }, t('b', { text: title }), desc), control);
    const toggle = (id, on, change) => t('input', { type: 'checkbox', class: 'cfg-switch', id, checked: on, onchange: e => change(e.target.checked) });
    const opt = (key, title, desc) => row(title, t('small', { text: desc }), toggle('cfg-' + key, !!P[key], v => prefs.set(key, v)), 'cfg-' + key);
    const group = (title, ...rows) => t('section', { class: 'cfg-group' }, t('h3', { text: title }), t('div', { class: 'cfg-card' }, ...rows));
    const back = t('button', { type: 'button', class: 'btn cfg-back', 'aria-label': 'Volver', onclick: () => close() });
    back.innerHTML = SVG('M15 5l-7 7 7 7');

    /* almacenamiento: cifras reales y solo se borra lo que se puede volver a calcular */
    const size = n => n < 1048576 ? Math.ceil(n / 1024) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB';
    const total = t('small', { text: 'Calculando…' }), copy = t('small'), saved = t('small'), proj = t('small');
    const autos = async () => (await V.projects.list()).filter(r => r.auto);
    async function measure() {
      try {
        const all = await V.projects.list(), sum = l => l.reduce((n, r) => n + (r.bytes || 0), 0);
        const mine = all.filter(r => !r.auto);
        copy.textContent = size(sum(all.filter(r => r.auto)));
        proj.textContent = `${mine.length} guardados, ${size(sum(mine))}`;
        const a = await V.analysis.stats();
        saved.textContent = `${a.count} archivos, ${size(a.bytes)}`;
        const q = await navigator.storage?.estimate?.();
        total.textContent = q ? size(q.usage || 0) : 'No disponible';
      } catch (e) { total.textContent = 'No pude medirlo'; console.warn('[Ajustes]', e); }
    }
    const clean = (text, question, run) => t('button', { type: 'button', class: 'btn', text, onclick: async () => {
      if (!await V.ui.confirm(question, { ok: text, danger: true })) return;
      try { await run(); } catch (e) { await V.ui.alert('No pude borrarlo: ' + (e.message || e)); }
      measure();
    } });

    dlg.append(t('div', { class: 'cfg-top' }, back, t('h2', { text: 'Ajustes' })), t('div', { class: 'cfg-body' },
      group('Apariencia', row('Tema', null, t('select', { id: 'cfg-tema', onchange: e => window.Tema.set(e.target.value) }, ...['oscuro', 'claro', 'sistema'].map(v => t('option', { value: v, text: v[0].toUpperCase() + v.slice(1), selected: window.Tema.get() === v }))), 'cfg-tema')),
      group('Al usar la app',
        opt('autoOpen', 'Abrir al añadir', 'Ejecuta la primera acción en cuanto subes un archivo.'),
        opt('hideTray', 'Ocultar la lista al editar', 'Deja más espacio para el contenido.'),
        opt('zipDate', 'Conservar la fecha original', 'Entrega el archivo dentro de un .zip.'),
        V.native ? null : opt('warnClose', 'Avisar antes de cerrar', 'Cuando hay cambios sin guardar.'),
        V.canInstall?.() ? opt('showInstall', 'Botón «Instalar app»', 'En la barra superior.') : null),
      group('Almacenamiento',
        row('Espacio usado por la app', total),
        row('Proyectos', proj, t('button', { type: 'button', class: 'btn', text: 'Administrar', onclick: () => document.querySelector('.appnav [data-id="projects"]').click() })),
        row('Copia automática', t('small', { text: 'Permite recuperar el trabajo y sus análisis.' }), toggle('cfg-draft', P.autoDraft !== false, async v => {
          prefs.set('autoDraft', v);
          if (!v) for (const r of await autos()) await V.projects.remove(r.id);
          measure();
        }), 'cfg-draft'),
        row('Espacio de la copia', copy, clean('Borrar', '¿Borrar las copias automáticas? El trabajo sin guardar ya no se podrá recuperar.', async () => { for (const r of await autos()) await V.projects.remove(r.id); })),
        row('Análisis guardados', saved, clean('Limpiar', '¿Borrar los análisis guardados? Se volverán a calcular cuando hagan falta.', () => V.analysis.clear()))),
      t('p', { class: 'md-info', text: `Tus archivos no salen de ${V.here}.` })));
    measure();
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
    dlg.addEventListener('close', () => close());
    document.body.append(dlg); dlg.showModal();
  }
  apply();
})();
