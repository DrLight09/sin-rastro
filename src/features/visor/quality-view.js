/* Tabla de medidas, para uno o varios archivos. La usan el visor y el comparador. */
import { h } from '../../shared/dom.js';
import { analyze } from './analysis/quality/analyze.js';
import { winners } from './analysis/quality/wins.js';

const SECTIONS = ['Archivo', 'Video', 'Imagen', 'Audio'];
const HELP = 'La nitidez depende mucho de lo que aparece en la imagen, y el grano también la sube: compárala solo entre versiones de la misma toma. Más tamaño, resolución o frecuencia de muestreo no garantizan más calidad, porque un archivo se puede agrandar sin ganar detalle. La calidad JPEG y la frecuencia máxima del audio son estimaciones. La imagen de un video se mide en 5 cuadros. El volumen está en RMS, no en LUFS.';

/* cada archivo se mide una sola vez mientras la app esté abierta */
export function measure(it, say) {
  it.report ||= analyze(it.file, say).catch(e => { it.report = null; throw e; });
  return it.report;
}

export function qualityTable(reports, names) {
  const keys = [];
  for (const r of reports) for (const x of r.rows) if (!keys.some(k => k.key === x.key)) keys.push(x);
  const many = reports.length > 1;
  const body = SECTIONS.flatMap(sec => {
    const rows = keys.filter(k => k.sec === sec);
    if (!rows.length) return [];
    return [h('tr', { class: 'vq-sec' }, h('th', { colSpan: reports.length + 1, text: sec })), ...rows.map(k => {
      const best = winners(reports, k.key);
      return h('tr', {}, h('th', { scope: 'row', text: k.label }), reports.map((r, i) => h('td', { class: best.has(i) ? 'vq-win' : '' },
        r.rows.find(x => x.key === k.key)?.text ?? '—', best.has(i) ? h('small', { text: ' mejor' }) : null)));
    })];
  });
  return h('div', { class: 'vq' },
    h('div', { class: 'vq-scroll' }, h('table', {}, many ? h('thead', {}, h('tr', {}, h('th', {}), names.map(n => h('th', { scope: 'col', text: n })))) : null, h('tbody', {}, body))),
    reports.flatMap((r, i) => r.notes.map(n => h('p', { class: 'vq-note', text: (many ? names[i] + ': ' : '') + n }))),
    h('details', {}, h('summary', { text: 'Cómo leer estas medidas' }), h('p', { text: HELP })));
}
