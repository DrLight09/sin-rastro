/* Buscar nodos por número, tipo de tramo o cercanía a un punto */
(function () {
'use strict';
function find(segs, query) {
  const nodes = window.__svgGeo.nodesOf(segs).map((n, i) => ({ ...n, num: i + 1, type: segs[n.seg].c }));
  const q = query.trim().toUpperCase();
  if (/^\d+$/.test(q)) return nodes.filter(n => n.num === +q);
  if (/^[MLCQA]$/.test(q)) return nodes.filter(n => n.type === q);
  const m = q.match(/^(-?\d*\.?\d+)\s*[,; ]\s*(-?\d*\.?\d+)$/);
  if (!m) return null;
  return nodes.map(n => ({ ...n, d: Math.hypot(n.x - +m[1], n.y - +m[2]) })).sort((a, b) => a.d - b.d).slice(0, 10);
}
function panel({ t, shapes, selected, read, go }) {
  const scope = t('select', { 'aria-label': 'Dónde buscar' });
  const fill = () => { const v = scope.value || 'sel'; scope.replaceChildren(new Option('Trazado elegido', 'sel'), new Option('Todos los trazados', 'all'), ...shapes().map((e, i) => new Option(e.localName + ' ' + (i + 1) + (e.id ? ' #' + e.id : ''), i))); scope.value = v; if (!scope.value) scope.value = 'sel'; };
  const input = t('input', { type: 'search', placeholder: 'Nº, x,y o C / L / Q / A', 'aria-label': 'Número de nodo, coordenadas o tipo de tramo' });
  const out = t('div', { 'aria-live': 'polite', style: 'max-height:14em;overflow:auto' });
  const run = () => {
    fill();
    const all = shapes(), list = scope.value === 'sel' ? [selected()] : scope.value === 'all' ? all : [all[+scope.value]];
    let hits = [], bad = 0, invalid = false;
    for (const el of list.filter(Boolean)) {
      try { const r = find(read(el), input.value); if (!r) invalid = true; else hits.push(...r.map(n => ({ ...n, el, path: all.indexOf(el) + 1 }))); } catch (_) { bad++; }
    }
    if (hits.length && hits[0].d != null) hits.sort((a, b) => a.d - b.d);
    const note = invalid ? 'Escribe un número, unas coordenadas como 12.5, 40 o una letra: M, L, C, Q, A.' : (hits.length ? hits.length + (hits.length === 1 ? ' nodo' : ' nodos') + (hits.length > 50 ? ', muestro 50' : '') : 'No hay nodos que coincidan') + (bad ? ' · ' + bad + ' trazados ilegibles' : '');
    out.replaceChildren(t('p', { class: 'help', text: note }), ...hits.slice(0, 50).map(n => t('button', { type: 'button', class: 'btn', text: 'Trazado ' + n.path + ', nodo ' + n.num + ' (' + n.type + ') ' + +n.x.toFixed(2) + ', ' + +n.y.toFixed(2), onclick: () => go(n) })));
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); run(); } e.stopPropagation(); });
  fill();
  const el = t('details', { class: 'more-info' }, t('summary', { text: 'Buscar nodos' }), scope, input, t('button', { type: 'button', class: 'btn', text: 'Buscar', onclick: run }), out);
  el.addEventListener('toggle', fill);
  return el;
}
window.__svgFind = { find, panel };
})();
