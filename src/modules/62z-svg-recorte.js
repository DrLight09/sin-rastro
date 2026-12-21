/* Recorte exacto de trazados con líneas rectas (de Casteljau: la curva conservada no se deforma) */
(function () {
'use strict';
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
function halves(P, t) { const l = [], r = []; let q = P; while (q.length) { l.push(q[0]); r.unshift(q[q.length - 1]); q = q.slice(1).map((p, i) => lerp(q[i], p, t)); } return [l, r]; }
const piece = (P, a, b) => { const x = b < 1 ? halves(P, b)[0] : P; return a > 0 ? halves(x, a / b)[1] : x; };
const at = (P, t) => halves(P, t)[0][P.length - 1];
function roots(P, f) {
  const v = P.map(f), d = v.slice(1).map((x, i) => x - v[i]), ts = [0, 1];
  if (d.length === 2) ts.push(d[0] / (d[0] - d[1]));
  if (d.length === 3) { const A = d[0] - 2 * d[1] + d[2], B = 2 * (d[1] - d[0]), C = d[0];
    if (Math.abs(A) < 1e-12) ts.push(-C / B); else { const q = Math.sqrt(B * B - 4 * A * C); ts.push((-B + q) / (2 * A), (-B - q) / (2 * A)); } }
  const s = ts.filter(t => t >= 0 && t <= 1).sort((a, b) => a - b), out = [];
  for (let i = 1; i < s.length; i++) {
    let lo = s[i - 1], hi = s[i]; const flo = f(at(P, lo)), fhi = f(at(P, hi));
    if (flo * fhi < 0) { for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (f(at(P, m)) * flo > 0) lo = m; else hi = m; } out.push(lo); }
    else if (Math.abs(fhi) < 1e-9 && s[i] < 1) out.push(s[i]);
  }
  return out.filter(t => t > 1e-9 && t < 1 - 1e-9);
}
/* Conserva a·x + b·y <= c. Devuelve null si el trazado no cambia. */
function cut(segs, [a, b, c], filled, arcs) {
  const n = Math.hypot(a, b); a /= n; b /= n; c /= n;
  const f = p => a * p[0] + b * p[1] - c, u = p => a * p[1] - b * p[0], subs = [];
  let s = null, p = [0, 0], start = p;
  const add = Q => { if (!s) subs.push(s = { list: [], closed: false }); s.list.push(Q); p = Q[Q.length - 1]; };
  for (const g of segs) {
    if (g.c === 'M') { start = p = g.p; s = null; }
    else if (g.c === 'Z') { if (s) { if (Math.hypot(p[0] - start[0], p[1] - start[1]) > 1e-9) add([p, start]); s.closed = true; } s = null; p = start; }
    else for (const k of g.c === 'A' ? arcs(p, g) : [g]) { const Q = [p]; for (let i = 0; i < k.p.length; i += 2) Q.push([k.p[i], k.p[i + 1]]); add(Q); }
  }
  let changed = false; const chains = [];
  for (const sub of subs) {
    const L = sub.list, first = L[0][0], last = L[L.length - 1].slice(-1)[0];
    if (filled && !sub.closed) { if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 1e-9) L.push([last, first]); sub.closed = true; }
    const runs = []; let run = null, lost = false;
    for (const P of L) {
      const ts = [0, ...roots(P, f), 1];
      for (let i = 1; i < ts.length; i++) {
        const Q = piece(P, ts[i - 1], ts[i]);
        if (f(at(Q, .5)) <= 1e-9) { if (!run) runs.push(run = []); run.push(Q); } else { run = null; lost = true; }
      }
    }
    if (lost) changed = true;
    if (lost && sub.closed && runs.length > 1 && f(first) <= 1e-9 && runs[0][0][0] === first) { const end = runs[runs.length - 1].slice(-1)[0].slice(-1)[0]; if (Math.hypot(end[0] - first[0], end[1] - first[1]) < 1e-6) runs[0] = runs.pop().concat(runs[0]); }
    for (const r of runs) chains.push({ r, closed: sub.closed && !lost, join: sub.closed && lost });
  }
  if (!changed) return null;
  const out = [], seg = Q => ({ c: Q.length === 4 ? 'C' : Q.length === 3 ? 'Q' : 'L', p: Q.slice(1).flat() });
  const emit = r => r.forEach(Q => out.push(seg(Q)));
  const ends = [];
  chains.forEach(ch => { if (ch.join) ends.push({ ch, p: ch.r[0][0], head: true }, { ch, p: ch.r[ch.r.length - 1].slice(-1)[0], head: false }); });
  ends.sort((x, y) => u(x.p) - u(y.p)).forEach((e, i) => { e.mate = ends[i ^ 1]; });
  for (const ch of chains) {
    if (ch.done) continue;
    out.push({ c: 'M', p: ch.r[0][0].slice() });
    if (!ch.join) { ch.done = true; emit(ch.r); if (ch.closed) out.push({ c: 'Z', p: [] }); continue; }
    let cur = ch, rev = false;
    while (cur && !cur.done) {
      cur.done = true;
      const r = rev ? cur.r.slice().reverse().map(Q => Q.slice().reverse()) : cur.r; emit(r);
      const m = ends.find(e => e.ch === cur && e.head === rev).mate;
      if (m.ch.done) break;
      out.push({ c: 'L', p: m.p.slice() }); cur = m.ch; rev = !m.head;
    }
    out.push({ c: 'Z', p: [] });
  }
  return out;
}
function matrix(el) {
  let M = new DOMMatrix();
  for (let e = el; e && e.parentElement; e = e.parentElement) {
    const t = e.getAttribute('transform'); if (!t) continue;
    let m = new DOMMatrix();
    for (const [, k, args] of t.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
      const v = args.trim().split(/[\s,]+/).map(Number);
      if (k === 'matrix') m = m.multiply(new DOMMatrix(v));
      else if (k === 'translate') m = m.translate(v[0], v[1] || 0);
      else if (k === 'scale') m = m.scale(v[0], v[1] ?? v[0]);
      else if (k === 'rotate') m = m.translate(v[1] || 0, v[2] || 0).rotate(v[0]).translate(-(v[1] || 0), -(v[2] || 0));
      else if (k === 'skewX') m = m.skewX(v[0]); else if (k === 'skewY') m = m.skewY(v[0]);
    }
    M = m.multiply(M);
  }
  return M;
}
const isFilled = el => { for (let e = el; e && e.getAttribute; e = e.parentElement) { const v = (e.style && e.style.fill) || e.getAttribute('fill'); if (v) return v !== 'none'; } return true; };
function apply(el, planes) {
  const G = window.__svgGeo, poly = el.localName !== 'path', M = matrix(el);
  let segs = poly ? G.pointsToSegs(G.parsePoints(el.getAttribute('points') || ''), el.localName === 'polygon') : G.parsePath(el.getAttribute('d') || ''), changed = false;
  for (const [a, b, c] of planes) {
    const r = cut(segs, [a * M.a + b * M.b, a * M.c + b * M.d, c - a * M.e - b * M.f], isFilled(el), G.arcToCubics);
    if (r) { segs = r; changed = true; }
  }
  if (!changed) return false;
  if (!segs.length) { el.remove(); return true; }
  const d = G.stringify(segs, { prec: 6 });
  if (poly) { const n = el.ownerDocument.createElementNS(el.namespaceURI, 'path'); for (const at of el.attributes) if (at.name !== 'points') n.setAttribute(at.name, at.value); n.setAttribute('d', d); el.replaceWith(n); }
  else el.setAttribute('d', d);
  return true;
}
/* Forma → polígono en coordenadas del lienzo; solo se admiten convexas (la intersección de semiplanos es exacta) */
const SHAPES = 'path,rect,circle,ellipse,polygon,polyline';
function outline(el) {
  const G = window.__svgGeo, M = matrix(el), num = n => parseFloat(el.getAttribute(n)) || 0, pts = [];
  const ell = (cx, cy, rx, ry) => { for (let i = 0; i < 72; i++) pts.push([cx + rx * Math.cos(i * Math.PI / 36), cy + ry * Math.sin(i * Math.PI / 36)]); };
  if (el.localName === 'rect') { const x = num('x'), y = num('y'), w = num('width'), hh = num('height'); pts.push([x, y], [x + w, y], [x + w, y + hh], [x, y + hh]); }
  else if (el.localName === 'circle') ell(num('cx'), num('cy'), num('r'), num('r'));
  else if (el.localName === 'ellipse') ell(num('cx'), num('cy'), num('rx'), num('ry'));
  else {
    const segs = el.localName === 'path' ? G.parsePath(el.getAttribute('d') || '') : G.pointsToSegs(G.parsePoints(el.getAttribute('points') || ''), true);
    let p = [0, 0];
    for (const g of segs) {
      if (g.c === 'M') { p = g.p; pts.push(p); }
      else if (g.c === 'L') { p = g.p; pts.push(p); }
      else if (g.c !== 'Z') for (const k of g.c === 'A' ? G.arcToCubics(p, g) : [g]) {
        const P = [p]; for (let i = 0; i < k.p.length; i += 2) P.push([k.p[i], k.p[i + 1]]);
        for (let s = 1; s <= 16; s++) pts.push(at(P, s / 16)); p = P[P.length - 1];
      }
    }
  }
  return pts.map(([x, y]) => { const q = M.transformPoint({ x, y }); return [q.x, q.y]; });
}
function polyPlanes(raw) {
  const pts = raw.filter((p, i) => { const q = raw[(i + 1) % raw.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-9; });
  if (pts.length < 3) throw new Error('la forma no tiene área');
  const cr = (i) => { const a = pts[i], b = pts[(i + 1) % pts.length], c = pts[(i + 2) % pts.length]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); };
  const scale = Math.max(...pts.flat().map(Math.abs)) ** 2 * 1e-9, cs = pts.map((_, i) => cr(i)).filter(v => Math.abs(v) > scale);
  const sign = Math.sign(cs[0] || 0);
  if (!sign || cs.some(v => Math.sign(v) !== sign)) throw new Error('la forma tiene concavidades o se cruza: solo admito formas convexas (rectángulo, círculo, elipse, polígono convexo)');
  return pts.map((p, i) => { const q = pts[(i + 1) % pts.length], dx = q[0] - p[0], dy = q[1] - p[1]; return [sign * dy, -sign * dx, sign * (dy * p[0] - dx * p[1])]; });
}
function panel({ t, root, ref, selected, done, flash }) {
  const vb = (root.getAttribute('viewBox') || '0 0 ' + (parseFloat(root.getAttribute('width')) || 100) + ' ' + (parseFloat(root.getAttribute('height')) || 100)).trim().split(/[\s,]+/).map(Number);
  const R = ref && ref.w ? [ref.x, ref.y, ref.w, ref.h] : vb;
  const sel = (label, opts) => t('select', { 'aria-label': label }, opts.map(([v, x]) => new Option(x, v)));
  const num = (label, v) => { const i = t('input', { type: 'number', step: 'any', value: +(+v).toFixed(3), style: 'width:6em' }); return { i, el: t('label', {}, label + ' ', i), get v() { return i.valueAsNumber; } }; };
  const mode = sel('Tipo de corte', [['v', 'Línea vertical'], ['h', 'Línea horizontal'], ['i', 'Línea inclinada'], ['r', ref && ref.w ? 'Rectángulo (imagen de referencia)' : 'Rectángulo'], ['f', 'Dentro de una forma del dibujo']]);
  const shapeList = () => [...root.querySelectorAll(SHAPES)].filter(e => !e.closest('defs,clipPath,mask,symbol,marker,pattern'));
  const shapeSel = sel('Forma que delimita', shapeList().map((e, i) => [i, e.localName + ' ' + (i + 1) + (e.id ? ' #' + e.id : '')])); shapeSel.title = 'Se conserva lo que queda dentro de la forma, que debe ser convexa';
  const side = sel('Lado que se conserva', [['1', 'Conservar derecha / abajo'], ['-1', 'Conservar izquierda / arriba']]);
  const scope = sel('Alcance', [['one', 'Solo el trazado elegido'], ['all', 'Todos los trazados']]);
  const x = num('X', vb[0] + vb[2] / 2), y = num('Y', vb[1] + vb[3] / 2), ang = num('Ángulo °', 45), box = ['X', 'Y', 'Ancho', 'Alto'].map((l, i) => num(l, R[i]));
  const view = t('div'), go = t('button', { type: 'button', class: 'btn primary', text: 'Aplicar recorte', disabled: true });
  const planes = () => {
    const k = +side.value, m = mode.value;
    if (m === 'f') return polyPlanes(outline(shapeList()[+shapeSel.value]));
    if (m === 'r') { const [X, Y, W, H] = box.map(q => q.v); return W > 0 && H > 0 ? [[-1, 0, -X], [1, 0, X + W], [0, -1, -Y], [0, 1, Y + H]] : null; }
    const r = ang.v * Math.PI / 180, nx = m === 'v' ? 1 : m === 'h' ? 0 : Math.sin(r), ny = m === 'v' ? 0 : m === 'h' ? 1 : -Math.cos(r);
    const s = m === 'i' && (nx || ny) < 0 ? -1 : 1, a = -k * s * nx, b = -k * s * ny, c = a * (m === 'h' ? 0 : x.v) + b * (m === 'v' ? 0 : y.v);
    return Number.isFinite(c) ? [[a, b, c]] : null;
  };
  const targets = r => { const clip = mode.value === 'f' ? [...r.querySelectorAll(SHAPES)].filter(e => !e.closest('defs,clipPath,mask,symbol,marker,pattern'))[+shapeSel.value] : null; const all = [...r.querySelectorAll('path,polygon,polyline')].filter(e => e !== clip && !e.closest('defs,clipPath,mask,symbol,marker,pattern')); if (scope.value === 'all') return all; const i = [...root.querySelectorAll('path,polygon,polyline')].indexOf(selected()); return [r.querySelectorAll('path,polygon,polyline')[i]].filter(Boolean); };
  const run = r => { const pl = planes(); if (!pl) throw new Error('faltan valores'); return targets(r).filter(e => apply(e, pl)).length; };
  const show = () => {
    x.el.hidden = !'vi'.includes(mode.value); y.el.hidden = !'hi'.includes(mode.value); ang.el.hidden = mode.value !== 'i';
    side.hidden = 'rf'.includes(mode.value); shapeSel.hidden = mode.value !== 'f'; box.forEach(q => { q.el.hidden = mode.value !== 'r'; });
    go.disabled = true; view.replaceChildren();
  };
  const preview = () => {
    try {
      const copy = root.cloneNode(true), n = run(copy);
      if (!copy.getAttribute('viewBox')) copy.setAttribute('viewBox', vb.join(' '));
      copy.setAttribute('width', '100%'); copy.removeAttribute('height');
      view.replaceChildren(t('img', { alt: 'Vista previa del recorte', style: 'max-width:100%;border:1px dashed var(--line)', src: 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(copy)) }), t('p', { class: 'help', text: n ? 'Vista previa: cambiarán ' + n + ' elementos.' : 'El corte no toca nada.' }));
      go.disabled = !n;
    } catch (e) { view.replaceChildren(t('p', { class: 'alert err', text: 'No se pudo calcular: ' + e.message })); }
  };
  go.onclick = () => { const n = run(root); done(); flash('ok', 'Recorte aplicado a ' + n + ' elementos. Puedes deshacerlo.'); };
  const el = t('details', { class: 'more-info' }, t('summary', { text: 'Recortar con líneas' }), mode, shapeSel, side, scope, x.el, y.el, ang.el, box.map(q => q.el), t('button', { type: 'button', class: 'btn', text: 'Vista previa', onclick: preview }), go, view);
  el.addEventListener('input', show); el.addEventListener('change', show); show();
  return el;
}
window.__svgCut = { cut, panel, matrix, polyPlanes };
})();
