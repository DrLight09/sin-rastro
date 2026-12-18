/* Otras formas de entrada y atajos: pegar (Ctrl+V), abrir desde el sistema (app instalada) y la lista de atajos (tecla «?»).
   Todo local: nada sale del dispositivo. */
(() => {
  const V = window.Visor; if (!V) return;
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'text') n.textContent = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v != null) n.setAttribute(k, v); } n.append(...kids.filter(Boolean)); return n; };
  const editable = t => t && (/^(TEXTAREA|INPUT|SELECT)$/.test(t.tagName) || t.isContentEditable);

  /* Pegar: capturas, imágenes copiadas o archivos copiados del explorador */
  addEventListener('paste', e => {
    if (editable(e.target) && !(e.clipboardData && e.clipboardData.files && e.clipboardData.files.length)) return;   // pegar texto en un campo sigue funcionando
    const items = [...((e.clipboardData && e.clipboardData.files) || [])]; if (!items.length) return;
    e.preventDefault();
    const files = items.map((f, i) => f.name && f.name !== 'image.png' ? f : new File([f], 'captura-' + new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-') + (items.length > 1 ? '-' + (i + 1) : '') + '.' + ((f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')), { type: f.type, lastModified: Date.now() }));
    V.shell.ingest(files);
  });

  /* Abrir con… desde el sistema (solo app instalada en Chrome/Edge de escritorio) */
  if ('launchQueue' in window) {
    launchQueue.setConsumer(async p => {
      if (!p.files || !p.files.length) return;
      try {
        const fs = await Promise.all(p.files.map(h => h.getFile()));
        const pk = fs.filter(f => /\.sinrastro$/i.test(f.name)), rest = fs.filter(f => !pk.includes(f));
        if (pk.length) V.shell.ingest(pk);          // el módulo de proyectos reconoce el .sinrastro
        if (rest.length) V.shell.ingest(rest);
      } catch (err) { console.warn('[abrir con]', err); }
    });
  }

  /* Atajos */
  const KEYS = [
    ['Ctrl + V', 'Pegar una captura o archivos copiados'],
    ['Ctrl + S', 'Descargar el SVG o Markdown abierto'],
    ['Ctrl + Z / Ctrl + Y', 'Deshacer / rehacer en el editor SVG (fuera del cuadro de código)'],
    ['Rueda del ratón', 'Zoom hacia el cursor en el SVG'],
    ['Doble clic en un nodo', 'Borrar el nodo (editor de nodos)'],
    ['Doble clic en un nombre', 'Cambiar el nombre del archivo en la bandeja'],
    ['?', 'Mostrar esta ayuda'],
  ];
  function keysDialog() {
    if (document.querySelector('.keys-dlg')) return;
    const d = el('dialog', { class: 'pwdlg cfg-dlg keys-dlg', 'aria-label': 'Atajos de teclado' }, el('h2', { text: 'Atajos de teclado' }),
      el('table', {}, ...KEYS.map(([k, t]) => el('tr', {}, el('td', {}, el('kbd', { text: k })), el('td', { text: t })))),
      el('div', { class: 'btns', style: 'margin-top:12px' }, el('button', { type: 'button', class: 'btn', text: 'Cerrar', onclick: () => d.close() })));
    d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal();
  }
  addEventListener('keydown', e => { if (e.key === '?' && !e.ctrlKey && !e.metaKey && !editable(e.target)) { e.preventDefault(); keysDialog(); } });
  const k = document.getElementById('intro-keys'); if (k) k.addEventListener('click', keysDialog);
  const pj = document.getElementById('intro-proj'); if (pj) pj.addEventListener('click', () => V.projects && V.projects.openDialog());
  V.keysDialog = keysDialog;
})();
