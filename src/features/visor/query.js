/* Filtrar y ordenar la galería (funciones puras). */
import { dataRate } from './analysis/rank.js';

export const emptyFilters = () => ({ type: '', text: '', minDur: '', maxDur: '', minSize: '', minHeight: '' });

export function matches(it, f, { durUnit = 60, sizeUnit = 1048576 } = {}) {
  if (f.type && f.type !== (it.audio ? 'a' : it.video ? 'v' : 'i')) return false;
  if (f.minDur && !(it.duration >= f.minDur * durUnit)) return false;
  if (f.maxDur && !(it.duration <= f.maxDur * durUnit)) return false;
  if (f.minSize && !(it.file.size >= f.minSize * sizeUnit)) return false;
  if (f.minHeight && !(it.h >= +f.minHeight)) return false;
  return (it.file.name + ' ' + it.file.type).toLowerCase().includes(f.text.trim().toLowerCase());
}

export const SORTS = {
  name: ['Nombre', it => it.file.name], size: ['Tamaño', it => it.file.size], duration: ['Duración', it => it.duration],
  res: ['Resolución', it => it.w * it.h], rate: ['Datos por segundo', dataRate], date: ['Fecha', it => it.file.lastModified],
};

export function comparator(sort, desc) {
  const key = (SORTS[sort] || SORTS.name)[1];
  return (a, b) => {
    const x = key(a), y = key(b);
    const c = typeof x === 'string' ? x.localeCompare(y, undefined, { numeric: true }) : x - y;
    return desc ? -c : c;
  };
}
