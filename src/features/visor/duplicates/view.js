/* Revisión de duplicados: en cada grupo se ve qué se queda y qué se quita, y se quita todo de una vez.
   Nunca deja un grupo sin ninguna copia. */
import { h } from '../../../shared/dom.js';
import * as fmt from '../../../shared/format.js';
import { best, why } from '../analysis/rank.js';
import { liveGroups, dupView, groupCount, removeItems, dupLevel, setDupLevel, dismissGroup, dismissedCount, restoreDismissed, computeDuplicates, ORDER } from '../library.js';

import { deletable } from './phone.js';

const LEVEL_NAMES = [['strict', 'Estricto'], ['normal', 'Normal'], ['loose', 'Flexible']];
const pathOf = it => it.file.webkitRelativePath || it.file.name;

export function createDuplicates({ onOpen, onCompare, onChange }) {
  /* lo marcado se guarda por exigencia: los grupos de una no son los de otra */
  const byLevel = new Map();
  let marks = new Map(), edits = 0;   // item -> ¿quitar?
  const use = from => { marks = byLevel.get(from) || byLevel.set(from, new Map()).get(from); };
  const changed = () => { edits++; onChange(); };
  const btn = (text, onclick, cls = '') => h('button', { type: 'button', class: 'btn ' + cls, text, onclick });
  const bar = h('div', { class: 'vz-selbar', hidden: true });

  /* nada sale marcado: quitar es siempre una decisión de la persona */
  function prepare({ g }) {
    for (const it of g) if (!marks.has(it)) marks.set(it, false);
    if (g.every(i => marks.get(i))) marks.set(best(g), false);   // si los grupos cambiaron, nunca quedan todos marcados
  }
  /* las copias idénticas byte por byte, dejando la mejor de cada familia */
  const copies = ({ g, twins }) => g.filter(it => {
    const twin = twins.get(it), family = g.filter(x => twin >= 0 && twins.get(x) === twin);
    return family.length > 1 && it !== best(family);
  });
  function markCopies(groups) {
    for (const x of groups) { copies(x).forEach(i => marks.set(i, true)); if (x.g.every(i => marks.get(i))) marks.set(best(x.g), false); }
    changed();
  }
  function toggle(group, it) {
    if (!marks.get(it) && group.g.filter(i => !marks.get(i)).length === 1) return;
    marks.set(it, !marks.get(it));
    changed();
  }
  function keepOnly(group, keep) { group.g.forEach(i => marks.set(i, i !== keep)); changed(); }

  async function copy(list) {
    const text = list.map(pathOf).join('\n');
    try { await navigator.clipboard.writeText(text); bar.firstChild.textContent = 'Lista copiada'; }
    catch { await window.Visor.ui.prompt('Copia esta lista:', { value: text, ok: 'Cerrar' }); }
  }

  let erasing = false;
  async function erase(groups, total) {
    const V = window.Visor;
    const list = deletable(groups, i => marks.get(i), V.phone.ref).slice(0, 20);   // tandas que se puedan leer antes de confirmar
    if (!list.length) return V.ui.alert('No puedo borrar estos archivos con seguridad. Vuelve a elegir su carpeta con «Subir carpeta», cárgala solo en «Mis archivos» y deja sin marcar una copia de esa carpeta en cada grupo.');
    const names = list.map(x => `• ${pathOf(x.item)} (${fmt.size(x.item.file.size)})`).join('\n');
    const rest = total > list.length ? `\n\nQuedan ${total - list.length} marcados que no entran en esta tanda.` : '';
    if (!await V.ui.confirm(`¿Borrar para siempre del teléfono? No se puede deshacer.\n\n${names}${rest}`, { ok: `Borrar ${list.length}`, danger: true })) return;
    erasing = true;
    const failed = [];
    for (const { item, ref, keep } of list) {
      try {
        await V.phone.remove({ uri: ref.uri, name: item.file.name, size: item.file.size, keepUri: keep.ref.uri, keepName: keep.item.file.name, keepSize: keep.item.file.size });
        marks.delete(item);
        V.workspace.remove(item.id);
      } catch (e) { failed.push(`• ${pathOf(item)}: ${e.message || e}`); }
    }
    erasing = false;
    changed();
    await V.ui.alert(`Borrados: ${list.length - failed.length}.` + (failed.length ? `\n\nSin borrar:\n${failed.join('\n')}` : ''));
  }

  const ordered = group => { const pick = best(group.g); return [pick, ...group.g.filter(i => i !== pick)]; };
  /* comparar grupo tras grupo: se decide en el comparador y al final se quita todo junto */
  function review(groups, at) {
    const group = groups[at];
    /* devuelve false si no quedan grupos, para que el comparador se cierre */
    const go = i => { if (i >= groups.length) return false; onCompare(ordered(groups[i]).slice(0, 4), review(groups, i)); return true; };
    return {
      title: `Grupo ${at + 1} de ${groups.length}`, total: group.g.length, hasPrev: at > 0, hasNext: at < groups.length - 1,
      removed: it => !!marks.get(it),
      keep: it => { keepOnly(group, it); return go(at + 1); },
      keepAll: () => { group.g.forEach(i => marks.set(i, false)); changed(); return go(at + 1); },
      prev: () => go(at - 1), next: () => go(at + 1),
    };
  }

  function card(group, it, pick) {
    const out = marks.get(it);
    return h('article', { class: 'vzd-card' + (out ? ' out' : '') },
      h('button', { type: 'button', class: 'vz-thumb', 'aria-label': 'Abrir ' + it.file.name, onclick: () => onOpen(group.g, group.g.indexOf(it)) },
        it.thumb ? h('img', { src: it.thumb, alt: '' }) : h('span', { class: 'vz-noimg', text: it.audio ? '♪' : '?' }),
        it.timed && it.duration ? h('span', { class: 'vz-dur', text: fmt.duration(it.duration) }) : null),
      h('p', { class: 'vz-name', text: fmt.shortName(it.file), title: pathOf(it) }),
      h('p', { class: 'vz-meta', text: [it.w ? `${it.w}×${it.h}` : null, fmt.size(it.file.size), new Date(it.file.lastModified).toLocaleDateString('es-CO')].filter(Boolean).join(', ') }),
      group.twins.get(it) >= 0 && !group.exact ? h('p', { class: 'vz-meta', text: `Copia idéntica ${group.twins.get(it) + 1}` }) : null,
      it === pick ? h('p', { class: 'vz-suggest', text: 'Sugerido: ' + why(group.g, pick) }) : null,
      h('button', { type: 'button', class: 'vzd-state', 'aria-pressed': String(!out), text: out ? 'Se quitará' : 'Se conserva', onclick: () => toggle(group, it) }),
      h('button', { type: 'button', class: 'vzd-only', text: 'Dejar solo este', onclick: () => keepOnly(group, it) }));
  }

  function controls() {
    return h('div', { class: 'vzd-controls' },
      h('div', { class: 'vzd-seg', role: 'group', 'aria-label': 'Exigencia' }, LEVEL_NAMES.map(([v, text]) =>
        h('button', { type: 'button', 'aria-pressed': String(dupLevel() === v), text: groupCount(v) == null ? text : `${text} (${groupCount(v)})`, onclick: async () => { if (dupLevel() === v) return; setDupLevel(v); await computeDuplicates(); } }))),
      h('p', { class: 'vzd-help', text: { strict: 'Solo casi idénticos.', normal: 'Copias y versiones recomprimidas.', loose: 'Más resultados; revisa antes de quitar.' }[dupLevel()] + ' Las copias idénticas salen siempre.' }),
      dismissedCount() ? btn('Recuperar descartados', async () => { restoreDismissed(); await computeDuplicates(); }) : null);
  }

  return {
    bar, controls,
    hide() { bar.hidden = true; },
    reset() { byLevel.clear(); edits++; },
    /* cambia solo si cambia lo que se ve: así la lista no se reconstruye con cada avance del análisis */
    key(pass, order) {
      const view = dupView();
      return [view.from, view.serial, dupLevel(), ORDER.map(groupCount), dismissedCount(), edits,
        liveGroups().flatMap(x => x.g.filter(pass).sort(order).map(i => i.id + ':' + i.thumb?.length))].join('|');
    },
    render(pass, order) {
      use(dupView().from);
      const groups = liveGroups().map(x => ({ ...x, g: x.g.filter(pass) })).filter(x => x.g.length > 1);
      groups.forEach(prepare);
      const waste = ({ g }) => g.reduce((t, i) => t + i.file.size, 0) - best(g).file.size;
      groups.sort((a, b) => waste(b) - waste(a));   // primero donde más espacio se gana
      const out = groups.flatMap(x => x.g.filter(i => marks.get(i)));
      const size = out.reduce((t, i) => t + i.file.size, 0);
      bar.hidden = !out.length;
      bar.replaceChildren(
        h('strong', { text: `${out.length} para quitar, ${fmt.size(size)}` }),
        btn(`Quitar ${out.length}`, async () => { if (await removeItems(out, out.length + ' duplicados marcados')) marks.clear(); changed(); }, 'primary'),
        ...(window.Visor.phone ? [btn('Borrar del teléfono', () => { if (!erasing) erase(groups, out.length); }, 'danger')] : []),
        btn('Copiar lista', () => copy(out)));
      if (!groups.length) return [controls(), h('div', { class: 'vz-empty' }, h('p', { text: 'No encontré duplicados con esta exigencia y estos filtros.' }))];
      return [controls(),
        h('p', { class: 'vzd-summary', text: `${groups.length === 1 ? '1 grupo' : groups.length + ' grupos'}. Quedándote con uno de cada uno liberas hasta ${fmt.size(groups.reduce((t, x) => t + waste(x), 0))}.` }),
        groups.some(x => copies(x).some(i => !marks.get(i))) ? btn(`Marcar copias idénticas (${groups.flatMap(copies).length})`, () => markCopies(groups), 'vzd-start') : null,
        btn('Revisar uno por uno', () => onCompare(ordered(groups[0]).slice(0, 4), review(groups, 0)), 'primary vzd-start'),
        ...groups.map((group, at) => {
          const pick = best(group.g);
          return h('section', { class: 'vz-group' },
            h('div', { class: 'vz-grouphead' },
              h('h3', { text: group.exact ? 'Idénticos (mismo archivo)' : group.trimmed ? 'Parecidos, distinta duración: revísalos' : `Parecidos ${Math.floor(group.sim * 100)} %: revísalos` }),
              btn('Comparar', () => onCompare(ordered(group).slice(0, 4), review(groups, at)), 'primary'),
              group.exact ? null : btn('No son duplicados', () => dismissGroup(group.g))),
            h('div', { class: 'vz-cards' }, [...group.g].sort((a, b) => (b === pick) - (a === pick) || order(a, b)).map(i => card(group, i, pick))));
        })];
    },
  };
}
