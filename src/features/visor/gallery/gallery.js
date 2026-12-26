/* Galería: barra superior, cuadrícula (lo único que se desplaza) y barra de selección. */
import { h, mount, icon } from '../../../shared/dom.js';
import * as fmt from '../../../shared/format.js';
import { isMediaFile } from '../analysis/probe.js';
import { flag, setFlag } from '../library.js';
import { createDuplicates } from '../duplicates/view.js';
import { emptyFilters, matches, comparator, SORTS } from '../query.js';
import { state, duplicatesReady, liveGroups, dupView, dupLevel, computeDuplicates, stopWork, removeItems, retry, remember } from '../library.js';

const V = window.Visor;
const resName = it => it.audio ? 'Audio' : !it.w ? 'Sin vista previa' : Math.min(it.w, it.h) >= 2160 ? '4K' : `${Math.min(it.w, it.h)}p`;
const fullName = it => fmt.shortName(it.file);

/* Desplazarse no debe marcar nada: un toque que se movió, o que solo frenaba el desplazamiento, no cuenta */
const finger = { x: 0, y: 0, moved: false, stopping: false, touch: false, scrolled: 0 };
const drop = () => { finger.moved = true; finger.cancel?.(); };
document.addEventListener('scroll', () => { finger.scrolled = performance.now(); if (finger.touch) drop(); }, { capture: true, passive: true });
document.addEventListener('pointerdown', e => Object.assign(finger, { x: e.clientX, y: e.clientY, moved: false, held: false, touch: e.pointerType === 'touch', stopping: performance.now() - finger.scrolled < 200 }), true);
document.addEventListener('pointermove', e => { finger.move?.(e); if (finger.touch && Math.hypot(e.clientX - finger.x, e.clientY - finger.y) > 10) finger.moved = true; }, { capture: true, passive: true });
document.addEventListener('pointercancel', drop, true);
document.addEventListener('click', e => {
  const bad = e.detail && finger.touch && (finger.moved || finger.stopping || finger.held);
  if (bad && e.target.closest?.('.vz-check, .vz-thumb, .vzd-state, .vzd-only')) { e.preventDefault(); e.stopPropagation(); }
}, true);

