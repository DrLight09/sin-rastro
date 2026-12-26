/* Formatos comunes a toda la app: un mismo archivo se muestra igual en todas las pantallas. */
const KEY = 'ad-mm-fmt';
export const prefs = { dur: 'auto', size: 'auto', date: 'local', rate: 'kbps' };
try { Object.assign(prefs, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* sin almacenamiento */ }

export function setPref(key, value) {
  prefs[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* sin almacenamiento */ }
}

const num = (n, max) => n.toLocaleString('es-CO', { maximumFractionDigits: max });
const p2 = n => String(n).padStart(2, '0');
export const MB = 1048576, GB = 1073741824;

export function size(bytes, unit = prefs.size) {
  if (unit === 'mb') return num(bytes / MB, 2) + ' MB';
  if (unit === 'gb') return num(bytes / GB, 3) + ' GB';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < MB) return num(bytes / 1024, 0) + ' KB';
  return bytes < GB ? num(bytes / MB, 1) + ' MB' : num(bytes / GB, 2) + ' GB';
}

export function duration(seconds, unit = prefs.dur) {
  if (!Number.isFinite(seconds)) return '—';
  if (unit === 'sec') return num(seconds, 1) + ' s';
  if (unit === 'min') return num(seconds / 60, 2) + ' min';
  if (unit === 'hours') return num(seconds / 3600, 3) + ' h';
  const r = Math.round(seconds), hh = Math.floor(r / 3600), mm = Math.floor(r % 3600 / 60), ss = r % 60;
  if (unit === 'text') return [hh && hh + ' h', (hh || mm) && mm + ' min', ss + ' s'].filter(Boolean).join(' ');
  return hh ? `${hh}:${p2(mm)}:${p2(ss)}` : `${mm}:${p2(ss)}`;
}

export function date(ms) {
  const d = new Date(ms);
  if (prefs.date !== 'iso') return d.toLocaleString('es-CO');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

export const rate = bitsPerSecond => prefs.rate === 'mbps' ? num(bitsPerSecond / 1e6, 2) + ' Mbps' : num(bitsPerSecond / 1e3, 0) + ' kbps';
export const durationUnit = () => prefs.dur === 'sec' ? ['segundos', 1] : prefs.dur === 'hours' ? ['horas', 3600] : ['minutos', 60];
export const sizeUnit = () => prefs.size === 'gb' ? ['GB', GB] : ['MB', MB];

/* Si todo viene de una sola carpeta, su nombre sobra; con varias, ayuda a distinguirlas. */
let root = '';
export function setRoot(files) {
  const roots = new Set(files.map(f => f.webkitRelativePath?.split('/')[0]).filter(Boolean));
  root = roots.size === 1 ? [...roots][0] + '/' : '';
}
export const shortName = file => { const p = file.webkitRelativePath || file.name; return root && p.startsWith(root) ? p.slice(root.length) : p; };
