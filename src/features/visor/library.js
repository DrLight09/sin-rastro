/* Biblioteca del visor: analiza las imágenes y videos de «Mis archivos» y recuerda el resultado. */
import { setRoot } from '../../shared/format.js';
import { deepMatch } from './analysis/deep.js';
import { timeLeft } from './analysis/eta.js';
import { best } from './analysis/rank.js';
import { needsMoment, prepareMoments } from './analysis/moment.js';
import { probe, blank, isMediaFile, isVideoFile, VERSION } from './analysis/probe.js';
import { findDuplicates, pairKey } from './analysis/duplicates.js';
import { LEVELS } from './analysis/match.js';
import { isPlaying } from './media.js';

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
  return { count: all.filter(r => r.v === VERSION).length, bytes: all.reduce((t, r) => t + (r.thumb?.length || 0) + 200, 0) };
};
export const clearSaved = () => idb('readwrite', s => s.clear());
V.analysis = { stats: savedStats, clear: clearSaved };

const cache = new Map();
export const state = { items: [], busy: '', progress: '', ratio: 0, missing: 0, failed: 0, error: '' };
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
export const stopWork = () => { stop = true; state.halted = true; };   // lo detenido no se reanuda solo
const stopped = () => stop;
const mediaEntries = () => V.workspace.entries.filter(e => isMediaFile(e.file));
/* sin la ruta: un proyecto recuperado la pierde y el análisis guardado debe seguir sirviendo */
const keyOf = e => `${e.name}|${e.file.size}|${e.file.lastModified}`;
const persist = () => flag(KEEP) || V.prefs?.get('autoDraft') !== false;   // si se guarda la copia automática, también su análisis
/* identidad de cada archivo entre sesiones; #n distingue a los que coinciden en todo */
function prints() {
  const count = new Map(), out = new Map(), byId = new Map(mediaEntries().map(e => [e.id, e]));
  for (const i of state.items) {
    const k = keyOf(byId.get(i.id)), n = count.get(k) || 0;
    count.set(k, n + 1); out.set(i, `${k}#${n}`);
  }
  return out;
}
async function saveResult(value) {
  const r = results.get(value);
  if (!persist() || !fresh(r)) return;
  const fp = prints();
  const groups = r.groups.map(x => ({ exact: x.exact, sim: x.sim, trimmed: x.trimmed, g: x.g.filter(i => fp.has(i)).map(i => [fp.get(i), x.twins.get(i)]) }));
  await idb('readwrite', s => s.put({ v: 1, no: dismissed.size, failed: r.failed, files: [...fp.values()], groups }, 'dups|' + value)).catch(e => console.warn('[análisis]', e));
}
/* lo que cambió, se movió o se borró no coincide: queda fuera y obliga a volver a comparar */
async function restoreResults() {
  if (!persist()) return;
  const byFp = new Map([...prints()].map(([i, k]) => [k, i]));
  for (const value of ORDER) {
    if (results.has(value)) continue;
    const rec = await idb('readonly', s => s.get('dups|' + value)).catch(() => null);
    if (rec?.v !== 1 || rec.no !== dismissed.size) continue;
    const checked = new Set(rec.files.map(k => byFp.get(k)).filter(Boolean));
    if (!checked.size) continue;
    const groups = rec.groups.map(x => {
      const found = x.g.map(([k, twin]) => [byFp.get(k), twin]).filter(p => p[0]);
      return { exact: x.exact, sim: x.sim, trimmed: x.trimmed, g: found.map(p => p[0]), twins: new Map(found) };
    }).filter(x => x.g.length > 1);
    results.set(value, { groups, checked, failed: rec.failed, version, serial: ++serial });
    if (value === level || !recent) recent = value;
  }
}
const rebuild = () => { state.items = mediaEntries().map(e => cache.get(e.id)).filter(Boolean); setRoot(state.items.map(i => i.file)); };

