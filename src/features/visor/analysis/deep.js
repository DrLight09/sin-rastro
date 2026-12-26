/* Segunda revisión para videos de distinta duración: busca los momentos del corto (incluido su final) dentro del
   largo, permitiendo un arranque desfasado.
   Lo caro (abrir videos y buscar fotogramas) produce una «evidencia» que no depende de la exigencia; el veredicto
   sale de ella al instante. Cambiar de Estricto a Normal o Flexible no vuelve a abrir lo ya revisado. */
import { ncc, colorDistance, signatureOf } from './signature.js';
import { waitFor, seekTo } from './probe.js';

const SHIFTS = [0, 1, -1, .5, -.5, 1.5, -1.5, 2, -2, 3, -3];
const frames = new WeakMap();   // archivo -> Map(instante -> firma): un corto frente a varios largos se lee una vez
const memo = new WeakMap();     // corto -> Map(largo -> evidencia)
const get = (map, key, make) => map.get(key) || map.set(key, make()).get(key);
const similar = (a, b, level) => !!a && !!b && colorDistance(a, b) <= level.color && ncc(a, b) >= level.video;
const first = (it, n) => it.s.filter(x => x.f).slice(0, n);

/* el video solo se abre si falta algún fotograma */
function sampler(file, pause) {
  const known = get(frames, file, () => new Map());
  let video, url;
  async function open() {
    video = Object.assign(document.createElement('video'), { muted: true, preload: 'auto' });
    url = URL.createObjectURL(file);
    const ready = waitFor(video, 'loadeddata');
    video.src = url;
    await ready;
  }
  return {
    async at(t) {
      const key = Math.round(t * 100) / 100;
      if (known.has(key)) return known.get(key);
      await pause();   // si la persona está reproduciendo, los decodificadores son suyos
      if (!video) await open();
      await seekTo(video, Math.max(0, Math.min(key, video.duration - .1)));
      const f = signatureOf(video);
      known.set(key, f);
      return f;
    },
    close() { if (!video) return; video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); video = null; },
  };
}

async function collect(short, long, stopped, pause) {
  const D = short.duration, a = sampler(short.file, pause), b = sampler(long.file, pause);
  try {
    const anchors = [];
    for (const want of [1, D * .15, D * .3, D * .45, D * .6, D * .75, D * .9, D - .5]) {
      for (const move of [0, -1, -2, 1, -3, 2]) {   // fotograma de un solo color: se corre hasta que no lo sea
        if (stopped()) return null;
        const t = want + move, f = t >= 0 && t < D ? await a.at(t) : null;
        if (f) { anchors.push({ t, f }); break; }
      }
    }
    if (anchors.length < 4) return { pairs: [], varied: 0 };
    const probes = [1, anchors.length >> 1, anchors.length - 2].map(i => anchors[i]);
    let shift = 0, top = -Infinity;
    for (const sh of SHIFTS) {
      let sum = 0;
      for (const x of probes) { if (stopped()) return null; const g = await b.at(x.t + sh); sum += g ? ncc(x.f, g) : 0; }
      if (sum > top) { top = sum; shift = sh; }
    }
    const pairs = [];
    for (const x of anchors) {
      if (stopped()) return null;
      const g = await b.at(x.t + shift);
      pairs.push(g ? [ncc(x.f, g), colorDistance(x.f, g)] : [-1, 255]);
    }
    return { pairs, shift, varied: anchors.filter((x, i) => i && ncc(x.f, anchors[i - 1].f) < .97).length };
  } finally { a.close(); b.close(); }
}

/* a lo sumo un momento distinto; un video casi quieto no da pruebas suficientes */
export const judgeEvidence = (e, level) => e.pairs.length >= 4 && e.varied >= 2 &&
  e.pairs.filter(([q, color]) => q < level.video || color > level.color).length <= 1;

/* true, false, o null si no se pudo leer (no se recuerda: se reintenta) */
export async function deepMatch(x, y, level, stopped, { pause = async () => {}, store } = {}) {
  if (!x.video || !y.video || Math.abs(x.duration - y.duration) <= .5 || Math.abs(x.w / x.h - y.w / y.h) > .08) return false;
  const [short, long] = x.duration < y.duration ? [x, y] : [y, x];
  if (!first(short, 6).some(p => first(long, 8).some(q => similar(p.f, q.f, level)))) return false;
  const seen = get(memo, short.file, () => new Map());
  let e = seen.get(long.file) || await store?.load(short.file, long.file);
  if (!e) {
    const run = () => collect(short, long, stopped, pause);
    try { e = await run().catch(run); } catch { return null; }
    if (!e) return false;   // detenido
    store?.save(short.file, long.file, e);
  }
  seen.set(long.file, e);
  return judgeEvidence(e, level);
}
