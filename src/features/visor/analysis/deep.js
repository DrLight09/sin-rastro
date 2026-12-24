/* Segunda revisión para videos de distinta duración: busca los momentos del corto (incluido su final) dentro del
   largo, permitiendo un arranque desfasado. Abre los videos otra vez, así que solo se usa si las portadas se parecen. */
import { ncc, colorDistance, signatureOf } from './signature.js';
import { waitFor, seekTo } from './probe.js';

const SHIFTS = [0, 1, -1, .5, -.5, 1.5, -1.5, 2, -2, 3, -3];
const memo = new WeakMap();
const similar = (a, b, level) => !!a && !!b && colorDistance(a, b) <= level.color && ncc(a, b) >= level.video;
const first = (it, n) => it.s.filter(x => x.f).slice(0, n);

async function open(file) {
  const v = Object.assign(document.createElement('video'), { muted: true, preload: 'auto' }), url = URL.createObjectURL(file);
  const close = () => { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); };
  try { const ready = waitFor(v, 'loadeddata'); v.src = url; await ready; } catch (e) { close(); throw e; }
  const at = async t => {
    const time = Math.max(0, Math.min(t, v.duration - .1));
    await seekTo(v, time);
    return signatureOf(v);
  };
  return { at, close };
}

async function check(short, long, level, stopped) {
  const D = short.duration, a = await open(short.file);
  let b;
  try {
    b = await open(long.file);
    const anchors = [];
    for (const want of [1, D * .15, D * .3, D * .45, D * .6, D * .75, D * .9, D - .5]) {
      for (const move of [0, -1, -2, 1, -3, 2]) {   // fotograma de un solo color: se corre hasta que no lo sea
        if (stopped()) return false;
        const t = want + move, f = t >= 0 && t < D ? await a.at(t) : null;
        if (f) { anchors.push({ t, f }); break; }
      }
    }
    if (anchors.length < 4) return false;
    const probes = [1, anchors.length >> 1, anchors.length - 2].map(i => anchors[i]);
    let shift = 0, top = -Infinity;
    for (const sh of SHIFTS) {
      let sum = 0;
      for (const x of probes) { if (stopped()) return false; const g = await b.at(x.t + sh); sum += g ? ncc(x.f, g) : 0; }
      if (sum > top) { top = sum; shift = sh; }
    }
    let fail = 0;
    for (const x of anchors) {
      if (stopped()) return false;
      if (!similar(x.f, await b.at(x.t + shift), level) && ++fail > 1) return false;
    }
    /* un video casi quieto no da pruebas suficientes */
    return anchors.filter((x, i) => i && ncc(x.f, anchors[i - 1].f) < .97).length >= 2;
  } finally { a.close(); b?.close(); }
}

export async function deepMatch(x, y, level, stopped) {
  if (!x.video || !y.video || Math.abs(x.duration - y.duration) <= .5 || Math.abs(x.w / x.h - y.w / y.h) > .08) return false;
  const [short, long] = x.duration < y.duration ? [x, y] : [y, x];
  if (!first(short, 6).some(p => first(long, 8).some(q => similar(p.f, q.f, level)))) return false;
  const seen = memo.get(short.file) || memo.set(short.file, new Map()).get(short.file), key = long.file;
  const id = level.video;
  if (seen.get(key)?.has(id)) return seen.get(key).get(id);
  /* un fallo del navegador no es un «no»: se reintenta, y si vuelve a fallar no se recuerda */
  const run = () => check(short, long, level, stopped);
  const same = await run().catch(run).catch(() => null);
  if (same !== null && !stopped()) (seen.get(key) || seen.set(key, new Map()).get(key)).set(id, same);
  return same;
}
