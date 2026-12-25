/* Acción de ejemplo, hecha solo con la API del núcleo: huella SHA-256 y detección de duplicados.
   Sirve de modelo para funciones nuevas: usa render(host, files) y no toca nada más. */
/* leer y calcular en un hilo aparte: con archivos grandes la pantalla no se congela */
function sha256(file) {
  const direct = async () => crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  let w, url;
  try {
    url = URL.createObjectURL(new Blob(["onmessage=async e=>{try{postMessage(await crypto.subtle.digest('SHA-256',await e.data.arrayBuffer()))}catch(x){postMessage(null)}}"], { type: 'text/javascript' }));
    w = new Worker(url);
  } catch (e) { if (url) URL.revokeObjectURL(url); return direct(); }
  return new Promise((ok, no) => {
    const end = () => { w.terminate(); URL.revokeObjectURL(url); };
    const fallback = () => { end(); direct().then(ok, no); };
    w.onmessage = e => { if (!e.data) return fallback(); end(); ok(e.data); };
    w.onerror = fallback;
    w.postMessage(file);
  });
}
Visor.actions.register({
  id: 'hash', order: 50, auto: false,
  label: 'Huella SHA-256', desc: 'Identificador único del contenido; detecta archivos idénticos.',
  title: 'Huella (SHA-256)',
  lede: 'Dos archivos con la misma huella tienen exactamente el mismo contenido, aunque se llamen distinto.',
  accepts: es => es.length > 0,
  async render(host, files) {
    const t = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
    if (!(window.crypto && crypto.subtle)) { host.append(t('p', 'Este navegador no permite calcular huellas desde un archivo local.', 'alert err')); return; }
    const panel = t('div', null, 'tpanel'), table = t('table', null, 'hashtable');
    table.innerHTML = '<thead><tr><th>Archivo</th><th>SHA-256</th></tr></thead>';
    const tb = t('tbody'); table.append(tb); panel.append(t('h2', 'Huellas'), table); host.append(panel);
    const rows = files.map(f => { const tr = t('tr'), c1 = t('td', f.name), c2 = t('td', 'Calculando…'); tr.append(c1, c2); tb.append(tr); return { f, tr, c2 }; });
    const seen = new Map();
    async function compute(r) {
      r.c2.textContent = 'Calculando…';
      try {
        if (r.f.size > 1.5 * 2 ** 30) throw new Error('es demasiado grande para calcularlo aquí (más de 1,5 GB).');
        const d = new Uint8Array(await sha256(r.f));
        const hex = [...d].map(b => b.toString(16).padStart(2, '0')).join('');
        r.c2.replaceChildren(t('code', hex));
        if (seen.has(hex)) { r.tr.classList.add('dup'); seen.get(hex).tr.classList.add('dup'); r.c2.append(document.createElement('br'), t('small', 'Idéntico a «' + seen.get(hex).f.name + '»')); }
        else seen.set(hex, r);
      } catch (e) {
        const again = t('button', 'Reintentar', 'btn'); again.type = 'button'; again.onclick = () => compute(r);
        r.c2.replaceChildren('No pude leerlo: ' + (e.message || e) + ' ', again);
      }
    }
    for (const r of rows) await compute(r);
  },
});
