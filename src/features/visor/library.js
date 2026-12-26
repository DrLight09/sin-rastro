/* Biblioteca del visor: analiza las imágenes y videos de «Mis archivos» y recuerda el resultado. */
import { setRoot } from '../../shared/format.js';
import { deepMatch } from './analysis/deep.js';
import { timeLeft } from './analysis/eta.js';
import { best } from './analysis/rank.js';
import { needsMoment, prepareMoments } from './analysis/moment.js';
import { probe, blank, isMediaFile, isVideoFile } from './analysis/probe.js';
import { findDuplicates, pairKey } from './analysis/duplicates.js';
import { LEVELS } from './analysis/match.js';

const V = window.Visor;
const KEEP = 'ad-mm-keep';
const read = k => { try { return localStorage.getItem(k); } catch { return null; } };
export const flag = (key, fallback = false) => { const v = read(key); return v == null ? fallback : v === '1'; };
export const setFlag = (key, on) => { try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* sin almacenamiento */ } };

async function idb(mode, fn) {
  const db = await new Promise((ok, no) => {
    const r = indexedDB.open('ad-mm', 1);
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
export const state = { items: [], busy: '', progress: '', ratio: 0, missing: 0, failed: 0, level: '', error: '', groups: null, checked: new Set() };
const listeners = new Set();
export const subscribe = fn => listeners.add(fn);
/* durante un análisis la pantalla se repinta como mucho 4 veces por segundo, no una por archivo */
let pendingEmit = 0, lastEmit = 0;
const paintNow = () => { clearTimeout(pendingEmit); pendingEmit = 0; lastEmit = Date.now(); listeners.forEach(fn => fn()); };
const emit = () => {
  if (!state.busy || Date.now() - lastEmit >= 250) paintNow();
  else pendingEmit ||= setTimeout(paintNow, 250);
};

let stop = false, syncing = false, again = false;
/* con la pantalla apagada el teléfono frena o detiene el análisis */
const keepAwake = on => V.awake('analisis', on);
export const stopWork = () => { stop = true; };
const stopped = () => stop;
const mediaEntries = () => V.workspace.entries.filter(e => isMediaFile(e.file));
const keyOf = e => e.key || `${e.name}|${e.file.size}|${e.file.lastModified}`;
const rebuild = () => { state.items = mediaEntries().map(e => cache.get(e.id)).filter(Boolean); setRoot(state.items.map(i => i.file)); };

const stored = (k, fallback) => { try { return JSON.parse(read(k)) ?? fallback; } catch { return fallback; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };
let level = stored('ad-dup-level', 'normal');
const dismissed = new Set(stored('ad-dup-no', []));
export const dupLevel = () => level;
/* un resultado por exigencia: volver a una ya calculada no repite el análisis */
const results = new Map();
const show = (value, r) => Object.assign(state, { groups: r.groups, level: value, checked: r.checked, failed: r.failed });
export function setDupLevel(value) {
  level = value; write('ad-dup-level', value);
  const r = results.get(value);
  if (r) show(value, r);
  if (state.busy === 'dups' && running !== value && duplicatesReady()) { rerun = false; stop = true; }   // ya no hace falta el otro
  emit();
}
export const dismissedCount = () => dismissed.size;
export function restoreDismissed() { dismissed.clear(); write('ad-dup-no', []); results.clear(); state.groups = null; emit(); }
/* «no son duplicados»: se recuerda por nombre y tamaño */
export function dismissGroup(g) {
  for (const a of g) for (const b of g) if (a !== b) dismissed.add(pairKey(a, b));
  write('ad-dup-no', [...dismissed].slice(-2000));
  state.groups = state.groups.filter(x => !x.g.some(i => g.includes(i)));
  results.clear();   // las otras exigencias se calcularon sin saber de este descarte
  results.set(state.level, { groups: state.groups, checked: state.checked, failed: state.failed });
  emit();
}

export const duplicatesReady = () => !!state.groups && state.level === level && state.items.every(i => state.checked.has(i));
export function liveGroups() {
  const here = new Set(state.items);
  return (state.groups || []).map(x => ({ ...x, g: x.g.filter(i => here.has(i)) })).filter(x => x.g.length > 1);
}

export async function sync() {
  if (syncing) { again = true; return; }
  syncing = true;
  if (state.busy === 'dups') {   // nunca dos trabajos a la vez: solo se interrumpe si hay archivos nuevos
    if (mediaEntries().every(e => cache.has(e.id))) { syncing = false; rebuild(); emit(); return; }
    rerun = false; stop = true;
    await dupsRun;
  }
  stop = false; state.ratio = 0;
  const ids = new Set(V.workspace.entries.map(e => e.id));
  for (const k of [...cache.keys()]) if (!ids.has(k)) cache.delete(k);
  const todo = mediaEntries().filter(e => !cache.has(e.id));
  rebuild(); state.busy = todo.length ? 'scan' : ''; emit();
  if (todo.length) keepAwake(true);
  const keep = flag(KEEP), add = (e, r) => cache.set(e.id, Object.assign(r, { file: e.file, id: e.id }));
  /* lo ya recordado entra primero: es instantáneo y falsearía el cálculo del tiempo */
  const pending = [];
  for (const e of todo) {
    const r = keep ? await idb('readonly', s => s.get(keyOf(e))).catch(() => null) : null;
    r?.v === 7 ? add(e, r) : pending.push(e);
  }
  rebuild();
  /* un video cuesta mucho más que una foto: la barra pesa cada uno */
  const weight = e => isVideoFile(e.file) ? 12 : 1;
  const total = pending.reduce((t, e) => t + weight(e), 0);
  let done = 0;
  for (const [label, list] of [['fotos y audios', pending.filter(e => !isVideoFile(e.file))], ['videos', pending.filter(e => isVideoFile(e.file))]]) {
    const since = Date.now();
    /* varias fotos a la vez; los videos de uno en uno, para no agotar los decodificadores */
    let next = 0;
    const work = async () => { while (next < list.length && !stop) {
      const n = next++, e = list[n];
      const say = part => {
        const left = timeLeft(Date.now() - since, n + part, list.length);
        state.ratio = (done + part * weight(e)) / total;
        state.progress = `${Math.floor(state.ratio * 100)} % · Analizando ${label}: ${n + 1} de ${list.length}${left ? ', ' + left : ''}`; emit();
      };
      say(0);
      try {
        const r = await probe(e.file, stopped, say).catch(async err => {
          if (err.message === 'stop') throw err;
          await visible();   // en segundo plano el navegador frena el video: se reintenta al volver
          return probe(e.file, stopped, say);
        });
        const record = { ...r };   // copia sin el archivo, que se añade después
        if (flag(KEEP)) idb('readwrite', s => s.put(record, keyOf(e))).catch(() => {});
        add(e, r);
      } catch (err) {
        if (err.message !== 'stop') { add(e, Object.assign(blank(e.file), { unreadable: true })); }
      }
      done += weight(e);
      rebuild();
    } };
    const lanes = label === 'videos' ? 1 : Math.min(3, (navigator.hardwareConcurrency || 4) - 1) || 1;
    await Promise.all(Array.from({ length: lanes }, work));
  }
  keepAwake(false);
  state.missing = mediaEntries().filter(e => !cache.has(e.id)).length;
  syncing = false; state.busy = ''; state.progress = ''; rebuild(); emit();
  if (again) { again = false; await sync(); }
}

const visible = () => document.hidden ? new Promise(ok => document.addEventListener('visibilitychange', ok, { once: true })) : null;

/* vuelve a intentar lo que no se pudo leer o comparar */
export async function retry() {
  if (state.busy || syncing) return;
  for (const [id, r] of cache) if (r.unreadable) cache.delete(id);
  results.clear(); state.groups = null;
  await sync();
  await computeDuplicates();
}

let rerun = false, dupsRun = null, running = '';
export function computeDuplicates() {
  if (state.busy === 'dups') {   // tocar la pestaña no reinicia; solo cambiar la exigencia
    if (stop || running !== level) { rerun = !duplicatesReady(); stop = true; }
    return dupsRun;
  }
  if (state.busy || syncing || duplicatesReady()) return Promise.resolve();
  return dupsRun = runDuplicates();
}
async function runDuplicates() {
  const used = level, snapshot = state.items.slice(), since = Date.now();
  running = used; state.error = ''; state.busy = 'dups'; stop = false; state.ratio = 0; keepAwake(true); emit();
  try {
    const groups = await findDuplicates(snapshot, {
      level: LEVELS[used], dismissed, stopped, verify: deepMatch,
      /* solo se anuncia si tarda: un aviso de una fracción de segundo es un parpadeo */
      progress: (exact, i, total) => {
        if (Date.now() - since <= 600) return;
        state.ratio = exact ? .2 * i / total : .2 + .8 * i / total;
        state.progress = `${Math.floor(state.ratio * 100)} % · ${exact ? 'Buscando copias exactas' : 'Comparando imágenes'}…`;
        emit();
      },
    });
    if (groups) { const r = { groups, checked: new Set(snapshot), failed: groups.failed }; results.set(used, r); show(used, r);
      prepareMoments(groups.flatMap(({ g }) => { const a = best(g); return g.filter(b => b !== a).slice(0, 3).filter(b => needsMoment(a, b)).map(b => [a, b]); }), () => !!state.busy);
    }
  } catch (e) { console.error('[Visor] duplicados', e); state.error = 'La búsqueda de duplicados falló: ' + (e.message || e);
  } finally { keepAwake(false); state.busy = ''; state.progress = ''; emit(); }
  if (rerun) { rerun = false; if (!duplicatesReady()) await runDuplicates(); }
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

/* «Recordar» pulsado a mitad de un análisis: guarda también lo que ya estaba hecho */
export function remember() {
  setFlag('ad-mm-keep', true);
  for (const e of mediaEntries()) {
    const r = cache.get(e.id);
    if (!r || r.unreadable) continue;
    const { file, id, ...record } = r;
    idb('readwrite', s => s.put(record, keyOf(e))).catch(() => {});
  }
}
