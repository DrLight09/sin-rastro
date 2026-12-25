/* Tema: oscuro (predeterminado), claro o el del sistema. Los estilos oscuros van en
   @media(prefers-color-scheme:dark); aquí se fuerza esa condición según lo elegido. */
(() => {
  const KEY = 'sr-tema', META = { oscuro: '#110f14', claro: '#f4f1ea' };
  const rules = [];
  for (const sheet of document.styleSheets) {
    try { for (const r of sheet.cssRules) if (r.media && /prefers-color-scheme:\s*dark/.test(r.media.mediaText)) rules.push([r, r.media.mediaText]); } catch (e) { /* hoja externa */ }
  }
  let tema = 'oscuro';
  try { tema = localStorage.getItem(KEY) || tema; } catch (e) { /* sin almacenamiento */ }
  function apply() {
    for (const [r, original] of rules) r.media.mediaText = tema === 'oscuro' ? 'all' : tema === 'claro' ? 'not all' : original;
    document.documentElement.style.colorScheme = { oscuro: 'dark', claro: 'light' }[tema] || 'light dark';
    const dark = matchMedia('(prefers-color-scheme:dark)');
    document.querySelectorAll('meta[name=theme-color]').forEach(m => { m.content = META[tema] || (dark.matches ? META.oscuro : META.claro); m.removeAttribute('media'); });
  }
  apply();
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change', apply);
  window.Tema = { get: () => tema, set(v) { tema = v; try { localStorage.setItem(KEY, v); } catch (e) { /* solo esta visita */ } apply(); } };
})();
