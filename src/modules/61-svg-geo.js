/* Geometría SVG: leer y escribir el atributo «d», limpiar nodos (micro-escalones, puntos colineales, redondeo,
   curvas dentadas) y optimizar el código (estilos → atributos, rectángulos, comandos compactos, datos sobrantes).
   Todo es local y puro: no toca la red ni el DOM salvo en optimize(), que recibe un documento ya leído. */
(() => {
  'use strict';
  const ARGC = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
  const NUMRE = /[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/y;

  /* ---------- leer «d»: devuelve segmentos absolutos {c:'M'|'L'|'C'|'Q'|'A'|'Z', p:[…]} ---------- */
  function parsePath(d) {
    const n = d.length; let i = 0, cmd = '', first = true; const raw = [];
    const ws = () => { while (i < n && /[\s,]/.test(d[i])) i++; };
    const num = flag => {
      ws();
      if (flag) { const c = d[i]; if (c === '0' || c === '1') { i++; return +c; } throw new Error('bandera de arco inválida en la posición ' + i); }
      NUMRE.lastIndex = i; const m = NUMRE.exec(d); if (!m) throw new Error('se esperaba un número en la posición ' + i);
      i = NUMRE.lastIndex; return parseFloat(m[0]);
    };
    for (;;) {
      ws(); if (i >= n) break;
      if (/[a-zA-Z]/.test(d[i])) {
        cmd = d[i++]; const U = cmd.toUpperCase();
        if (!(U in ARGC)) throw new Error('comando «' + cmd + '» desconocido');
        if (first && U !== 'M') throw new Error('el trazado debe empezar con M');
        first = false;
        if (U === 'Z') { raw.push({ c: cmd, a: [] }); continue; }
      } else if (!cmd || cmd === 'z' || cmd === 'Z') throw new Error('número inesperado en la posición ' + i);
      const U = cmd.toUpperCase(), a = [];
      for (let j = 0; j < ARGC[U]; j++) a.push(num(U === 'A' && (j === 3 || j === 4)));
      raw.push({ c: cmd, a });
      if (cmd === 'M') cmd = 'L'; else if (cmd === 'm') cmd = 'l';
    }
    /* a absolutos */
    const out = []; let x = 0, y = 0, sx = 0, sy = 0, lc = null, lq = null;
    for (const { c, a } of raw) {
      const rel = c === c.toLowerCase(), U = c.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
      let p, k = U;
      if (U === 'M') { p = [a[0] + ox, a[1] + oy]; x = p[0]; y = p[1]; sx = x; sy = y; lc = lq = null; }
      else if (U === 'L') { p = [a[0] + ox, a[1] + oy]; x = p[0]; y = p[1]; lc = lq = null; }
      else if (U === 'H') { k = 'L'; p = [a[0] + ox, y]; x = p[0]; lc = lq = null; }
      else if (U === 'V') { k = 'L'; p = [x, a[0] + oy]; y = p[1]; lc = lq = null; }
      else if (U === 'C') { p = [a[0] + ox, a[1] + oy, a[2] + ox, a[3] + oy, a[4] + ox, a[5] + oy]; lc = [p[2], p[3]]; lq = null; x = p[4]; y = p[5]; }
      else if (U === 'S') { k = 'C'; const c1 = lc ? [2 * x - lc[0], 2 * y - lc[1]] : [x, y]; p = [c1[0], c1[1], a[0] + ox, a[1] + oy, a[2] + ox, a[3] + oy]; lc = [p[2], p[3]]; lq = null; x = p[4]; y = p[5]; }
      else if (U === 'Q') { p = [a[0] + ox, a[1] + oy, a[2] + ox, a[3] + oy]; lq = [p[0], p[1]]; lc = null; x = p[2]; y = p[3]; }
      else if (U === 'T') { k = 'Q'; const c1 = lq ? [2 * x - lq[0], 2 * y - lq[1]] : [x, y]; p = [c1[0], c1[1], a[0] + ox, a[1] + oy]; lq = [p[0], p[1]]; lc = null; x = p[2]; y = p[3]; }
      else if (U === 'A') { p = [a[0], a[1], a[2], a[3], a[4], a[5] + ox, a[6] + oy]; x = p[5]; y = p[6]; lc = lq = null; }
      else { p = []; x = sx; y = sy; lc = lq = null; }
      out.push({ c: k, p });
    }
    return out;
  }

  /* ---------- escribir «d» ---------- */
  function fnum(v, prec) {
    let s = (+v.toFixed(prec)).toString();
    if (/e/i.test(s)) s = (+v.toFixed(prec)).toFixed(prec).replace(/\.?0+$/, '');
    if (s === '-0' || s === '') s = '0';
    return s.replace(/^(-?)0\./, '$1.');
  }
  const join = toks => { let s = ''; for (const t of toks) { if (!s) s = t; else if (t[0] === '-' || (t[0] === '.' && /\./.test(s.slice(s.search(/[\d.]*$/))))) s += t; else s += ' ' + t; } return s; };
  const endOf = s => s.c === 'A' ? [s.p[5], s.p[6]] : s.p.length ? [s.p[s.p.length - 2], s.p[s.p.length - 1]] : null;

  function stringify(segs, o = {}) {
    const prec = o.prec == null ? 3 : o.prec, compact = !!o.compact; const parts = []; let prevLetter = '';
    if (!compact) {
      return segs.map(s => s.c === 'Z' ? 'Z' : s.c + ' ' + s.p.map((v, i) => s.c === 'A' && i >= 2 && i <= 4 ? v : fnum(v, prec)).join(' ')).join(' ');
    }
    let cx = 0, cy = 0, sx = 0, sy = 0;
    const R = v => +v.toFixed(prec);
    for (const s of segs) {
      if (s.c === 'Z') { parts.push('z'); prevLetter = 'z'; cx = sx; cy = sy; continue; }
      const P = s.p.slice(); for (let i = 0; i < P.length; i++) if (!(s.c === 'A' && i >= 2 && i <= 4)) P[i] = R(P[i]);
      const ex = endOf({ c: s.c, p: P })[0], ey = endOf({ c: s.c, p: P })[1];
      let absL = '', absT = [], relL = '', relT = [];
      if (s.c === 'M') { absL = 'M'; absT = [P[0], P[1]]; relL = 'm'; relT = [P[0] - cx, P[1] - cy]; }
      else if (s.c === 'L') {
        if (P[1] === cy && parts.length) { absL = 'H'; absT = [P[0]]; relL = 'h'; relT = [P[0] - cx]; }
        else if (P[0] === cx && parts.length) { absL = 'V'; absT = [P[1]]; relL = 'v'; relT = [P[1] - cy]; }
        else { absL = 'L'; absT = [P[0], P[1]]; relL = 'l'; relT = [P[0] - cx, P[1] - cy]; }
      } else if (s.c === 'C') { absL = 'C'; absT = P; relL = 'c'; relT = P.map((v, i) => v - (i % 2 ? cy : cx)); }
      else if (s.c === 'Q') { absL = 'Q'; absT = P; relL = 'q'; relT = P.map((v, i) => v - (i % 2 ? cy : cx)); }
      else { absL = 'A'; absT = P; relL = 'a'; relT = [P[0], P[1], P[2], P[3], P[4], P[5] - cx, P[6] - cy]; }
      const tok = (L, T) => { const t = T.map((v, i) => (s.c === 'A' && i >= 2 && i <= 4) ? String(v) : fnum(v, prec)); return { L, t, str: (prevLetter === L ? '' : L) + join(t) }; };
      const a = tok(absL, absT), r = tok(relL, relT);
      const use = s.c === 'M' && !parts.length ? a : (r.str.length < a.str.length ? r : a);
      parts.push(use.str); prevLetter = use.L; cx = ex; cy = ey;
      if (s.c === 'M') { sx = ex; sy = ey; }
    }
    /* unir: la letra y el primer número van pegados; un número que empieza por «-» o «.» no necesita espacio */
    let out = '';
    for (const p of parts) { if (!out) out = p; else if (/^[a-zA-Z]/.test(p) || /^[-]/.test(p)) out += p; else if (p[0] === '.' && /\.\d*$/.test(out)) out += p; else out += ' ' + p; }
    return out;
  }

  /* ---------- subtrazados y nodos ---------- */
  function split(segs) {
    const subs = []; let cur = null;
    for (const s of segs) { if (s.c === 'M') { cur = [s]; subs.push(cur); } else { if (!cur) { cur = [{ c: 'M', p: [0, 0] }]; subs.push(cur); } cur.push(s); } }
    return subs;
  }
  const nodeCount = segs => segs.reduce((n, s) => n + (s.c === 'Z' ? 0 : 1), 0);
  const nodesOf = segs => { const out = []; segs.forEach((s, i) => { if (s.c !== 'Z') { const e = endOf(s); out.push({ seg: i, x: e[0], y: e[1] }); } }); return out; };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const same = (a, b, e = 1e-9) => Math.abs(a[0] - b[0]) <= e && Math.abs(a[1] - b[1]) <= e;

  /* intersección de las rectas (a→b) y (c→d); null si son casi paralelas */
  function cross(a, b, c, d) {
    const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], den = r[0] * s[1] - r[1] * s[0];
    if (Math.abs(den) < 1e-9 * (Math.hypot(...r) * Math.hypot(...s) || 1)) return null;
    const u = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den; return [a[0] + u * r[0], a[1] + u * r[1]];
  }

  /* Un polígono (anillo de vértices) o una polilínea. lockA/lockB: los extremos que no se pueden mover (siguen en una curva). */
  function cleanPoly(V, closed, o, lockA, lockB) {
    let P = V.map(p => p.slice());
    const dedupe = () => { const r = []; for (const p of P) if (!r.length || !same(p, r[r.length - 1], 1e-9)) r.push(p); if (closed && r.length > 1 && same(r[0], r[r.length - 1], 1e-9)) r.pop(); P = r; };
    dedupe();
    const locked = i => (!closed && ((i === 0 && lockA) || (i === P.length - 1 && lockB)));
    /* 1) micro-escalones: los vértices unidos por aristas cortas se funden en uno solo (esquina de 90° limpia) */
    if (o.merge > 0 && P.length > 3) {
      const th = o.merge, N = () => P.length;
      for (let pass = 0; pass < 4; pass++) {
        const n = N(); if (n < 4) break;
        const edge = i => dist(P[i], P[(i + 1) % n]);                                   // arista i: de i a i+1
        const cnt = closed ? n : n - 1, short = Array.from({ length: cnt }, (_, i) => edge(i) <= th);
        if (short.every(Boolean)) break;
        let start = 0; if (closed) { while (short[start]) start++; start = (start + 1) % cnt; while (!short[start] && start !== 0) start = (start + 1) % cnt; if (!short[start]) break; }
        /* recorrer las rachas de aristas cortas */
        const marks = [], seen = new Set(); let changed = false;
        for (let k = 0; k < cnt; k++) {
          const i = (start + k) % cnt; if (!short[i] || seen.has(i)) continue;
          let a = i; if (closed) { while (short[(a - 1 + cnt) % cnt] && !seen.has((a - 1 + cnt) % cnt) && (a - 1 + cnt) % cnt !== i) a = (a - 1 + cnt) % cnt; }
          const run = []; let j = a; while (short[j] && !seen.has(j)) { seen.add(j); run.push(j); j = (j + 1) % cnt; if (!closed && j >= cnt) break; }
          if (run.length) marks.push(run);
        }
        const out = P.map(p => p.slice()), drop = new Set();
        for (const run of marks) {
          if (run.length > 4) continue;                                                // racha larga = curva dentada: la trata «suavizar»
          const vs = [run[0]]; for (const e of run) vs.push((e + 1) % n);
          const iPrev = (vs[0] - 1 + n) % n, iNext = (vs[vs.length - 1] + 1) % n;
          if (!closed && (vs[0] === 0 || vs[vs.length - 1] === n - 1)) continue;
          if (vs.some(locked)) continue;
          if (vs.includes(iPrev) || vs.includes(iNext)) continue;
          const cen = vs.reduce((c, v) => [c[0] + P[v][0] / vs.length, c[1] + P[v][1] / vs.length], [0, 0]);
          let nv = cross(P[iPrev], P[vs[0]], P[vs[vs.length - 1]], P[iNext]);
          if (!nv || dist(nv, cen) > th * 2.5) nv = cen;
          out[vs[0]] = nv; for (let q = 1; q < vs.length; q++) drop.add(vs[q]); changed = true;
        }
        P = out.filter((_, i) => !drop.has(i)); dedupe(); if (!changed) break;
      }
    }
    /* 2) puntos colineales */
    if (o.collinear !== false) {
      const eps = o.eps == null ? 0.02 : o.eps;
      for (let again = true, guard = 0; again && guard < 50; guard++) {
        again = false;
        for (let i = 0; i < P.length && P.length > (closed ? 3 : 2); i++) {
          if (locked(i) || (!closed && (i === 0 || i === P.length - 1))) continue;
          const a = P[(i - 1 + P.length) % P.length], b = P[(i + 1) % P.length], p = P[i], L = dist(a, b);
          if (L < 1e-12) continue;
          const dd = Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L, t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (L * L);
          if (dd <= eps && t > -1e-9 && t < 1 + 1e-9) { P.splice(i, 1); i--; again = true; }
        }
      }
    }
    return P;
  }

  /* ---------- Ramer–Douglas–Peucker + ajuste con curvas Bézier ---------- */
  function rdp(pts, tol) {
    const n = pts.length; if (n < 3) return pts.slice();
    const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [[0, n - 1]];
    while (st.length) {
      const [a, b] = st.pop(); let md = -1, mi = -1; const A = pts[a], B = pts[b], L = dist(A, B);
      for (let i = a + 1; i < b; i++) {
        const d = L < 1e-12 ? dist(pts[i], A) : Math.abs((B[0] - A[0]) * (pts[i][1] - A[1]) - (B[1] - A[1]) * (pts[i][0] - A[0])) / L;
        if (d > md) { md = d; mi = i; }
      }
      if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
  /* de una polilínea (ya simplificada) a segmentos L/C: las esquinas se conservan, lo demás se suaviza */
  function fitCurve(Q, closedLoop) {
    const n = Q.length, out = [];
    if (n < 2) return out;
    const unit = (a, b) => { const l = dist(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    const at = i => Q[closedLoop ? (i + n - 1) % (n - 1) : i];
    const m = closedLoop ? n - 1 : n;
    const tan = [], corner = [];
    for (let i = 0; i < n; i++) {
      const ends = !closedLoop && (i === 0 || i === n - 1);
      if (ends) { tan.push(null); corner.push(true); continue; }
      const p = at(i - 1), c = Q[i], q = at(i + 1), u = unit(p, c), v = unit(c, q), cs = u[0] * v[0] + u[1] * v[1];
      const sharp = cs < Math.cos(40 * Math.PI / 180);
      corner.push(sharp); tan.push(sharp ? null : unit(p, q));
    }
    for (let i = 0; i < n - 1; i++) {
      const a = Q[i], b = Q[i + 1], L = dist(a, b) / 3;
      const ta = corner[i] ? null : tan[i], tb = corner[i + 1] ? null : tan[i + 1];
      if (!ta && !tb) { out.push({ c: 'L', p: [b[0], b[1]] }); continue; }
      const da = ta || unit(a, b), db = tb || unit(a, b);
      out.push({ c: 'C', p: [a[0] + da[0] * L, a[1] + da[1] * L, b[0] - db[0] * L, b[1] - db[1] * L, b[0], b[1]] });
    }
    return out;
  }

  /* ---------- limpiar los segmentos de un trazado ---------- */
  function cleanSegs(segs, o = {}) {
    o = Object.assign({ merge: 1.5, collinear: true, snap: false, smooth: false, tol: 1, maxStep: 3 }, o);
    const before = nodeCount(segs), out = [];
    for (const sub of split(segs)) {
      const closed = sub[sub.length - 1].c === 'Z', body = closed ? sub.slice(0, -1) : sub;
      /* dividir en tandas de L consecutivos; lo demás (curvas, arcos) se deja tal cual */
      const res = [body[0]]; let pos = endOf(body[0]);
      const allL = body.slice(1).every(s => s.c === 'L');
      if (allL && body.length > 2) {
        let V = [pos].concat(body.slice(1).map(s => s.p));
        const isRing = closed || same(V[0], V[V.length - 1], 1e-9);
        let ring = isRing; if (isRing && same(V[0], V[V.length - 1], 1e-9)) V = V.slice(0, -1);
        let P = cleanPoly(V, ring, o, false, false);
        let segsOut = null;
        if (o.smooth) segsOut = smoothRun(V.filter((q, k) => !k || !same(q, V[k - 1])), ring, o) || smoothRun(P, ring, o);
        if (o.snap) { P = P.map(p => [Math.round(p[0]), Math.round(p[1])]); P = cleanPoly(P, ring, Object.assign({}, o, { merge: 0 }), false, false); }
        if (segsOut && !o.snap) { res.splice(0, 1, { c: 'M', p: segsOut.start }); res.push(...segsOut.list); if (closed || ring) res.push({ c: 'Z', p: [] }); out.push(...res); continue; }
        if (P.length < (ring ? 3 : 2)) { out.push(...sub); continue; }
        out.push({ c: 'M', p: P[0] }); for (let k = 1; k < P.length; k++) out.push({ c: 'L', p: P[k] }); if (ring) out.push({ c: 'Z', p: [] }); continue;
      }
      /* mezcla de curvas y rectas: se limpian solo las tandas de rectas de más de 2 puntos */
      let k = 1; pos = endOf(body[0]); const acc = [body[0]];
      while (k < body.length) {
        if (body[k].c !== 'L') { acc.push(body[k]); pos = endOf(body[k]); k++; continue; }
        let j = k; while (j < body.length && body[j].c === 'L') j++;
        const V = [pos].concat(body.slice(k, j).map(s => s.p)), lockB = j < body.length;
        let P = V.length > 2 ? cleanPoly(V, false, o, true, lockB) : V;
        if (o.snap) P = P.map((p, q) => (q === 0 || (q === P.length - 1 && lockB)) ? p : [Math.round(p[0]), Math.round(p[1])]);
        for (let q = 1; q < P.length; q++) acc.push({ c: 'L', p: P[q] });
        pos = V[V.length - 1]; k = j;
      }
      if (o.snap) for (const s of acc) s.p = s.c === 'A' ? s.p.map((v, q) => q >= 5 ? Math.round(v) : v) : s.p.map(Math.round);
      out.push(...acc); if (closed) out.push({ c: 'Z', p: [] });
    }
    if (o.snap) for (const s of out) if (s.c === 'C' || s.c === 'Q' || s.c === 'M' || s.c === 'L') s.p = s.p.map(Math.round);
    return { segs: out, before, after: nodeCount(out) };
  }

  /* zonas dentadas (aristas ≤ maxStep) → RDP + curvas; las aristas largas se quedan rectas */
  function smoothRun(P, ring, o) {
    const n = P.length; if (n < 4) return null;
    const th = o.maxStep, tol = o.tol, cnt = ring ? n : n - 1, short = Array.from({ length: cnt }, (_, i) => dist(P[i], P[(i + 1) % n]) <= th);
    const nShort = short.filter(Boolean).length; if (nShort < 6) return null;
    /* arrancar en el comienzo de una arista larga para no partir una zona dentada */
    let s0 = 0; if (ring && !short.every(Boolean)) { while (!(short[(s0 - 1 + cnt) % cnt] === false && short[s0] === true)) { s0 = (s0 + 1) % cnt; if (s0 === 0) break; } }
    const V = ring ? Array.from({ length: n + 1 }, (_, i) => P[(s0 + i) % n]) : P.slice(), E = V.length - 1;
    const sh = Array.from({ length: E }, (_, i) => dist(V[i], V[i + 1]) <= th);
    const list = []; let i = 0;
    const allShort = sh.every(Boolean);
    while (i < E) {
      if (!sh[i]) { list.push({ c: 'L', p: V[i + 1].slice() }); i++; continue; }
      let j = i; while (j < E && sh[j]) j++;
      const run = V.slice(i, j + 1), closedLoop = allShort && ring && same(run[0], run[run.length - 1], 1e-9);
      list.push(...fitCurve(rdp(run, tol), closedLoop)); i = j;
    }
    return { start: V[0].slice(), list };
  }

  /* detector: ¿hay tantas aristas de ≈1 unidad que parece una curva pixelada? */
  function analyze(segs) {
    let nL = 0, short = 0, cur = null, run = 0, maxRun = 0;
    for (const sub of split(segs)) {
      let p = endOf(sub[0]);
      for (const s of sub.slice(1)) {
        if (s.c === 'Z') { continue; }
        const e = endOf(s);
        if (s.c === 'L') { nL++; if (dist(p, e) <= 2.5) { short++; run++; maxRun = Math.max(maxRun, run); } else run = 0; } else run = 0;
        p = e;
      }
      run = 0;
    }
    const nodes = nodeCount(segs);
    return { nodes, nL, short, maxRun, jagged: short >= 12 && short / Math.max(1, nodes) >= 0.4 };
  }

  /* ---------- polygon / polyline ---------- */
  function parsePoints(str) {
    const v = (str.match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || []).map(Number); const out = [];
    for (let i = 0; i + 1 < v.length; i += 2) out.push([v[i], v[i + 1]]);
    return out;
  }
  const pointsToSegs = (pts, closed) => pts.map((p, i) => ({ c: i ? 'L' : 'M', p: p.slice() })).concat(closed ? [{ c: 'Z', p: [] }] : []);
  const segsToPoints = (segs, prec = 3) => segs.filter(s => s.c !== 'Z').map(s => fnum(s.p[0], prec) + ',' + fnum(s.p[1], prec)).join(' ');

  /* ¿es un rectángulo con los lados paralelos a los ejes? → {x,y,width,height} */
  function asRect(segs) {
    if (!segs.length || segs[0].c !== 'M' || segs[segs.length - 1].c !== 'Z') return null;
    const body = segs.slice(0, -1); if (body.some((s, i) => i && s.c !== 'L') || body.some((s, i) => i && false)) return null;
    let V = body.map(s => s.p); if (V.length === 5 && same(V[0], V[4], 1e-9)) V = V.slice(0, 4);
    if (V.length !== 4 || segs.filter(s => s.c === 'M').length !== 1) return null;
    const ok = (a, b) => Math.abs(a - b) < 1e-9;
    const hv = (ok(V[0][1], V[1][1]) && ok(V[1][0], V[2][0]) && ok(V[2][1], V[3][1]) && ok(V[3][0], V[0][0])) || (ok(V[0][0], V[1][0]) && ok(V[1][1], V[2][1]) && ok(V[2][0], V[3][0]) && ok(V[3][1], V[0][1]));
    if (!hv) return null;
    const xs = V.map(p => p[0]), ys = V.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
    return w > 0 && h > 0 ? { x, y, width: w, height: h } : null;
  }

  /* ---------- optimizador del documento ---------- */
  const SVGNS = 'http://www.w3.org/2000/svg', XLINK = 'http://www.w3.org/1999/xlink';
  const PRES = new Set('fill stroke stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset stroke-opacity fill-opacity fill-rule clip-rule opacity display visibility font-family font-size font-weight font-style text-anchor letter-spacing stop-color stop-opacity clip-path mask filter color mix-blend-mode isolation shape-rendering text-rendering'.split(' '));
  const NUMATTR = new Set(['x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2']);
  const isSvg = e => e.nodeType === 1 && e.namespaceURI === SVGNS;

  function inlineStyles(doc, log) {
    const root = doc.documentElement, styles = [...root.getElementsByTagNameNS(SVGNS, 'style')].filter(s => !s.getAttribute('type') || /css/i.test(s.getAttribute('type')));
    if (!styles.length) return;
    const all = [root, ...root.getElementsByTagName('*')].filter(isSvg);
    for (const st of styles) {
      const css = (st.textContent || '').replace(/\/\*[\s\S]*?\*\//g, '');
      if (/@|!important/i.test(css)) { log.push('Dejé un bloque <style> con reglas especiales (@media, !important…): no se puede pasar a atributos sin cambiar el dibujo.'); continue; }
      const rules = []; let ok = true;
      css.replace(/([^{}]+)\{([^{}]*)\}/g, (m, sel, body) => {
        const decl = []; for (const d of body.split(';')) { const k = d.indexOf(':'); if (k < 0) { if (d.trim()) ok = false; continue; } const prop = d.slice(0, k).trim().toLowerCase(), val = d.slice(k + 1).trim(); if (!PRES.has(prop)) ok = false; decl.push([prop, val]); }
        for (const s of sel.split(',')) { const q = s.trim(); if (!/^(?:[a-zA-Z][\w-]*)?(?:[.#][\w-]+)*$/.test(q) || !q) { ok = false; continue; } rules.push({ q, decl, order: rules.length }); }
        return m;
      });
      if (!ok || !rules.length) { if (css.trim()) log.push('Dejé un bloque <style> con selectores complejos: no se puede pasar a atributos sin cambiar el dibujo.'); continue; }
      const matchOf = (el, q) => { const m = /^([a-zA-Z][\w-]*)?((?:[.#][\w-]+)*)$/.exec(q); if (m[1] && el.localName !== m[1]) return false; const cls = (el.getAttribute('class') || '').split(/\s+/); for (const x of m[2].match(/[.#][\w-]+/g) || []) { if (x[0] === '.' ? !cls.includes(x.slice(1)) : el.getAttribute('id') !== x.slice(1)) return false; } return true; };
      const spec = q => { const m = /^([a-zA-Z][\w-]*)?((?:[.#][\w-]+)*)$/.exec(q); return (((q.match(/#/g) || []).length) * 10000) + (((q.match(/\./g) || []).length) * 100) + (m[1] ? 1 : 0); };
      const used = new Set(); let applied = 0;
      for (const el of all) {
        if (el === st) continue;
        const hits = rules.filter(r => matchOf(el, r.q)); if (!hits.length) continue;
        hits.sort((a, b) => spec(a.q) - spec(b.q) || a.order - b.order);
        const val = new Map(); for (const h of hits) for (const [k, v] of h.decl) val.set(k, v);
        for (const [k, v] of val) el.setAttribute(k, v);
        for (const h of hits) for (const x of h.q.match(/\.[\w-]+/g) || []) used.add(x.slice(1));
        applied++;
      }
      for (const el of all) { const c = el.getAttribute('class'); if (c == null) continue; const keep = c.split(/\s+/).filter(x => x && !used.has(x)); if (keep.length) el.setAttribute('class', keep.join(' ')); else el.removeAttribute('class'); }
      const par = st.parentNode; st.remove(); log.push('Estilos internos pasados a atributos (' + applied + ' elementos) y <style> eliminado');
      if (par && par.localName === 'defs' && !par.children.length && !par.textContent.trim()) par.remove();
    }
    /* style="fill:#000;stroke:red" sencillo → atributos */
    let moved = 0;
    for (const el of [root, ...root.getElementsByTagName('*')].filter(isSvg)) {
      const s = el.getAttribute('style'); if (!s) continue;
      const keep = []; for (const d of s.split(';')) { const k = d.indexOf(':'); if (k < 0) continue; const prop = d.slice(0, k).trim().toLowerCase(), val = d.slice(k + 1).trim(); if (PRES.has(prop) && !/!important/i.test(val)) { el.setAttribute(prop, val); moved++; } else keep.push(prop + ':' + val); }
      if (keep.length) el.setAttribute('style', keep.join(';')); else el.removeAttribute('style');
    }
    if (moved) log.push('Atributos style="…" pasados a atributos directos (' + moved + ')');
  }

  function simplifyRects(doc, log) {
    let n = 0;
    for (const p of [...doc.documentElement.getElementsByTagNameNS(SVGNS, 'path')]) {
      if (p.hasAttribute('pathLength') || p.hasAttribute('marker-start') || p.hasAttribute('marker-end') || p.hasAttribute('marker-mid')) continue;
      let segs; try { segs = parsePath(p.getAttribute('d') || ''); } catch (_) { continue; }
      const r = asRect(segs); if (!r) continue;
      const rect = doc.createElementNS(SVGNS, 'rect');
      for (const a of [...p.attributes]) if (a.name !== 'd' && a.name !== 'fill-rule' && a.name !== 'clip-rule') rect.setAttributeNS(a.namespaceURI, a.name, a.value);
      const f = v => fnum(v, 4); rect.setAttribute('x', f(r.x)); rect.setAttribute('y', f(r.y)); rect.setAttribute('width', f(r.width)); rect.setAttribute('height', f(r.height));
      for (const k of ['x', 'y']) if (rect.getAttribute(k) === '0') rect.removeAttribute(k);
      p.replaceWith(rect); n++;
    }
    if (n) log.push('Trazados rectangulares cambiados por <rect> (' + n + ')');
  }

  function compactCoords(doc, prec, log) {
    let paths = 0, saved = 0;
    const root = doc.documentElement;
    for (const el of [root, ...root.getElementsByTagName('*')].filter(isSvg)) {
      if (el.localName === 'path' && el.hasAttribute('d')) {
        const d = el.getAttribute('d'); let segs; try { segs = parsePath(d); } catch (_) { continue; }
        const out = stringify(segs, { prec, compact: true });
        if (out.length < d.length || /\s{2,}|\n/.test(d)) { saved += Math.max(0, d.length - out.length); el.setAttribute('d', out); paths++; }
      } else if ((el.localName === 'polygon' || el.localName === 'polyline') && el.hasAttribute('points')) {
        const s = el.getAttribute('points'), out = segsToPoints(pointsToSegs(parsePoints(s), false), prec); if (out.length <= s.length) { el.setAttribute('points', out); paths++; }
      }
      for (const a of NUMATTR) { const v = el.getAttribute(a); if (v != null && /^-?\d*\.\d+$/.test(v) && v.split('.')[1].length > prec) el.setAttribute(a, fnum(parseFloat(v), prec)); }
    }
    if (paths) log.push('Comandos compactados y decimales limitados a ' + prec + ' (' + paths + ' trazados' + (saved ? ', unos ' + saved.toLocaleString('es') + ' caracteres menos' : '') + ')');
  }

  function purge(doc, log, o) {
    const root = doc.documentElement, els = [root, ...root.getElementsByTagName('*')].filter(isSvg); let n = 0;
    const text = els.map(e => [...e.attributes].map(a => a.value).join(' ') + ' ' + (e.localName === 'style' ? e.textContent : '')).join(' ');
    const refs = new Set(); text.replace(/#([^\s)"',;#]+)/g, (m, id) => { refs.add(id); return m; });
    for (const el of els) {
      const rm = name => { if (el.hasAttribute(name)) { el.removeAttribute(name); n++; } };
      if (el === root) {
        rm('version'); rm('baseProfile'); rm('xml:space'); rm('enable-background');
        for (const a of ['x', 'y']) if (/^0(px)?$/.test(root.getAttribute(a) || '')) rm(a);
      }
      rm('xml:space'); rm('enable-background'); rm('data-name');
      const id = el.getAttribute('id'); if (id != null && !refs.has(id) && o.ids !== false) rm('id');
      const c = el.getAttribute('class'); if (c != null && /(^|\s)(sc-|css-|svelte-|jsx-|emotion-)/.test(c)) { const k = c.split(/\s+/).filter(x => x && !/^(sc-|css-|svelte-|jsx-|emotion-)/.test(x)); if (k.length) el.setAttribute('class', k.join(' ')); else el.removeAttribute('class'); n++; }
    }
    /* espacios de nombres sin usar */
    const used = new Set(); for (const el of els) { used.add(el.prefix || ''); for (const a of el.attributes) if (a.prefix) used.add(a.prefix); }
    for (const a of [...root.attributes]) if (a.prefix === 'xmlns' && !used.has(a.localName) && a.localName !== 'xml' && a.value !== 'http://www.w3.org/2000/svg') { root.removeAttributeNode(a); n++; }
    if (n) log.push('Datos sobrantes quitados (versión, id sin usar, x/y, xml:space, clases autogeneradas, xmlns sin uso…): ' + n);
  }

  function optimize(doc, o = {}) {
    const log = [];
    if (o.styles !== false) inlineStyles(doc, log);
    if (o.rects !== false) simplifyRects(doc, log);
    if (o.compact !== false) compactCoords(doc, o.prec == null ? 2 : o.prec, log);
    if (o.purge !== false) purge(doc, log, o);
    return log;
  }

  /* corrige el xmlns que falta en la raíz (los navegadores no dibujan un <svg> sin él) */
  function fixXmlns(text) {
    return text.replace(/<svg\b([^>]*)>/i, (m, attrs) => /\sxmlns\s*=/.test(' ' + attrs) ? m : '<svg xmlns="http://www.w3.org/2000/svg"' + (attrs.startsWith(' ') || !attrs ? attrs : ' ' + attrs) + '>');
  }


  /* posición (línea) de cada etiqueta de apertura, en el mismo orden que los elementos del documento */
  function scanTags(text) {
    const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^>\[]|\[[\s\S]*?\])*>|<(\/?)([A-Za-z_][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
    const out = []; let line = 1, last = 0, m;
    while ((m = re.exec(text))) {
      for (let i = text.indexOf('\n', last); i !== -1 && i < m.index; i = text.indexOf('\n', i + 1)) line++;
      last = m.index;
      if (m[2] === undefined || m[1]) continue;
      let l2 = line; const body = m[0]; for (let i = body.indexOf('\n'); i !== -1; i = body.indexOf('\n', i + 1)) l2++;
      out.push({ name: m[2], line, end: l2, pos: m.index });
    }
    return out;
  }

  /* ---------- tramos: recto ↔ curvo, arcos, mover nodos, enderezar ---------- */
  const lerp2 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  /* el punto donde empieza el tramo k (después de una Z, el trazo vuelve al inicio del subtrazado) */
  function pointBefore(segs, k) {
    if (k <= 0) return null; const s = segs[k - 1];
    if (s.c !== 'Z') return endOf(s);
    let j = k - 1; while (j > 0 && segs[j].c !== 'M') j--; return segs[j].c === 'M' ? endOf(segs[j]) : null;
  }
  const startOfSub = (segs, k) => { let j = k; while (j > 0 && segs[j].c !== 'M') j--; return segs[j].c === 'M' ? endOf(segs[j]) : null; };
  /* una recta a→b dibujada como cúbica: manejadores a 1/3 y 2/3, así que la forma NO cambia */
  const lineAsCubic = (a, b) => ({ c: 'C', p: [...lerp2(a, b, 1 / 3), ...lerp2(a, b, 2 / 3), b[0], b[1]] });
  const quadAsCubic = (a, s) => { const q = [s.p[0], s.p[1]], e = [s.p[2], s.p[3]]; return { c: 'C', p: [a[0] + 2 / 3 * (q[0] - a[0]), a[1] + 2 / 3 * (q[1] - a[1]), e[0] + 2 / 3 * (q[0] - e[0]), e[1] + 2 / 3 * (q[1] - e[1]), e[0], e[1]] }; };
  /* arco elíptico (A) → una o más cúbicas (como máximo una por cuarto de vuelta); algoritmo del apéndice F.6 de la especificación SVG */
  function arcToCubics(p0, A) {
    let [rx, ry, phi, fa, fs, x, y] = A.p; rx = Math.abs(rx); ry = Math.abs(ry); const [x0, y0] = p0;
    if (!rx || !ry || (x0 === x && y0 === y)) return [lineAsCubic(p0, [x, y])];
    const ph = phi * Math.PI / 180, cs = Math.cos(ph), sn = Math.sin(ph), dx = (x0 - x) / 2, dy = (y0 - y) / 2, x1 = cs * dx + sn * dy, y1 = -sn * dx + cs * dy;
    const lam = x1 * x1 / (rx * rx) + y1 * y1 / (ry * ry); if (lam > 1) { const k = Math.sqrt(lam); rx *= k; ry *= k; }
    const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1, den = rx * rx * y1 * y1 + ry * ry * x1 * x1, co = (fa === fs ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
    const cxp = co * rx * y1 / ry, cyp = -co * ry * x1 / rx, cx = cs * cxp - sn * cyp + (x0 + x) / 2, cy = sn * cxp + cs * cyp + (y0 + y) / 2;
    const th1 = Math.atan2((y1 - cyp) / ry, (x1 - cxp) / rx), ux = (x1 - cxp) / rx, uy = (y1 - cyp) / ry, vx = (-x1 - cxp) / rx, vy = (-y1 - cyp) / ry;
    let dth = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    if (!fs && dth > 0) dth -= 2 * Math.PI; else if (fs && dth < 0) dth += 2 * Math.PI;
    const n = Math.max(1, Math.ceil(Math.abs(dth) / (Math.PI / 2) - 1e-9)), d = dth / n, kk = 4 / 3 * Math.tan(d / 4), out = [];
    const P = (u, v) => [cx + cs * rx * u - sn * ry * v, cy + sn * rx * u + cs * ry * v];
    for (let i = 0; i < n; i++) {
      const a1 = th1 + i * d, a2 = a1 + d, c1 = P(Math.cos(a1) - kk * Math.sin(a1), Math.sin(a1) + kk * Math.cos(a1)), c2 = P(Math.cos(a2) + kk * Math.sin(a2), Math.sin(a2) - kk * Math.cos(a2)), e = i === n - 1 ? [x, y] : P(Math.cos(a2), Math.sin(a2));
      out.push({ c: 'C', p: [...c1, ...c2, ...e] });
    }
    return out;
  }
  /* Convierte el tramo k en una curva cúbica editable (con manejadores). La forma no cambia.
     Devuelve cuántas posiciones se agregaron a la lista (0 si ya era cúbica o no se pudo). Un arco puede pasar a varias cúbicas;
     la recta de cierre (Z) pasa a ser una cúbica explícita hasta el inicio, justo antes de la Z. */
  function curveSeg(segs, k) {
    const s = segs[k]; if (!s || s.c === 'M' || s.c === 'C') return 0;
    if (s.c === 'Z') { const a = pointBefore(segs, k), b = startOfSub(segs, k); if (!a || !b || (a[0] === b[0] && a[1] === b[1])) return 0; segs.splice(k, 0, lineAsCubic(a, b)); return 1; }
    const a = pointBefore(segs, k); if (!a) return 0;
    if (s.c === 'L') { segs[k] = lineAsCubic(a, s.p); return 0; }
    if (s.c === 'Q') { segs[k] = quadAsCubic(a, s); return 0; }
    if (s.c === 'A') { const cs = arcToCubics(a, s); segs.splice(k, 1, ...cs); return cs.length - 1; }
    return 0;
  }
  /* curva → recta entre los mismos dos nodos */
  function straightSeg(segs, k) { const s = segs[k]; if (!s || (s.c !== 'C' && s.c !== 'Q' && s.c !== 'A')) return false; segs[k] = { c: 'L', p: endOf(s) }; return true; }
  /* mueve nodos (con sus manejadores); un nodo que coincide con el inicio/fin de su subtrazado arrastra a su gemelo */
  function moveNodes(segs, idxs, dx, dy) {
    const todo = new Set(idxs), sub = i => { let a = i; while (a > 0 && segs[a].c !== 'M') a--; let b = i; while (b + 1 < segs.length && segs[b + 1].c !== 'M') b++; return [a, b]; };
    for (const i of [...todo]) {
      const s0 = segs[i]; if (!s0 || s0.c === 'Z') continue; const orig = endOf(s0), [a, b] = sub(i), last = segs[b].c === 'Z' ? b - 1 : b;
      const eq = j => { const q = segs[j]; if (!q || q.c === 'Z') return false; const e = endOf(q); return Math.hypot(e[0] - orig[0], e[1] - orig[1]) < 1e-9; };
      if (i === a && last !== a && eq(last)) todo.add(last);
      if (i === last && last !== a && eq(a)) todo.add(a);
    }
    for (const j of todo) {
      const s = segs[j]; if (!s || s.c === 'Z') continue; const n = s.p.length; s.p[n - 2] += dx; s.p[n - 1] += dy; if (s.c === 'C') { s.p[2] += dx; s.p[3] += dy; }
      const nx = segs[j + 1]; if (nx && nx.c === 'C') { nx.p[0] += dx; nx.p[1] += dy; }
    }
  }
  /* ¿el tramo a→b es horizontal/vertical, casi, o diagonal? (tol en unidades del dibujo) */
  function lineKind(a, b, tol) {
    const dx = b[0] - a[0], dy = b[1] - a[1], ax = Math.abs(dx), ay = Math.abs(dy);
    if (ax < 1e-6 && ay < 1e-6) return { kind: 'punto', dx, dy };
    if (ay < 1e-6) return { kind: 'h', dx, dy }; if (ax < 1e-6) return { kind: 'v', dx, dy };
    if (ay <= tol && ay < ax / 3) return { kind: 'casi-h', dx, dy }; if (ax <= tol && ax < ay / 3) return { kind: 'casi-v', dx, dy };
    return { kind: 'd', dx, dy };
  }
  /* Endereza un trazado: los nodos unidos por rectas «casi» verticales (u horizontales) pasan a compartir exactamente la misma X (o Y),
     con el valor medio del grupo (o redondeado si snap). Devuelve cuántos nodos se movieron. */
  function straighten(segs, tol, snap) {
    const nodes = []; segs.forEach((s, i) => { if (s.c !== 'Z') nodes.push(i); });
    const mk = () => { const m = new Map(); nodes.forEach(i => m.set(i, i)); return m; };
    const UX = mk(), UY = mk(), find = (U, i) => { while (U.get(i) !== i) { U.set(i, U.get(U.get(i))); i = U.get(i); } return i; }, uni = (U, a, b) => { a = find(U, a); b = find(U, b); if (a !== b) U.set(b, a); };
    let prev = -1, first = -1;
    const link = (a, b) => {
      const A = endOf(segs[a]), B = endOf(segs[b]), dx = Math.abs(A[0] - B[0]), dy = Math.abs(A[1] - B[1]);
      if (dx > 1e-9 && dx <= tol && dy > Math.max(tol * 3, dx * 3)) uni(UX, a, b);
      if (dy > 1e-9 && dy <= tol && dx > Math.max(tol * 3, dy * 3)) uni(UY, a, b);
    };
    segs.forEach((s, i) => {
      if (s.c === 'M') { prev = first = i; return; }
      if (s.c === 'Z') { if (prev >= 0 && first >= 0 && prev !== first) link(prev, first); return; }
      if (s.c === 'L' && prev >= 0) link(prev, i);
      prev = i;
    });
    let moved = 0;
    for (const [U, axis] of [[UX, 0], [UY, 1]]) {
      const groups = new Map(); for (const i of nodes) { const r = find(U, i); (groups.get(r) || groups.set(r, []).get(r)).push(i); }
      for (const list of groups.values()) {
        if (list.length < 2) continue;
        let target = list.reduce((a, i) => a + endOf(segs[i])[axis], 0) / list.length; if (snap) target = Math.round(target);
        for (const i of list) { const d = target - endOf(segs[i])[axis]; if (Math.abs(d) < 1e-12) continue; moveNodes(segs, [i], axis ? 0 : d, axis ? d : 0); moved++; }
      }
    }
    return moved;
  }
  /* «suavizar» un nodo: sus dos manejadores quedan alineados con la dirección prev→siguiente (curva continua, sin pico) */
  function smoothNode(segs, i) {
    const s = segs[i], nx = segs[i + 1]; if (!s || s.c !== 'C' || !nx || nx.c !== 'C') return false;
    const N = endOf(s), a = pointBefore(segs, i), b = endOf(nx); if (!a || !b) return false;
    let dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy); if (L < 1e-9) return false; dx /= L; dy /= L;
    const li = Math.hypot(N[0] - a[0], N[1] - a[1]) / 3, lo = Math.hypot(b[0] - N[0], b[1] - N[1]) / 3;
    s.p[2] = N[0] - dx * li; s.p[3] = N[1] - dy * li; nx.p[0] = N[0] + dx * lo; nx.p[1] = N[1] + dy * lo; return true;
  }

  /* recorre un subtrazado abierto [M, …] al revés (mismo dibujo, otro sentido) */
  function reverseSub(list) {
    const P = list.map(q => endOf(q)), out = [{ c: 'M', p: P[P.length - 1].slice() }];
    for (let i = list.length - 1; i >= 1; i--) {
      const q = list[i], to = P[i - 1];
      if (q.c === 'L') out.push({ c: 'L', p: to.slice() }); else if (q.c === 'C') out.push({ c: 'C', p: [q.p[2], q.p[3], q.p[0], q.p[1], to[0], to[1]] });
      else if (q.c === 'Q') out.push({ c: 'Q', p: [q.p[0], q.p[1], to[0], to[1]] }); else if (q.c === 'A') out.push({ c: 'A', p: [q.p[0], q.p[1], q.p[2], q.p[3], q.p[4] ? 0 : 1, to[0], to[1]] });
    }
    return out;
  }
  window.__svgGeo = { scanTags, parsePath, stringify, split, nodesOf, nodeCount, cleanSegs, analyze, parsePoints, pointsToSegs, segsToPoints, asRect, optimize, fixXmlns, endOf, fnum, rdp, fitCurve, pointBefore, startOfSub, lineAsCubic, arcToCubics, curveSeg, straightSeg, moveNodes, lineKind, straighten, smoothNode, reverseSub };
})();