const stored = (k, fallback) => { try { return JSON.parse(read(k)) ?? fallback; } catch { return fallback; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };
let level = stored('ad-dup-level', 'normal');
const dismissed = new Set(stored('ad-dup-no', []));
export const dupLevel = () => level;
/* Cada exigencia conserva su resultado. Nada se borra al cambiar: si la elegida aún no tiene el suyo, se sigue
   mostrando el último que había. «version» sube cuando cambia algo que obliga a volver a agrupar. */
export const ORDER = ['strict', 'normal', 'loose'];   // de menos a más resultados
const results = new Map();
let version = 0, serial = 0, recent = '';
const fresh = r => !!r && r.version === version && state.items.every(i => r.checked.has(i));
export const duplicatesReady = () => fresh(results.get(level));
/* qué se enseña ahora: { from: exigencia de la que viene, fresh: si es la elegida y está completa } */
export function dupView() {
  const from = results.has(level) ? level : recent, r = results.get(from);
  return r ? { ...r, from, fresh: from === level && fresh(r) } : null;
}
export function liveGroups(value = dupView()?.from) {
  const here = new Set(state.items);
  return (results.get(value)?.groups || []).map(x => ({ ...x, g: x.g.filter(i => here.has(i)) })).filter(x => x.g.length > 1);
}
export const groupCount = value => fresh(results.get(value)) ? liveGroups(value).length : null;
export function setDupLevel(value) {
  if (results.has(level)) recent = level;
  level = value; write('ad-dup-level', value);
  emit();
}
export const dismissedCount = () => dismissed.size;
export function restoreDismissed() { dismissed.clear(); write('ad-dup-no', []); version++; emit(); }
/* «no son duplicados»: se recuerda por nombre y tamaño. Sale de todas las exigencias sin dejar la lista vacía. */
export function dismissGroup(g) {
  for (const a of g) for (const b of g) if (a !== b) dismissed.add(pairKey(a, b));
  write('ad-dup-no', [...dismissed].slice(-2000));
  const shown = results.get(dupView()?.from), ok = fresh(shown);
  version++;
  for (const r of results.values()) { r.groups = r.groups.filter(x => !x.g.every(i => g.includes(i))); r.serial = ++serial; }
  if (ok) shown.version = version;   // en la que se ve, quitar el grupo ya es el resultado correcto
  ORDER.forEach(saveResult);
  emit();
}

export async function sync() {
  if (syncing) { again = true; return; }
  syncing = true;
  if (state.busy === 'dups') {   // nunca dos trabajos a la vez: solo se interrumpe si hay archivos nuevos
    if (mediaEntries().length && mediaEntries().every(e => cache.has(e.id))) { syncing = false; rebuild(); emit(); return; }
    rerun = false; stop = true;
    await dupsRun;
  }
  stop = false; state.ratio = 0;
  const ids = new Set(V.workspace.entries.map(e => e.id));
  for (const k of [...cache.keys()]) if (!ids.has(k)) cache.delete(k);
  const todo = mediaEntries().filter(e => !cache.has(e.id));
  rebuild(); state.busy = todo.length ? 'scan' : ''; emit();
  if (todo.length) keepAwake(true);
  const keep = persist(), add = (e, r) => cache.set(e.id, Object.assign(r, { file: e.file, id: e.id }));
  /* lo ya recordado entra primero: es instantáneo y falsearía el cálculo del tiempo */
  const pending = [];
  for (const e of todo) {
    const r = keep ? await idb('readonly', s => s.get(keyOf(e))).catch(() => null) : null;
    r?.v === VERSION ? add(e, r) : pending.push(e);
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
      /* si lo quitaron de «Mis archivos», no se sigue analizando */
      const gone = () => !V.workspace.entries.some(x => x.id === e.id);
      if (gone()) { done += weight(e); continue; }
      const say = part => {
        const left = timeLeft(Date.now() - since, n + part, list.length);
        state.ratio = (done + part * weight(e)) / total;
        state.progress = `${Math.floor(state.ratio * 100)} % · Analizando ${label}: ${n + 1} de ${list.length}${left ? ', ' + left : ''}`; emit();
      };
      say(0);
      await pause();
      try {
        const r = await probe(e.file, () => stop || gone(), say).catch(async err => {
          if (err.message === 'stop') throw err;
          await visible();   // en segundo plano el navegador frena el video: se reintenta al volver
          return probe(e.file, () => stop || gone(), say);
        });
        const record = { ...r };   // copia sin el archivo, que se añade después
        if (persist()) idb('readwrite', s => s.put(record, keyOf(e))).catch(() => {});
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
  rebuild(); await restoreResults();
  syncing = false; state.busy = ''; state.progress = ''; emit();
  if (again) { again = false; await sync(); }
}

const visible = () => document.hidden ? new Promise(ok => document.addEventListener('visibilitychange', ok, { once: true })) : null;

/* vuelve a intentar lo que no se pudo leer o comparar */
export async function retry() {
  if (state.busy || syncing) return;
  state.halted = false;
  for (const [id, r] of cache) if (r.unreadable) cache.delete(id);
  version++;
  await sync();
  await computeDuplicates();
}

let rerun = false, dupsRun = null, running = '';
export function computeDuplicates() {
  if (state.busy === 'dups') {   // tocar la pestaña no reinicia; solo cambiar la exigencia
    /* solo se interrumpe si la elegida aún no está lista; después se completan las demás */
    if (!duplicatesReady() && (stop || running !== level)) { rerun = true; stop = true; }
    return dupsRun;
  }
  if (state.busy || syncing || duplicatesReady()) return Promise.resolve();
  return dupsRun = runDuplicates();
}
/* con «Recordar» activado, la evidencia de la segunda revisión también sobrevive a que se cierre la app */
const pairId = (a, b) => 'deep|' + [a, b].map(f => keyOf({ name: f.name, file: f })).join('|');
const store = {
  load: async (a, b) => persist() ? idb('readonly', s => s.get(pairId(a, b))).catch(() => null) : null,
  save: (a, b, e) => { if (persist()) idb('readwrite', s => s.put(e, pairId(a, b))).catch(() => {}); },
};
/* mientras se reproduce, el análisis espera: los videos en pantalla van primero */
async function pause() {
  if (!isPlaying()) return;
  const before = state.progress;
  if (before) { state.progress = 'Análisis en pausa mientras reproduces.'; emit(); }
  while (isPlaying() && !stop) await new Promise(r => setTimeout(r, 400));
  state.progress = before;
}
async function compute(used, snapshot) {
  const since = Date.now(), at = version, name = { strict: 'Estricto', normal: 'Normal', loose: 'Flexible' }[used];
  running = used;
  const groups = await findDuplicates(snapshot, {
    level: LEVELS[used], dismissed, stopped, verify: (a, b, l, s) => deepMatch(a, b, l, s, { pause, store }),
    /* solo se anuncia lo que la persona está esperando y si tarda: un aviso de una fracción de segundo es un parpadeo */
    progress: (exact, i, total) => {
      if (Date.now() - since <= 600) return;
      state.ratio = exact ? .2 * i / total : .2 + .8 * i / total;
      state.progress = `${name}${used === level ? '' : ' (en segundo plano)'}: ${Math.floor(state.ratio * 100)} % · ${exact ? 'Buscando copias exactas' : 'Comparando imágenes'}…`;
      emit();
    },
  });
  if (!groups) return null;
  results.set(used, { groups, checked: new Set(snapshot), failed: groups.failed, version: at, serial: ++serial });
  if (used === level) recent = used;
  await saveResult(used);
  state.progress = '';
  return groups;
}
async function runDuplicates() {
  const used = level, snapshot = state.items.slice();
  state.error = ''; state.busy = 'dups'; stop = false; state.ratio = 0; keepAwake(true); emit();
  try {
    const groups = await compute(used, snapshot);
    if (groups) {
      emit(); paintNow();
      /* las exigencias más estrictas salen de lo ya calculado: quedan listas sin esperar */
      for (const other of ORDER.slice(0, ORDER.indexOf(used)).reverse()) {
        if (stop) break;
        if (!fresh(results.get(other))) await compute(other, snapshot);
      }
      prepareMoments(groups.flatMap(({ g }) => { const a = best(g); return g.filter(b => b !== a).slice(0, 3).filter(b => needsMoment(a, b)).map(b => [a, b]); }), () => !!state.busy || isPlaying());
    }
  } catch (e) { console.error('[Visor] duplicados', e); state.error = 'La búsqueda de duplicados falló: ' + (e.message || e);
  } finally { keepAwake(false); state.busy = ''; state.progress = ''; emit(); }
  if (rerun) { rerun = false; if (!duplicatesReady()) await computeDuplicates(); }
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
