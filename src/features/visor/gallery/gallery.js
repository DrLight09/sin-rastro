/* Galería: barra superior, cuadrícula (lo único que se desplaza) y barra de selección. */
import { h, icon } from '../../../shared/dom.js';
import * as fmt from '../../../shared/format.js';
import { best, why } from '../analysis/rank.js';
import { emptyFilters, matches, comparator, SORTS } from '../query.js';
import { state, duplicatesReady, liveGroups, computeDuplicates, stopWork, removeItems } from '../library.js';

const V = window.Visor;
const resName = it => it.audio ? 'Audio' : !it.w ? 'Sin vista previa' : Math.min(it.w, it.h) >= 2160 ? '4K' : `${Math.min(it.w, it.h)}p`;
const fullName = it => it.file.webkitRelativePath || it.file.name;

export function createGallery({ onClose, onOpen, onCompare, onSettings }) {
  const ui = { tab: '', sort: 'name', desc: false, onlyMarked: false, filters: emptyFilters(), note: '' };
  const selected = new Set();
  let shown = [], last = null;

  const button = (cls, label, onclick, ...kids) => h('button', { type: 'button', class: cls, 'aria-label': label, title: label, onclick }, ...kids);
  const textBtn = (text, onclick, cls = '') => h('button', { type: 'button', class: 'btn ' + cls, text, onclick });

  const count = h('span', { class: 'vz-count' });
  const search = h('input', { type: 'search', class: 'vz-field vz-search', placeholder: 'Buscar por nombre', 'aria-label': 'Buscar por nombre o formato', oninput: () => { ui.filters.text = search.value; render(); } });
  const sort = h('select', { class: 'vz-field', 'aria-label': 'Ordenar por', onchange: () => { ui.sort = sort.value; ui.desc = sort.value !== 'name'; render(); } },
    Object.entries(SORTS).map(([v, [t]]) => new Option(t, v)));
  const dir = textBtn('', () => { ui.desc = !ui.desc; render(); });
  const filterCount = h('span', { class: 'vz-badge' });
  const filterBtn = button('btn vz-icon', 'Filtros', () => { filterPanel.hidden = !filterPanel.hidden; filterBtn.setAttribute('aria-expanded', String(!filterPanel.hidden)); }, icon('filter'), filterCount);
  filterBtn.setAttribute('aria-expanded', 'false');

  const tabs = [['', 'Todo'], ['v', 'Videos'], ['i', 'Fotos'], ['a', 'Audios'], ['dups', 'Duplicados']].map(([value, text]) => {
    const b = h('button', { type: 'button', class: 'vz-tab', text, onclick: async () => {
      ui.tab = value; render();
      if (value === 'dups' && !duplicatesReady()) await computeDuplicates();
    } });
    b.dataset.value = value;
    return b;
  });
  const marked = h('button', { type: 'button', class: 'vz-chip', onclick: () => { ui.onlyMarked = !ui.onlyMarked; render(); } });

  const field = (label, key, attrs) => {
    const input = h(attrs.options ? 'select' : 'input', { class: 'vz-field', ...(attrs.options ? {} : { type: 'number', min: '0', step: 'any', inputMode: 'decimal', placeholder: attrs.placeholder }) });
    if (attrs.options) input.append(...attrs.options.map(([v, t]) => new Option(t, v)));
    input.addEventListener('input', () => { ui.filters[key] = input.value; render(); });
    const caption = h('span', { text: label });
    return { input, caption, node: h('label', { class: 'vz-label' }, caption, input) };
  };
  const fields = {
    minDur: field('', 'minDur', { placeholder: 'mín.' }), maxDur: field('', 'maxDur', { placeholder: 'máx.' }),
    minSize: field('', 'minSize', { placeholder: 'Sin límite' }), minHeight: field('Alto mínimo (px)', 'minHeight', { placeholder: 'Sin límite' }),
  };
  const clearFilters = () => { const text = ui.filters.text; ui.filters = { ...emptyFilters(), text }; Object.values(fields).forEach(f => { f.input.value = ''; }); render(); };
  const filterPanel = h('div', { class: 'vz-filters', hidden: true }, Object.values(fields).map(f => f.node), textBtn('Limpiar filtros', clearFilters));

  const status = h('span', { role: 'status' });
  const stop = textBtn('Detener', stopWork, 'vz-small');
  const statusBar = h('div', { class: 'vz-status' }, status, stop);
  const grid = h('div', { class: 'vz-grid' });
  const body = h('div', { class: 'vz-body' }, grid);

  const selText = h('strong');
  const compareBtn = textBtn('Comparar', () => onCompare(state.items.filter(i => selected.has(i.id))), 'primary');
  const removeBtn = textBtn('Quitar', async () => {
    const list = state.items.filter(i => selected.has(i.id));
    if (await removeItems(list, list.length === 1 ? '«' + list[0].file.name + '»' : list.length + ' archivos')) selected.clear();
    render();
  });
  const selBar = h('div', { class: 'vz-selbar' }, selText, compareBtn, removeBtn, textBtn('Cancelar', () => { selected.clear(); render(); }));

  const root = h('section', { class: 'vz-gallery' },
    h('header', { class: 'vz-bar' },
      button('btn vz-icon', 'Cerrar el visor', onClose, icon('back')),
      h('div', { class: 'vz-title' }, h('h2', { text: 'Visor' }), count),
      h('div', { class: 'vz-tools' }, search, sort, dir, filterBtn,
        button('btn vz-icon', 'Opciones', onSettings, icon('more')),
        button('btn vz-icon primary', 'Añadir archivos', () => document.querySelector('#file').click(), icon('plus')))),
    h('nav', { class: 'vz-tabs', 'aria-label': 'Qué mostrar' }, tabs, marked),
    filterPanel, statusBar, body, selBar);

  function toggle(it, range) {
    if (range && last) {
      const a = shown.indexOf(last), b = shown.indexOf(it);
      if (a >= 0 && b >= 0) shown.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => selected.add(x.id));
    } else selected.has(it.id) ? selected.delete(it.id) : selected.add(it.id);
    last = it;
    render();
  }

  function card(it, list, tag) {
    const on = selected.has(it.id);
    let timer, held = false;
    const open = h('button', { type: 'button', class: 'vz-thumb', 'aria-label': 'Abrir ' + it.file.name,
      onclick: e => {
        if (held) { held = false; return; }
        if (selected.size || e.ctrlKey || e.metaKey || e.shiftKey) toggle(it, e.shiftKey); else onOpen(list, list.indexOf(it));
      },
      onpointerdown: e => { held = false; if (e.pointerType === 'touch') timer = setTimeout(() => { held = true; toggle(it); }, 450); },
      oncontextmenu: e => e.preventDefault(),
    }, it.thumb ? h('img', { src: it.thumb, alt: '', loading: 'lazy' }) : h('span', { class: 'vz-noimg', text: it.audio ? '♪' : (it.file.name.split('.').pop() || '?').toUpperCase() }), it.timed && it.duration ? h('span', { class: 'vz-dur', text: fmt.duration(it.duration) }) : null);
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) open.addEventListener(ev, () => clearTimeout(timer));
    const check = button('vz-check', (on ? 'Quitar de la selección ' : 'Seleccionar ') + it.file.name, e => toggle(it, e.shiftKey), icon('check'));
    check.setAttribute('aria-pressed', String(on));
    return h('article', { class: 'vz-card' + (on ? ' on' : '') }, open, check,
      h('p', { class: 'vz-name', text: fullName(it), title: fullName(it) }),
      h('p', { class: 'vz-meta', text: `${resName(it)}, ${fmt.size(it.file.size)}` }),
      tag ? h('p', { class: 'vz-suggest', text: 'Sugerido para conservar: ' + tag }) : null);
  }

  const emptyState = (text, action) => h('div', { class: 'vz-empty' }, h('p', { text }), action);

  async function copySurplus(groups) {
    const list = groups.flatMap(({ g }) => { const b = best(g); return g.filter(i => i !== b); }).map(fullName).join('\n');
    try { await navigator.clipboard.writeText(list); ui.note = 'Lista copiada: son los archivos que sobran. Bórralos desde tu gestor de archivos.'; render(); }
    catch { await V.ui.prompt('Copia esta lista de archivos sobrantes:', { value: list, ok: 'Cerrar' }); }
  }

  function duplicateNodes(pass, order) {
    const groups = liveGroups().map(({ exact, g }) => ({ exact, g: g.filter(pass).sort(order) })).filter(x => x.g.length > 1)
      .sort((a, b) => order(a.g[0], b.g[0]) || b.exact - a.exact);
    if (!groups.length) return { nodes: [], list: [] };
    const surplus = groups.filter(x => x.exact).flatMap(({ g }) => { const b = best(g); return g.filter(i => i !== b); });
    const head = h('div', { class: 'vz-actions' },
      surplus.length ? textBtn(`Quitar sobrantes exactos (${surplus.length})`, () => removeItems(surplus, surplus.length + ' duplicados exactos (se conserva el mejor de cada grupo)')) : null,
      textBtn('Copiar lista de sobrantes', () => copySurplus(groups)));
    const sections = groups.map(({ exact, g }) => {
      const pick = best(g);
      return h('section', { class: 'vz-group' },
        h('div', { class: 'vz-grouphead' },
          h('h3', { text: exact ? 'Idénticos, byte a byte' : 'Se ven iguales, revísalos' }),
          g.length <= 4 ? textBtn('Comparar', () => onCompare(g), 'primary') : textBtn('Comparar los 4 primeros', () => onCompare(g.slice(0, 4)), 'primary'),
          textBtn('Conservar el sugerido', () => removeItems(g.filter(i => i !== pick), (g.length - 1) + ' archivos de este grupo'))),
        h('div', { class: 'vz-cards' }, g.map(i => card(i, g, i === pick ? why(g, pick) : ''))));
    });
    return { nodes: [head, ...sections], list: groups.flatMap(x => x.g) };
  }

  function render() {
    const all = state.items, ids = new Set(all.map(i => i.id));
    for (const id of [...selected]) if (!ids.has(id)) selected.delete(id);
    const markedCount = all.filter(i => V.workspace.isSelected(i.id)).length;
    const canFilterMarked = markedCount > 0 && markedCount < all.length;
    if (!canFilterMarked) ui.onlyMarked = false;

    const units = { durUnit: fmt.durationUnit()[1], sizeUnit: fmt.sizeUnit()[1] };
    const type = ui.tab === 'dups' ? '' : ui.tab;
    const pass = i => (!ui.onlyMarked || V.workspace.isSelected(i.id)) && matches(i, { ...ui.filters, type }, units);
    const order = comparator(ui.sort, ui.desc);

    fields.minDur.caption.textContent = `Duración mínima (${fmt.durationUnit()[0]})`;
    fields.maxDur.caption.textContent = `Duración máxima (${fmt.durationUnit()[0]})`;
    fields.minSize.caption.textContent = `Tamaño mínimo (${fmt.sizeUnit()[0]})`;
    const active = Object.keys(fields).filter(k => ui.filters[k]).length;
    filterCount.textContent = active || ''; filterCount.hidden = !active;
    sort.value = ui.sort;
    dir.textContent = ui.sort === 'name' ? (ui.desc ? 'Z a A' : 'A a Z') : ui.desc ? 'Mayor primero' : 'Menor primero';
    count.textContent = all.length === 1 ? '1 archivo' : all.length + ' archivos';

    const groupCount = duplicatesReady() ? liveGroups().length : null;
    for (const b of tabs) {
      b.setAttribute('aria-pressed', String(b.dataset.value === ui.tab));
      if (b.dataset.value === 'a') b.hidden = !all.some(i => i.audio);
      if (b.dataset.value === 'dups') { b.textContent = groupCount == null ? 'Duplicados' : `Duplicados (${groupCount})`; b.disabled = all.length < 2; }
    }
    marked.hidden = !canFilterMarked;
    marked.textContent = `Solo los marcados (${markedCount})`;
    marked.setAttribute('aria-pressed', String(ui.onlyMarked));

    let nodes = [];
    shown = [];
    if (!all.length) {
      if (!state.busy) nodes = [emptyState('Añade fotos o videos para verlos aquí.', textBtn('Añadir archivos', () => document.querySelector('#file').click(), 'primary'))];
    } else if (ui.tab === 'dups') {
      if (duplicatesReady()) {
        ({ nodes, list: shown } = duplicateNodes(pass, order));
        if (!nodes.length) nodes = [emptyState(liveGroups().length ? 'Ningún grupo coincide con los filtros.' : 'No hay duplicados.')];
      } else if (!state.busy) nodes = [emptyState('La búsqueda no ha terminado.', textBtn('Buscar duplicados', computeDuplicates, 'primary'))];
    } else {
      shown = all.filter(pass).sort(order);
      nodes = shown.length ? [h('div', { class: 'vz-cards' }, shown.map(i => card(i, shown)))] : [emptyState('Ningún archivo coincide.', textBtn('Limpiar filtros', () => { search.value = ''; ui.filters.text = ''; clearFilters(); }))];
    }
    const scroll = body.scrollTop;
    grid.replaceChildren(...nodes);
    body.scrollTop = scroll;

    const bad = state.unreadable ? `${state.unreadable} no se pueden leer en este navegador.` : '';
    status.textContent = state.progress || ui.note || bad;
    statusBar.hidden = !status.textContent;
    stop.hidden = !state.busy;
    selBar.hidden = !selected.size;
    selText.textContent = selected.size === 1 ? '1 elegido' : selected.size + ' elegidos';
    compareBtn.disabled = selected.size < 2 || selected.size > 4;
    compareBtn.title = compareBtn.disabled ? 'Elige entre 2 y 4 archivos' : '';
    root.classList.toggle('selecting', selected.size > 0);
  }

  return {
    root, render,
    choose(list) { selected.clear(); list.slice(0, 4).forEach(i => selected.add(i.id)); ui.note = 'Se comparan hasta cuatro a la vez: ajusta la selección.'; render(); },
    reset() { selected.clear(); ui.note = ''; ui.tab = ''; },
    select(it) { selected.clear(); selected.add(it.id); ui.tab = ''; ui.note = 'Elige con qué otro archivo comparar.'; render(); },
    clearSelection() { if (!selected.size) return false; selected.clear(); render(); return true; },
  };
}
