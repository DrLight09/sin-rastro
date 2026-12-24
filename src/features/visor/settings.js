/* Opciones del visor: formatos, análisis automático y memoria del dispositivo. */
import { h } from '../../shared/dom.js';
import { prefs, setPref } from '../../shared/format.js';
import { flag, setFlag, savedStats, clearSaved } from './library.js';

export function openSettings(onChange) {
  const V = window.Visor;
  const select = (label, key, options) => {
    const s = h('select', { class: 'vz-field', onchange: () => { setPref(key, s.value); onChange(); } }, options.map(([v, t]) => new Option(t, v)));
    s.value = prefs[key];
    return h('label', { class: 'vz-label' }, h('span', { text: label }), s);
  };
  const check = (text, key, fallback, after) => {
    const box = h('input', { type: 'checkbox', checked: flag(key, fallback), onchange: () => { setFlag(key, box.checked); after?.(box.checked); } });
    return h('label', { class: 'vz-checkline' }, box, h('span', { text }));
  };
  const saved = h('p', { class: 'help' });
  const stats = () => savedStats().then(s => { saved.textContent = s.count ? `${s.count} análisis guardados (unos ${Math.max(1, Math.round(s.bytes / 1024))} KB).` : 'No hay análisis guardados.'; }).catch(() => { saved.textContent = ''; });
  const dialog = h('dialog', { class: 'pwdlg vz-settings', 'aria-label': 'Opciones del visor' },
    h('h2', { text: 'Opciones del visor' }),
    h('div', { class: 'vz-setgrid' },
      select('Duración', 'dur', [['auto', 'Automático (1:05)'], ['text', 'Texto (1 min 5 s)'], ['sec', 'Segundos'], ['min', 'Minutos'], ['hours', 'Horas']]),
      select('Tamaño', 'size', [['auto', 'Automático (KB, MB, GB)'], ['mb', 'Megabytes'], ['gb', 'Gigabytes']]),
      select('Fecha', 'date', [['local', 'Del sistema'], ['iso', 'Año-mes-día']]),
      select('Velocidad de datos', 'rate', [['kbps', 'kbps'], ['mbps', 'Mbps']])),
    check('Buscar duplicados automáticamente al terminar el análisis', 'sr-mm-auto', true, onChange),
    check('Analizar los archivos en cuanto los añades (gasta batería y procesador)', 'sr-mm-bg', false, onChange),
    check('Recordar el análisis en este dispositivo (miniaturas y huellas, no los archivos)', 'sr-mm-keep', false, stats),
    saved,
    h('div', { class: 'btns' },
      h('button', { type: 'button', class: 'btn', text: 'Borrar análisis guardados', onclick: async () => { if (await V.ui.confirm('¿Borrar todos los análisis guardados? Se volverán a calcular cuando hagan falta.')) { await clearSaved().catch(() => {}); stats(); } } }),
      h('button', { type: 'button', class: 'btn primary', text: 'Listo', onclick: () => dialog.close() })));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  stats();
}
