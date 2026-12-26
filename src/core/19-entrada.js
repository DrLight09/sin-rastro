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
        const pk = fs.filter(f => window.Legado.file.test(f.name)), rest = fs.filter(f => !pk.includes(f));
        if (pk.length) V.shell.ingest(pk);          // el módulo de proyectos reconoce el .adentro
        if (rest.length) V.shell.ingest(rest);
      } catch (err) { console.warn('[abrir con]', err); }
    });
  }


  /* Crear un archivo desde cero: se escribe o pega el código y se agrega a la bandeja */
  const BLANK = { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">\n  \n</svg>\n', md: '# Título\n\n' };
  const uniqueName = (n) => { const have = new Set(V.workspace.entries.map(e => e.name)); if (!have.has(n)) return n; const m = /^(.*?)(\.[^.]*)?$/.exec(n); let i = 2; while (have.has(m[1] + '-' + i + (m[2] || ''))) i++; return m[1] + '-' + i + (m[2] || ''); };
  async function addFromText(kind, name, text) {
    const ext = kind === 'svg' ? '.svg' : '.md', nm = name.replace(/[\\/:*?"<>|#&']/g, '').trim() || 'nuevo';
    const fn = uniqueName(/\.(svgz?|md|markdown)$/i.test(nm) ? nm : nm + ext);
    const file = new File([text], fn, { type: kind === 'svg' ? 'image/svg+xml' : 'text/markdown', lastModified: Date.now() });
    await V.shell.ingest([file]);
    const e = V.workspace.entries.find(x => x.name === fn);
    if (e) { V.workspace.select([e.id]); const a = V.actions.forSelection([e]).find(x => x.id === (kind === 'svg' ? 'svg' : 'markdown')); if (a) V.shell.pick(a, [e]); }
  }
  function newDialog(kind0) {
    if (document.querySelector('.new-dlg')) return;
    let kind = kind0 || 'svg';
    const kSel = el('select', { 'aria-label': 'Tipo de archivo' }), nameIn = el('input', { type: 'text', class: 'ui-in', 'aria-label': 'Nombre del archivo', value: 'nuevo', spellcheck: 'false' });
    [['svg', 'SVG (dibujo)'], ['md', 'Markdown (texto)']].forEach(([v, l]) => kSel.append(new Option(l, v))); kSel.value = kind;
    const ta = el('textarea', { class: 'new-ta', rows: '12', spellcheck: 'false', 'aria-label': 'Código', placeholder: 'Pega aquí el código' }); ta.value = '';
    const err = el('p', { class: 'alert err', hidden: true, role: 'alert' });
    const go = async () => {
      let txt = ta.value; if (!txt.trim()) txt = BLANK[kSel.value];
      if (kSel.value === 'svg') {
        if (window.__svgGeo && window.__svgGeo.fixXmlns && /<svg\b/i.test(txt) && !/xmlns\s*=/.test(txt)) txt = window.__svgGeo.fixXmlns(txt);
        const d = new DOMParser().parseFromString(txt, 'image/svg+xml'), pe = d.querySelector('parsererror');
        if (pe || !d.documentElement || d.documentElement.localName !== 'svg') { const lc = pe && /line (\d+) at column (\d+)/.exec(pe.textContent); err.textContent = 'Eso no es un SVG válido' + (lc ? ': hay un error de sintaxis en la línea ' + lc[1] + ', columna ' + lc[2] + ' (revisa que cada etiqueta se cierre).' : pe ? ': hay un error de sintaxis.' : ' (debe empezar con <svg …>).'); err.hidden = false; return; }
      }
      dlg.close(); await addFromText(kSel.value, nameIn.value, txt);
    };
    const dlg = el('dialog', { class: 'pwdlg cfg-dlg new-dlg', 'aria-label': 'Crear archivo' }, el('h2', { text: 'Crear archivo' }),
      el('p', { class: 'md-info', text: 'Escribe o pega el código. Si lo dejas vacío, se crea uno en blanco. Se agrega a tu bandeja y se abre en el editor; no se guarda en ningún lado hasta que lo descargues o lo pongas en un proyecto.' }),
      el('label', { class: 'ie-row' }, el('span', { class: 'ie-l', text: 'Tipo' }), kSel), el('label', { class: 'ie-row' }, el('span', { class: 'ie-l', text: 'Nombre' }), nameIn), ta, err,
      el('div', { class: 'btns', style: 'margin-top:12px' }, el('button', { type: 'button', class: 'btn', text: 'Cancelar', onclick: () => dlg.close() }), el('button', { type: 'button', class: 'btn primary', text: 'Agregar', onclick: go })));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg); dlg.showModal(); ta.focus();
  }
  V.newFileDialog = newDialog;
  for (const [id, k] of [['sh-new', 'svg'], ['intro-new', 'svg']]) { const b = document.getElementById(id); if (b) b.addEventListener('click', () => newDialog(k)); }
  /* pegar código SVG con Ctrl+V fuera de un campo: se crea el archivo solo */
  addEventListener('paste', e => {
    if (editable(e.target)) return; const txt = e.clipboardData && e.clipboardData.getData('text/plain');
    if (txt && !(e.clipboardData.files && e.clipboardData.files.length) && /^\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)?<svg\b/i.test(txt)) { e.preventDefault(); addFromText('svg', 'pegado', txt); }
  });

  /* Atajos */
  const KEYS = [
    ['Ctrl + V', 'Pegar una captura o archivos copiados'],
    ['Ctrl + S', 'Descargar el SVG o Markdown abierto'],
    ['Ctrl + Z / Ctrl + Y', 'Deshacer / rehacer en el editor SVG (fuera del cuadro de código)'],
    ['Rueda del ratón / pellizco', 'Zoom hacia el cursor (SVG e imágenes)'],
    ['+  −  0  1  F', 'Con el dibujo enfocado: acercar, alejar, ajustar, tamaño real, ver solo el dibujo (F)'],
    ['Flechas', 'Mover el dibujo; en Nodos, empujar el nodo elegido (Mayús ×10, Alt ×0,1)'],
    ['Doble clic en un nodo', 'Borrar el nodo (editor de nodos); Supr también'],
    ['Mayús + clic / arrastrar (Nodos)', 'Elegir varios nodos; con varios se pueden alinear o repartir'],
    ['Mayús al arrastrar un nodo o manejador', 'Mover solo en horizontal o vertical (el manejador sale recto de su nodo)'],
    ['Alt al arrastrar', 'Sin imán (nodos y referencia); en un manejador, invierte «mover juntos»'],
    ['Mayús al escalar la referencia', 'Sin mantener la proporción'],
    ['Doble clic en un nombre', 'Cambiar el nombre del archivo en la bandeja'],
    ['Ctrl + V (con código SVG copiado)', 'Crea un archivo SVG con ese código'],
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