export function createGallery({ onClose, onOpen, onCompare, onSettings }) {
  const ui = { tab: '', sort: 'name', desc: false, onlyMarked: false, filters: emptyFilters(), note: '' };
  const selected = new Set();
  let shown = [], last = null, live = () => [];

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
  const again = textBtn('Reintentar', retry, 'vz-small');
  const meter = h('progress', { max: 1, 'aria-label': 'Progreso del análisis' });
  const statusBar = h('div', { class: 'vz-status' }, status, stop, again, meter);
  const grid = h('div', { class: 'vz-grid' });
  const body = h('div', { class: 'vz-body' });

  const selText = h('strong');
  const compareBtn = textBtn('Comparar', () => onCompare(state.items.filter(i => selected.has(i.id))), 'primary');
  const removeBtn = textBtn('Quitar', async () => {
    const list = state.items.filter(i => selected.has(i.id));
    if (await removeItems(list, list.length === 1 ? '«' + list[0].file.name + '»' : list.length + ' archivos')) selected.clear();
    render();
  });
  const selBar = h('div', { class: 'vz-selbar' }, selText, compareBtn, removeBtn, textBtn('Cancelar', () => { selected.clear(); render(); }));

  const dups = createDuplicates({ onOpen, onCompare: (list, review) => onCompare(list, { review }), onChange: () => render() });
  /* la carpeta solo se lee: nada se copia ni se guarda */
  const folder = V.folderPicker('Elegir carpeta para analizar', files => {
    const media = files.filter(isMediaFile);
    ui.note = media.length ? '' : 'Esa carpeta no tiene fotos, videos ni audios.';
    V.workspace.add(media, { quiet: true });
    render();
  });
  const openFolder = folder.open;
  const keepBar = h('div', { class: 'vz-status' }, h('span', { text: '¿Recordar el análisis para no repetirlo la próxima vez? Si el teléfono cierra la app, al volver a elegir la carpeta no empieza de cero. Guarda miniaturas, no tus archivos.' }),
    textBtn('Recordar', () => { remember(); render(); }, 'vz-small'));
  const root = h('section', { class: 'vz-gallery' },
    h('header', { class: 'vz-bar' },
      button('btn vz-icon', 'Cerrar el visor', onClose, icon('back')),
      h('div', { class: 'vz-title' }, h('h2', { text: 'Visor' }), count),
      textBtn('Carpeta', openFolder), folder.input),
    h('nav', { class: 'vz-tabs', 'aria-label': 'Qué mostrar' }, tabs, marked),
    statusBar, body, selBar, dups.bar);
  body.append(h('div', { class: 'vz-tools' }, search, sort, dir, filterBtn,
    button('btn vz-icon', 'Opciones', onSettings, icon('more')),
    button('btn vz-icon primary', 'Añadir archivos', () => document.querySelector('#file').click(), icon('plus'))),
    filterPanel, keepBar, grid);

  function toggle(it, range) {
    if (range && last) {
      const a = shown.indexOf(last), b = shown.indexOf(it);
      if (a >= 0 && b >= 0) shown.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => selected.add(x.id));
    } else selected.has(it.id) ? selected.delete(it.id) : selected.add(it.id);
    last = it;
    render();
  }

  function card(it, list) {
    const on = selected.has(it.id);
    let timer, held = false;
    const open = h('button', { type: 'button', class: 'vz-thumb', 'aria-label': 'Abrir ' + it.file.name,
      onclick: e => {
        if (held) { held = false; return; }
        if (selected.size || e.ctrlKey || e.metaKey || e.shiftKey) toggle(it, e.shiftKey); else onOpen(list, list.indexOf(it), { source: () => live() });
      },
      onpointerdown: e => {
        held = false; clearTimeout(timer);
        if (e.pointerType !== 'touch') return;
        const x = e.clientX, y = e.clientY;
        finger.cancel = () => clearTimeout(timer);
        finger.move = m => { if (Math.hypot(m.clientX - x, m.clientY - y) > 8) clearTimeout(timer); };
        timer = setTimeout(() => { if (!finger.moved && !finger.stopping) { held = true; finger.held = true; navigator.vibrate?.(15); toggle(it); } }, 550);
      },
      oncontextmenu: e => e.preventDefault(),
    }, it.thumb ? h('img', { src: it.thumb, alt: '', loading: 'lazy', decoding: 'async' }) : h('span', { class: 'vz-noimg', text: it.audio ? '♪' : (it.file.name.split('.').pop() || '?').toUpperCase() }), it.timed && it.duration ? h('span', { class: 'vz-dur', text: fmt.duration(it.duration) }) : null);
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) open.addEventListener(ev, () => clearTimeout(timer));
    const check = button('vz-check', (on ? 'Quitar de la selección ' : 'Seleccionar ') + it.file.name, e => toggle(it, e.shiftKey), icon('check'));
    check.setAttribute('aria-pressed', String(on));
    return h('article', { class: 'vz-card' + (on ? ' on' : '') }, open, check,
      h('p', { class: 'vz-name', text: fullName(it), title: fullName(it) }),
      h('p', { class: 'vz-meta', text: `${resName(it)}, ${fmt.size(it.file.size)}` }));
  }

  const emptyState = (text, action) => h('div', { class: 'vz-empty' }, h('p', { text }), action);

  let lastKey = null;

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

    const found = dupView(), total = found ? liveGroups().length : null, working = state.busy === 'dups' && !duplicatesReady();
    for (const b of tabs) {
      b.setAttribute('aria-pressed', String(b.dataset.value === ui.tab));
      if (b.dataset.value === 'a') b.hidden = !all.some(i => i.audio);
      if (b.dataset.value === 'dups') { b.textContent = (total == null ? 'Duplicados' : `Duplicados (${total})`) + (working ? '…' : ''); b.disabled = all.length < 2; }
    }
    marked.hidden = !canFilterMarked;
    marked.textContent = `Solo los marcados (${markedCount})`;
    marked.setAttribute('aria-pressed', String(ui.onlyMarked));

    live = () => state.items.filter(pass).sort(order);
    let nodes = [];
    shown = [];
    const key = ui.tab === 'dups' && found && all.length ? dups.key(pass, order) : null, same = key !== null && key === lastKey;
    lastKey = key;
    if (!same) dups.hide();
    if (!all.length) {
      if (!state.busy) nodes = [emptyState('Elige una carpeta para buscar duplicados, o añade archivos sueltos.', h('div', { class: 'vz-actions' }, textBtn('Analizar una carpeta', openFolder, 'primary'), textBtn('Añadir archivos', () => document.querySelector('#file').click())))];
    } else if (ui.tab === 'dups') {
      if (found) {
        if (!same) nodes = dups.render(pass, order);
      } else if (state.busy) {
        nodes = [emptyState(state.busy === 'dups' ? 'Buscando duplicados… Aparecerán aquí al terminar.' : 'Primero termino de analizar los archivos; después busco los duplicados.')];
      } else nodes = [emptyState('La búsqueda no ha terminado.', textBtn('Buscar duplicados', computeDuplicates, 'primary'))];
    } else {
      shown = all.filter(pass).sort(order);
      nodes = shown.length ? [h('div', { class: 'vz-cards' }, shown.map(i => card(i, shown)))] : [emptyState('Ningún archivo coincide.', textBtn('Limpiar filtros', () => { search.value = ''; ui.filters.text = ''; clearFilters(); }))];
    }
    if (!same) {
      const scroll = body.scrollTop;
      mount(grid, nodes);
      body.scrollTop = scroll;
    }

    const unread = all.filter(i => i.unreadable).length;
    const stale = !!found && !found.fresh;
    const names = { strict: 'Estricto', normal: 'Normal', loose: 'Flexible' };
    const meanwhile = ui.tab === 'dups' && stale && found.from !== dupLevel() ? `Mientras tanto ves los resultados de ${names[found.from]}.` : '';
    const busy = !!state.busy && !(state.busy === 'dups' && duplicatesReady());
    const problems = busy ? '' : [
      state.error,
      state.missing && `Faltan ${state.missing} por analizar: los duplicados están incompletos.`,
      unread && `${unread} no se pudieron leer.`,
      found?.failed && `${found.failed} comparaciones fallaron.`,
      stale && !working && 'La lista no incluye los últimos cambios.',
    ].filter(Boolean).join(' ');
    status.textContent = [state.progress || (working ? `Buscando duplicados (${names[dupLevel()]})…` : problems || ui.note), meanwhile].filter(Boolean).join(' ');
    statusBar.hidden = !status.textContent;
    stop.hidden = meter.hidden = !busy;
    again.hidden = !problems || busy;
    meter.value = state.ratio;
    keepBar.hidden = flag('ad-mm-keep') || all.length < 8;
    selBar.hidden = !selected.size;
    selText.textContent = selected.size === 1 ? '1 elegido' : selected.size + ' elegidos';
    compareBtn.disabled = selected.size < 2 || selected.size > 4;
    compareBtn.title = compareBtn.disabled ? 'Elige entre 2 y 4 archivos' : '';
    root.classList.toggle('selecting', selected.size > 0);
  }

  return {
    root, render, openFolder,
    choose(list) { selected.clear(); list.slice(0, 4).forEach(i => selected.add(i.id)); ui.note = 'Se comparan hasta cuatro a la vez: ajusta la selección.'; render(); },
    reset() { selected.clear(); ui.note = ''; ui.tab = ''; dups.reset(); },
    select(it) { selected.clear(); selected.add(it.id); ui.tab = ''; ui.note = 'Elige con qué otro archivo comparar.'; render(); },
    clearSelection() { if (!selected.size) return false; selected.clear(); render(); return true; },
  };
}
