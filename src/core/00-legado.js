/* Único lugar que conoce el nombre anterior de la app: traslada lo guardado con él para no perder nada.
   Se puede borrar cuando todos los equipos hayan abierto esta versión y no queden archivos .sinrastro. */
window.Legado = (() => {
  const DB = 'sinrastro-proyectos';
  try {
    for (const key of Object.keys(localStorage)) {
      const next = key.replace(/^sinrastro\./, 'adentro.').replace(/^sr-/, 'ad-');
      if (next === key) continue;
      if (localStorage.getItem(next) === null) localStorage.setItem(next, localStorage.getItem(key));
      localStorage.removeItem(key);
    }
  } catch (e) { /* sin almacenamiento */ }
  indexedDB?.deleteDatabase('sr-mm');   // caché de análisis: se recalcula
  window.caches?.keys().then(names => names.filter(n => n.startsWith('sin-rastro-')).forEach(n => caches.delete(n))).catch(() => {});

  const done = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  /* copia los proyectos y solo borra la base anterior cuando todos quedaron escritos */
  async function moveProjects(target, store) {
    if (!(await indexedDB.databases()).some(d => d.name === DB)) return;
    const old = await done(indexedDB.open(DB));
    const records = old.objectStoreNames.contains(store) ? await done(old.transaction(store).objectStore(store).getAll()) : [];
    await new Promise((ok, no) => {
      const tx = target.transaction(store, 'readwrite');
      records.forEach(r => tx.objectStore(store).put(r));
      tx.oncomplete = ok; tx.onabort = () => no(tx.error);
    });
    old.close();
    indexedDB.deleteDatabase(DB);
  }
  return { moveProjects, app: 'sin-rastro', file: /\.(adentro|sinrastro)$/i, accept: '.adentro,.sinrastro' };
})();
