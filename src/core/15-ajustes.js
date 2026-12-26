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
    const opt = (key, title, desc, invert) => {
      const id = 'cfg-' + key, cb = t('input', { type: 'checkbox', id, checked: invert ? !P[key] : !!P[key], onchange: () => prefs.set(key, invert ? !cb.checked : cb.checked) });
      return t('div', { class: 'cfg-row' }, cb, t('label', { htmlFor: id }, t('b', { text: title }), t('small', { text: desc })));
    };
    const back = t('button', { type: 'button', class: 'btn cfg-back', 'aria-label': 'Volver', onclick: () => close() });
    back.innerHTML = SVG('M15 5l-7 7 7 7');
    const reset = t('button', { type: 'button', class: 'btn', text: 'Restablecer', onclick: () => { prefs.reset(); dlg.querySelectorAll('input[type=checkbox]').forEach(cb => { const k = cb.id.slice(4); cb.checked = !!P[k]; }); } });
    dlg.append(t('div', { class: 'cfg-top' }, back, t('h2', { text: 'Ajustes' })), t('div', { class: 'cfg-body' },
      t('p', { class: 'md-info', style: 'margin:0 0 10px', text: `Tus archivos no salen de ${window.Visor.here}. Se guardan en los proyectos que crees y en la copia automática de seguridad.` }),
      t('div', { class: 'cfg-row' }, t('label', { htmlFor: 'cfg-tema' }, t('b', { text: 'Tema' })),
        t('select', { id: 'cfg-tema', onchange: e => window.Tema.set(e.target.value) }, ...['oscuro', 'claro', 'sistema'].map(v => t('option', { value: v, text: v[0].toUpperCase() + v.slice(1), selected: window.Tema.get() === v })))),
      ...(window.Visor.canInstall?.() ? [opt('showInstall', 'Mostrar el botón «Instalar app»', 'Aparece solo si el navegador permite instalarla.')] : []),
      opt('autoOpen', 'Abrir la primera acción al subir un archivo', 'Si está apagado, al subir un archivo eliges tú qué hacer con él.'),
      opt('hideTray', 'Ocultar la lista de archivos mientras edito', 'Deja más espacio para el contenido. También puedes usar el botón «Ocultar archivos» de arriba.'),
      opt('zipDate', 'Descargar en un .zip con la fecha original', 'El navegador no puede cambiar la fecha de un archivo que descarga. Dentro de un .zip la conserva: al extraerlo, el archivo vuelve a tener su fecha original y mantiene su lugar en la galería.'),
      ...(window.Visor.native ? [] : [opt('warnClose', 'Avisar al cerrar la pestaña con cambios sin guardar', 'Es el único aviso que muestra el propio navegador (no se puede personalizar). Si lo apagas, la app nunca usa ventanas del navegador.')]),
      t('div', { class: 'btns', style: 'margin-top:14px' }, reset)));
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
    dlg.addEventListener('close', () => close());
    document.body.append(dlg); dlg.showModal();
  }
  apply();
})();
