/* Busca cuánto hay que desplazar B para que muestre lo mismo que A.
   sampleA/sampleB(t) devuelven la firma del fotograma (o null si es liso). */
import { ncc } from './signature.js';

const REFS = [0, 1.5, 3];
const round = t => Math.round(t * 100) / 100;

export async function findOffset({ sampleA, sampleB, at, durationA, durationB, range = 15, from = -range, to = range, progress = () => {}, cancelled = () => false }) {
  const refs = [];
  for (const d of REFS) {
    const t = Math.min(at + d, durationA - .1), f = await sampleA(t);
    if (f) refs.push({ t, f });
  }
  if (!refs.length) return { error: 'liso' };

  const seen = new Map();
  const frameB = async t => {
    const key = round(t);
    if (!seen.has(key)) seen.set(key, await sampleB(key));
    return seen.get(key);
  };
  const score = async shift => {
    let sum = 0, n = 0;
    for (const r of refs) {
      const t = r.t + shift;
      if (t < 0 || t > durationB - .05) continue;
      const f = await frameB(t);
      sum += f ? ncc(r.f, f) : 0; n++;
    }
    return n >= Math.min(2, refs.length) ? sum / n : -1;
  };

  const tried = [];
  const scan = async (from, to, step, done, share) => {
    const n = Math.round((to - from) / step);
    for (let i = 0; i <= n; i++) {
      if (cancelled()) return false;
      const shift = round(from + i * step);
      tried.push({ shift, q: await score(shift) });
      progress(done + share * i / n);
    }
    return true;
  };
  /* entre resultados casi iguales gana el desfase más pequeño (p. ej. imagen fija) */
  const pick = (margin = .002) => {
    const top = Math.max(...tried.map(x => x.q));
    return tried.filter(x => x.q >= top - margin).sort((a, b) => Math.abs(a.shift) - Math.abs(b.shift))[0];
  };
  if (!await scan(from, to, .5, 0, .6)) return { error: 'cancelado' };
  /* se afinan los tres mejores candidatos separados: la pasada gruesa puede quedar entre dos fotogramas */
  const candidates = [pick().shift];
  for (const { shift } of tried.slice().sort((x, y) => y.q - x.q)) {
    if (candidates.length < 3 && candidates.every(c => Math.abs(c - shift) > 1)) candidates.push(shift);
  }
  for (const [i, c] of candidates.entries()) {
    if (!await scan(c - .5, c + .5, .05, .6 + i * .4 / candidates.length, .4 / candidates.length)) return { error: 'cancelado' };
  }
  const near = pick(.0002).shift;
  if (!await scan(near - .04, near + .04, .01, 1, 0)) return { error: 'cancelado' };   // afinado para videos de 50–60 cuadros
  const best = pick(.0002);   // al final solo cuentan como empate los casi idénticos (imagen fija)
  return { offset: best.shift, quality: best.q };
}
