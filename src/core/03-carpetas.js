/* En Android ni el APK ni el navegador dejan elegir una carpeta: se explica cómo tomar todos sus archivos
   y se abre el selector en modo de varios, en vez de entregar uno solo. */
(() => {
  if (!/Android/i.test(navigator.userAgent)) return;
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
