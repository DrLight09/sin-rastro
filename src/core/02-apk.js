/* Solo dentro del APK: el WebView no sabe descargar, así que se guarda en Documentos/Adentro. */
(() => {
  const cap = window.Capacitor;
  if (!cap?.isNativePlatform?.()) return;
  document.documentElement.classList.add('apk');
  navigator.storage?.persist?.();   // que Android no borre los proyectos si falta espacio
  // la app ya va instalada: sin service worker, para no servir una versión vieja tras actualizar
  if (navigator.serviceWorker) navigator.serviceWorker.register = () => Promise.resolve();
  window.showSaveFilePicker = undefined;   // un solo camino de guardado dentro del APK
  const fs = cap.Plugins.Filesystem, directory = 'DOCUMENTS', CHUNK = 1 << 20;
  const base64 = blob => new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });
  let box, timer, queue = Promise.resolve();
  function note(text, retry) {
    box?.remove(); clearTimeout(timer);
    box = Object.assign(document.createElement('div'), { textContent: text + ' ', role: 'status' });
    box.style.cssText = 'position:fixed;left:12px;right:12px;bottom:90px;z-index:9999;padding:12px 16px;border-radius:14px;background:#141a1f;color:#fff';
    if (retry) box.append(Object.assign(document.createElement('button'), { type: 'button', textContent: 'Reintentar', className: 'btn', onclick: retry }));
    else timer = setTimeout(() => box.remove(), 6000);
    (document.querySelector('dialog[open]:modal') || document.body).append(box);
  }
  async function save(blob, name) {
    try {
      const dot = name.lastIndexOf('.'), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
      let path = 'Adentro/' + name;
      for (let n = 2; await fs.stat({ path, directory }).then(() => true, () => false); n++) path = `Adentro/${stem} (${n})${ext}`;
      note('Guardando…');
      for (let at = 0; !at || at < blob.size; at += CHUNK)
        await fs[at ? 'appendFile' : 'writeFile']({ path, directory, recursive: true, data: await base64(blob.slice(at, at + CHUNK)) });
      note('Guardado en Documentos/' + path);
    } catch (e) { note('No pude guardar: ' + (e.message || e), () => save(blob, name)); }
  }
  function take(a) {
    if (!a?.hasAttribute('download') || !/^(blob|data):/.test(a.href)) return false;
    const blob = fetch(a.href).then(r => r.blob()), name = (a.download || 'archivo').replace(/[\\/:*?"<>|]/g, '_');
    queue = queue.then(async () => save(await blob, name)).catch(e => note('No pude guardar: ' + (e.message || e)));
    return true;
  }
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (!take(this)) click.call(this); };
  document.addEventListener('click', e => { if (take(e.target.closest?.('a'))) e.preventDefault(); }, true);
})();
