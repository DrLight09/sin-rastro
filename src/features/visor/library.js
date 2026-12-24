/* Biblioteca del visor: analiza las imágenes y videos de «Mis archivos» y recuerda el resultado. */
import { probe, blank, isMediaFile } from './analysis/probe.js';
import { findDuplicates, pairKey } from './analysis/duplicates.js';
import { LEVELS } from './analysis/match.js';

const V = window.Visor;
const KEEP = 'sr-mm-keep';
const read = k => { try { return localStorage.getItem(k); } catch { return null; } };
export const flag = (key, fallback = false) => { const v = read(key); return v == null ? fallback : v === '1'; };
export const setFlag = (key, on) => { try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* sin almacenamiento */ } };

async function idb(mode, fn) {
  const db = await new Promise((ok, no) => {
    const r = indexedDB.open('sr-mm', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('a');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  return new Promise((ok, no) => {
    const tx = db.transaction('a', mode), rq = fn(tx.objectStore('a'));
    tx.oncomplete = () => { db.close(); ok(rq?.result); };
    tx.onerror = () => no(tx.error);
  });
}
export const savedStats = async () => {
  const all = await idb('readonly', s => s.getAll());
  return { count: all.length, bytes: all.reduce((t, r) => t + (r.thumb?.length || 0) + 200, 0) };
};
export const clearSaved = () => idb('readwrite', s => s.clear());

const cache = new Map();
export const state = { items: [], busy: '', progress: '', unreadable: 0, groups: null, checked: new Set() };
const listeners = new Set();
export const subscribe = fn => listeners.add(fn);
const emit = () => listeners.forEach(fn => fn());

let stop = false, syncing = false, again = false;
let lock = null;
/* con la pantalla apagada el navegador frena o detiene el análisis */
async function keepAwake(on) {
  if (on) lock ||= await navigator.wakeLock?.request('screen').catch(() => null);
  else { await lock?.release().catch(() => {}); lock = null; }
}
const remaining = (since, done, total) => {
  if (done < 3) return '';
  const s = (Date.now() - since) / done * (total - done);
  return s < 60 ? ', queda menos de 1 min' : `, quedan unos ${Math.round(s / 60)} min`;
};
export const stopWork = () => { stop = true; };
const stopped = () => stop;
const mediaEntries = () => V.workspace.entries.filter(e => isMediaFile(e.file));
const keyOf = e => e.key || `${e.name}|${e.file.size}|${e.file.lastModified}`;
const rebuild = () => { state.items = mediaEntries().map(e => cache.get(e.id)).filter(Boolean); };

const stored = (k, fallback) => { try { return JSON.parse(read(k)) ?? fallback; } catch { return fallback; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };
let level = stored('sr-dup-level', 'normal');
const dismissed = new Set(stored('sr-dup-no', []));
export const dupLevel = () => level;
export function setDupLevel(value) { level = value; write('sr-dup-level', value); state.groups = null; emit(); }
export const dismissedCount = () => dismissed.size;
export function restoreDismissed() { dismissed.clear(); write('sr-dup-no', []); state.groups = null; emit(); }
/* «no son duplicados»: se recuerda por nombre y tamaño */
export function dismissGroup(g) {
  for (const a of g) for (const b of g) if (a !== b) dismissed.add(pairKey(a, b));
  write('sr-dup-no', [...dismissed].slice(-2000));
  state.groups = state.groups.filter(x => !x.g.some(i => g.includes(i)));
  emit();
}

export const duplicatesReady = () => !!state.groups && state.items.every(i => state.checked.has(i));
export function liveGroups() {
  const here = new Set(state.items);
  return (state.groups || []).map(x => ({ ...x, g: x.g.filter(i => here.has(i)) })).filter(x => x.g.length > 1);
}

export async function sync() {
  if (syncing) { again = true; return; }
  syncing = true; stop = false; state.unreadable = 0;
  const ids = new Set(V.workspace.entries.map(e => e.id));
  for (const k of [...cache.keys()]) if (!ids.has(k)) cache.delete(k);
  const todo = mediaEntries().filter(e => !cache.has(e.id));
  rebuild(); state.busy = todo.length ? 'scan' : ''; emit();
  let n = 0;
  const since = Date.now();
  if (todo.length) keepAwake(true);
  for (const e of todo) {
    if (stop) break;
    n++; state.progress = `Analizando ${n} de ${todo.length}${remaining(since, n - 1, todo.length)}`; emit();
    try {
      const keep = flag(KEEP);
      let r = keep ? await idb('readonly', s => s.get(keyOf(e))).catch(() => null) : null;
      if (r?.v !== 6) {
        r = await probe(e.file, stopped);
        const record = { ...r };   // copia sin el archivo, que se añade después
        if (keep) idb('readwrite', s => s.put(record, keyOf(e))).catch(() => {});
      }
      cache.set(e.id, Object.assign(r, { file: e.file, id: e.id }));
    } catch (err) {
      if (err.message !== 'stop') { state.unreadable++; cache.set(e.id, Object.assign(blank(e.file), { unreadable: true, file: e.file, id: e.id })); }
    }
    rebuild();
  }
  keepAwake(false);
  syncing = false; state.busy = ''; state.progress = ''; rebuild(); emit();
  if (again) { again = false; await sync(); }
}

export async function computeDuplicates() {
  if (state.busy || syncing) return;
  const snapshot = state.items.slice();
  state.busy = 'dups'; stop = false; keepAwake(true); emit();
  try {
    const groups = await findDuplicates(snapshot, {
      level: LEVELS[level], dismissed, stopped,
      progress: (exact, i, total) => { state.progress = `${exact ? 'Buscando copias exactas' : 'Comparando imágenes'} ${i} de ${total}…`; emit(); },
    });
    if (groups) { state.groups = groups; state.checked = new Set(snapshot); }
  } finally { keepAwake(false); state.busy = ''; state.progress = ''; emit(); }
}

/* Quita de «Mis archivos» (nunca borra del disco). Devuelve true si quitó algo. */
export async function removeItems(list, what) {
  const entries = list.map(it => V.workspace.entries.find(x => x.id === it.id)).filter(Boolean);
  if (!entries.length) return false;
  if (!await V.ui.confirm(`¿Quitar ${what} de «Mis archivos»? Los originales de tu equipo o celular NO se borran: tendrás que eliminarlos tú desde tu gestor de archivos.`)) return false;
  const project = V.projects.activeId();
  if (project && await V.ui.confirm('¿Quitar también del proyecto guardado que tienes abierto? Libera espacio en el navegador y no se puede deshacer.')) {
    try { await V.projects.removeItems(project, entries.map(e => e.name)); }
    catch (err) { await V.ui.alert('No pude quitarlo del proyecto: ' + err.message); return false; }
  }
  entries.forEach(e => V.workspace.remove(e.id));
  return true;
}
