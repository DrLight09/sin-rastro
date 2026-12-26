/* Un solo camino para pedir una carpeta. En el APK la abre el selector nativo y los archivos llegan con su
   ruta, como en el escritorio; lo mismo sirve para lo que otra app comparte con Adentro. */
(() => {
  const V = window.Visor, cap = window.Capacitor, plugin = cap?.isNativePlatform?.() ? cap.Plugins.Adentro : null;
  const refs = new WeakMap();   // File -> documento de Android; dura mientras la app siga abierta
  if (plugin) V.phone = { ref: file => refs.get(file), remove: options => plugin.remove(options), restore };
  /* devuelve Map uri -> File de los que siguen en el teléfono sin cambios */
  async function restore(list) {
    const { found } = await plugin.restore({ files: list });
    if (!found.length) return new Map();
    const files = await new Promise(ok => { const p = picker('Recuperar', 'application/x-restaurar', ok); document.body.append(p.input); p.open(); });
    return new Map(files.map((f, i) => {
      if (found[i].path.includes('/')) Object.defineProperty(f, 'webkitRelativePath', { value: found[i].path });
      refs.set(f, found[i]);
      return [found[i].uri, f];
    }));
  }
  function picker(label, accept, onFiles) {
    const input = Object.assign(document.createElement('input'), { type: 'file', hidden: true, multiple: true });
    input.setAttribute('aria-label', label);
    if (plugin) input.accept = accept; else input.setAttribute('webkitdirectory', '');
    input.addEventListener('change', async () => {
      const files = [...input.files];
      input.value = '';
      if (plugin && accept === 'application/x-carpeta') {
        const { paths, refs: found } = await plugin.paths();
        files.forEach((f, i) => Object.defineProperty(f, 'webkitRelativePath', { value: paths[i] || f.name }));
        files.forEach((f, i) => { if (found?.[i] && paths[i]?.split('/').pop() === f.name) refs.set(f, found[i]); });
      }
      if (accept === 'application/x-carpeta' && plugin) {
        done();
        if (full) V.ui.alert(`La carpeta es muy grande: cargué los primeros ${files.length} archivos. Elige una subcarpeta para ver el resto.`);
      }
      if (files.length) onFiles(files);
    });
    return { input, open: () => input.click() };
  }
  V.folderPicker = (label, onFiles) => picker(label, 'application/x-carpeta', onFiles);
  if (!plugin) return;

  /* avance mientras Android recorre la carpeta, con opción de cancelar */
  let box = null, full = false;
  const done = () => { box?.remove(); box = null; };
  function scanning(e) {
    if (e.done && !e.total) return done();
    if (!box) {
      box = Object.assign(document.createElement('div'), { id: 'toast' });
      box.setAttribute('role', 'status');
      box.className = 'scan-toast';
      const stop = Object.assign(document.createElement('button'), { type: 'button', className: 'btn sm', textContent: 'Cancelar', onclick: () => plugin.cancelScan() });
      box.append(document.createElement('span'), ' ', stop);
    }
    /* el Visor es una ventana que tapa la página: el aviso va dentro de la que esté encima */
    const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
    if (box.parentNode !== host) host.append(box);
    full = e.full;
    box.firstChild.textContent = e.done ? `Abriendo ${e.total} archivos, un momento…` : `Leyendo la carpeta: ${e.total} archivos`;
    if (e.done) box.lastChild.remove();
  }
  plugin.addListener('carpeta', scanning);

  /* otra app compartió archivos: Android solo deja recibirlos tras un toque */
  const shared = picker('Archivos compartidos', 'application/x-compartido', files => V.shell.ingest(files));
  const open = Object.assign(document.createElement('button'), { type: 'button', className: 'btn primary shared-files', hidden: true });
  open.onclick = () => { open.hidden = true; shared.open(); };
  const offer = ({ total }) => { open.hidden = !total; open.textContent = total === 1 ? 'Abrir el archivo compartido' : `Abrir los ${total} archivos compartidos`; };
  document.body.append(shared.input, open);
  plugin.addListener('compartido', offer);
  plugin.pending().then(offer);
})();
/* En Android el navegador no deja elegir una carpeta: se explica cómo tomar todos sus archivos
   y se abre el selector en modo de varios, en vez de entregar uno solo. */
(() => {
  if (window.Capacitor?.isNativePlatform?.() || !/Android/i.test(navigator.userAgent)) return;
  const open = HTMLInputElement.prototype.click;
  function ask(input) {
    const dlg = document.createElement('dialog'), el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text, className: cls || '' });
    dlg.className = 'pwdlg ui-dlg';
    const go = el('button', 'Elegir archivos', 'btn primary'), no = el('button', 'Cancelar', 'btn');
    go.type = no.type = 'button';
    go.onclick = () => { input.removeAttribute('webkitdirectory'); input.multiple = true; dlg.close(); open.call(input); };
    no.onclick = () => dlg.close();
    dlg.addEventListener('close', () => dlg.remove());
    dlg.append(el('h2', 'Añadir una carpeta'), el('p', 'Aquí Android no deja elegir la carpeta entera. Entra en ella, mantén pulsado un archivo, abre el menú ⋮, toca «Seleccionar todo» y confirma.'), go, document.createTextNode(' '), no);
    document.body.append(dlg); dlg.showModal();
  }
  const take = input => input instanceof HTMLInputElement && input.type === 'file' && input.hasAttribute('webkitdirectory');
  HTMLInputElement.prototype.click = function () { if (take(this)) ask(this); else open.call(this); };
  document.addEventListener('click', e => { if (take(e.target)) { e.preventDefault(); ask(e.target); } }, true);
})();
