/* Panel de datos: diferencias en frases, tabla y qué hacer con cada archivo. */
import { shortName } from '../../../shared/format.js';
import { h } from '../../../shared/dom.js';
import * as fmt from '../../../shared/format.js';
import { align } from '../analysis/match.js';
import { ncc } from '../analysis/signature.js';
import { differences } from './summary.js';
import { letter } from './stage.js';

function likeness(a, b) {
  let top = null;
  for (const c of align(a, b)) {
    const n = c.pairs.length;
    if (n < (a.video ? 2 : 1)) continue;
    const sim = c.pairs.reduce((t, [x, y]) => t + ncc(x, y), 0) / n, score = sim * Math.min(1, n / 4);
    if (!top || score > top.score) top = { score, sim };
  }
  return top ? Math.round(Math.max(0, top.sim) * 100) + ' %' : 'No comparable';
}

const fps = it => !it.video ? '—' : it.fps == null ? 'Calculando…' : it.fps ? it.fps.toLocaleString('es-CO') : 'No disponible';
const ROWS = [
  ['Resolución', it => it.w ? `${it.w} × ${it.h}` : '—'], ['Tamaño', it => fmt.size(it.file.size)],
  ['Duración', it => it.timed ? fmt.duration(it.duration) : '—'],
  ['Datos por segundo', it => it.video && it.duration ? fmt.rate(it.file.size * 8 / it.duration) : '—'],
  ['Cuadros por segundo', fps], ['Formato', it => (it.file.name.split('.').pop() || '?').toUpperCase()],
  ['Modificado', it => fmt.date(it.file.lastModified)],
];

export function fillPanel(panel, items, { a, b }, { extra = [], actions = true, keep, remove }) {
  const values = ROWS.map(([, fn]) => items.map(fn));
  panel.replaceChildren(
    h('h3', { text: `Diferencias entre ${letter(a)} y ${letter(b)}` }),
    h('ul', { class: 'cmpv-diffs' }, differences(items[a], items[b], letter(a), letter(b)).map(text => h('li', { text }))),
    h('p', { class: 'cmpv-like', text: `Coincidencia de contenido: ${likeness(items[a], items[b])}` }),
    h('div', { class: 'cmpv-tablewrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}), items.map((_, k) => h('th', { scope: 'col', text: letter(k) })))),
      h('tbody', {}, ROWS.map(([label], r) => h('tr', { class: new Set(values[r]).size > 1 && r < ROWS.length - 1 ? 'differs' : '' },
        h('th', { scope: 'row', text: label }), values[r].map(v => h('td', { text: v }))))))),
    ...extra,
    ...(actions ? items : []).map((it, k) => h('div', { class: 'cmpv-file' },
      h('p', { text: `${letter(k)} · ${shortName(it.file)}` }),
      h('button', { type: 'button', class: 'btn primary', text: `Conservar ${letter(k)}`, onclick: () => keep(it) }),
      h('button', { type: 'button', class: 'btn', text: `Quitar ${letter(k)}`, onclick: () => remove(it) }))));
}
