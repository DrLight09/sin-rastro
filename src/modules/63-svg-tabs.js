/* Pestañas nuevas del editor SVG: Nodos (editor de vértices + limpieza), Optimizar y Variantes.
   Reciben del editor un «contexto» (c) con lo que necesitan; no tocan nada más. Todo ocurre en tu navegador. */
(() => {
  'use strict';
  const G = () => window.__svgGeo;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const SHAPES = 'path,polygon,polyline';
  const kbs = n => n < 1024 ? n + ' B' : (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
  const f4 = v => String(+v.toFixed(4));
  const clone = o => JSON.parse(JSON.stringify(o));
  const SKIP = new Set(['defs', 'style', 'title', 'desc', 'metadata', 'script', 'linearGradient', 'radialGradient', 'clipPath', 'mask', 'filter', 'pattern', 'symbol', 'marker']);

  function labelOf(el, i, n) {
    const id = el.getAttribute('id'), fill = el.getAttribute('fill');
    return el.localName + ' ' + (i + 1) + (id ? ' #' + id : '') + (n != null ? ' · ' + n + ' nodos' : '') + (fill && fill !== 'none' ? ' · ' + fill : '');
  }
  function readSegs(el) {
    const g = G();
    return el.localName === 'path' ? g.parsePath(el.getAttribute('d') || '') : g.pointsToSegs(g.parsePoints(el.getAttribute('points') || ''), el.localName === 'polygon');
  }
  function writeSegs(el, segs, prec = 3) {
    const g = G();
    if (el.localName === 'path') el.setAttribute('d', g.stringify(segs, { prec })); else el.setAttribute('points', g.segsToPoints(segs, prec));
  }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

  /* ================= NODOS ================= */
  function drawNodes(c) {
    const g = G(), t = c.t, cur = c.cur, p = c.parsed();
    if (p.err) { c.body.replaceChildren(c.errorBox(p)); return; }
    const doc = p.doc, root = doc.documentElement;
    const shapes = () => [...root.querySelectorAll(SHAPES)];
    if (!shapes().length) { c.body.replaceChildren(t('div', { class: 'tpanel' }, t('p', { class: 'alert warn', text: 'Este SVG no tiene trazados (path, polygon o polyline) cuyos nodos se puedan editar. Las formas básicas (rect, circle…) se editan en «Elementos».' }))); return; }
    let sel = null, segs = null, selSeg = -1, readErr = '', cl = null, drag = null, lastTap = { i: -1, t: 0 }, multi = [], focusSeg = -1, guides = null, nodePts = [], selCtl = null, hoverSeg = -1;
    const O = { merge: 1.5, collinear: true, snap: false, smooth: false, tol: 1, scope: 'sel', dragSnap: false, magnet: true, allCtl: false, stTol: 0, alMode: 'none', alMax: 2, alNear: false, linkHandles: false, nums: true };
    try { Object.assign(O, JSON.parse(localStorage.getItem('ad-nodes-prefs') || '{}')); } catch (_) { /* sin preferencias guardadas */ }
    const savePrefs = () => { try { localStorage.setItem('ad-nodes-prefs', JSON.stringify({ alMode: O.alMode, alMax: O.alMax, alNear: O.alNear, linkHandles: O.linkHandles, nums: O.nums, magnet: O.magnet, dragSnap: O.dragSnap })); } catch (_) { /* sin almacenamiento */ } };
    const load = el => { sel = el; segs = null; selSeg = -1; multi = []; focusSeg = -1; readErr = ''; if (!el) return; try { segs = readSegs(el); } catch (e) { readErr = e.message; } };
    load(shapes()[Math.min(cur.nsel || 0, shapes().length - 1)]);

    const v = c.viewer({ onLayout: place, ref: true, marquee: e => !!(e && e.shiftKey), onMarquee: (rc, add) => marqueePick(rc, add), keepArrows: () => selSeg >= 0 });
    const ovl = document.createElementNS(SVGNS, 'svg'); ovl.setAttribute('class', 'svg-nodes-ovl'); v.inner.append(ovl);
    const picker = t('select', { 'aria-label': 'Trazado a editar', class: 'svg-npick' }), insp = t('div', { class: 'svg-ninsp' }), cleanBox = t('div', { class: 'svg-nclean' }), alignBox = t('div', { class: 'svg-nclean svg-nalbox' }), jagBox = t('div');
    const hint = t('p', { class: 'md-info', text: 'Toca un trazado para elegirlo y un tramo para ver sus controles. Arrastra los nodos; doble clic (o Supr) borra; «+» en medio de un tramo agrega un nodo. Los rombos naranjas curvan el tramo (los huecos curvan una recta). Mayús + clic o + arrastrar elige varios nodos; con Mayús al arrastrar solo se mueve en horizontal o vertical; las flechas mueven el nodo (Mayús ×10, Alt ×0,1).' });

    function fillPicker() {
      const all = shapes(); picker.replaceChildren(...all.map((el, i) => { let n = null; if (all.length <= 300) { try { n = g.nodeCount(readSegs(el)); } catch (_) { n = '?'; } } return new Option(labelOf(el, i, n), i); }));
      picker.value = String(Math.max(0, all.indexOf(sel)));
    }
    picker.onchange = () => { choose(shapes()[+picker.value]); };
    function choose(el) { load(el); cur.nsel = Math.max(0, shapes().indexOf(el)); picker.value = String(cur.nsel); place(); inspector(); }
    function paint() {
      cl = c.inlineClone(doc); v.set(cl.host, c.intrinsic(root));
      cl.host.addEventListener('click', e => {
        let n = e.composedPath()[0]; while (n && !cl.rev.has(n)) n = n.parentNode;
        let o = n && cl.rev.get(n); while (o && !(o.matches && o.matches(SHAPES))) o = o.parentElement;
        if (o) choose(o);
      });
    }
    const toLocal = (x, y) => { const el = cl.map.get(sel), m = el && el.getScreenCTM(); if (!m) return null; const q = new DOMPoint(x, y).matrixTransform(m.inverse()); return [q.x, q.y]; };
    const nodeSegs = () => segs ? segs.map((s, i) => [s, i]).filter(([s]) => s.c !== 'Z') : [];
    const numOf = i => nodeSegs().findIndex(([, j]) => j === i) + 1;                  // número de nodo que ve el usuario (1, 2, 3…)
    const unitTol = () => { const vb = viewBoxOf(c, root); return Math.max(.01, Math.max(vb[2], vb[3]) * .004); };     // «casi alineado»: 0,4 % del lienzo
    const f2 = v => String(+v.toFixed(2)).replace('.', ',');
    /* selección: un nodo, o varios (Mayús + clic o Mayús + arrastrar un área). El primero que eliges es la referencia al alinear. */
    function select(i, add) {
      if (add) { const k = multi.indexOf(i); if (k >= 0) { multi.splice(k, 1); selSeg = multi.length ? multi[multi.length - 1] : -1; } else { multi.push(i); selSeg = i; } } else { multi = [i]; selSeg = i; }
      focusSeg = -1; selCtl = null;
    }
    /* todos los tramos: de dónde a dónde van (un Z cierra hasta el inicio del subtrazado) */
    function segGeo() {
      const out = []; segs.forEach((s, k) => {
        if (s.c === 'M') return; const a = g.pointBefore(segs, k), e = s.c === 'Z' ? g.startOfSub(segs, k) : g.endOf(s);
        if (a && e) out.push({ k, s, a, e, node: s.c === 'Z' ? k - 1 : k });
      }); return out;
    }
    /* nodos del mismo trazado alineados (o casi) con el nodo elegido, en X o en Y */
    function alignInfo() {
      if (selSeg < 0 || !segs || !segs[selSeg] || segs[selSeg].c === 'Z') return null;
      const me = g.endOf(segs[selSeg]), tol = unitTol(), r = { sameX: [], sameY: [], nearX: [], nearY: [] };
      for (const [s, i] of nodeSegs()) {
        if (i === selSeg) continue; const q = g.endOf(s), dx = Math.abs(q[0] - me[0]), dy = Math.abs(q[1] - me[1]); if (dx < 1e-9 && dy < 1e-9) continue;     // un gemelo en el mismo punto no cuenta
        if (dx < 1e-6) r.sameX.push({ i, p: q }); else if (dx <= tol) r.nearX.push({ i, p: q, d: dx });
        if (dy < 1e-6) r.sameY.push({ i, p: q }); else if (dy <= tol) r.nearY.push({ i, p: q, d: dy });
      }
      return r;
    }
    /* imán: coordenadas de otros nodos (del mismo trazado y de otros trazados sin giro), en el sistema del trazado elegido */
    function snapCands(movers, base) {
      const el = cl.map.get(sel), m = el && el.getScreenCTM(); if (!m) return null; const inv = m.inverse(), xs = [], ys = [], mv = new Set(movers), orig = movers.map(i => g.endOf(base[i]));
      const skip = p => orig.some(o => Math.abs(o[0] - p[0]) < 1e-9 && Math.abs(o[1] - p[1]) < 1e-9);
      base.forEach((s, i) => { if (s.c === 'Z' || mv.has(i)) return; const p = g.endOf(s); if (skip(p)) return; xs.push(p[0]); ys.push(p[1]); });
      let budget = 4000;
      for (const o of shapes()) {
        if (o === sel || budget <= 0) continue; const oe = cl.map.get(o), mo = oe && oe.getScreenCTM(); if (!mo) continue;
        const rel = inv.multiply(mo); if (Math.abs(rel.b) > 1e-6 || Math.abs(rel.c) > 1e-6) continue;       // girado respecto al trazado elegido: sus ejes no coinciden
        let os; try { os = readSegs(o); } catch (_) { continue; }
        for (const s of os) { if (s.c === 'Z') continue; const e = g.endOf(s); xs.push(rel.a * e[0] + rel.e); ys.push(rel.d * e[1] + rel.f); budget--; }
      }
      return { xs, ys, thr: 7 / (Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1) };       // 7 px de pantalla
    }
    const nearest = (list, v, thr) => { let best = null, bd = thr; for (const x of list) { const d = Math.abs(x - v); if (d <= bd) { bd = d; best = x; } } return best; };

    function place() {
      ovl.replaceChildren(); nodePts = []; if (!cl || !sel || !segs) return;
      const el = cl.map.get(sel), m = el && el.getScreenCTM(); if (!m) return;
      const b = v.inner.getBoundingClientRect(), P = (x, y) => [m.a * x + m.c * y + m.e - b.left, m.b * x + m.d * y + m.f - b.top];
      const ns = nodeSegs(); if (ns.length > 3000) { ovl.append(Object.assign(document.createElementNS(SVGNS, 'text'), { textContent: 'Demasiados nodos para dibujarlos (' + ns.length + '): usa la limpieza.' })); return; }
      const mk = (tag, at, parent) => { const e = document.createElementNS(SVGNS, tag); for (const k in at) e.setAttribute(k, at[k]); (parent || ovl).append(e); return e; };
      const ctlOf = new Set(); if (selSeg >= 0) { ctlOf.add(selSeg); ctlOf.add(selSeg + 1); } if (focusSeg >= 0) ctlOf.add(focusSeg);
      const geo = segGeo(), small = ns.length > 600;
      /* guías de alineación mientras arrastras (líneas largas) y la alineación del nodo elegido (líneas entre nodos) */
      if (guides) { if (guides.x != null) { const q = P(guides.x, 0); mk('line', { x1: q[0], y1: -1e4, x2: q[0], y2: 1e4, class: 'gd-l' }); } if (guides.y != null) { const q = P(0, guides.y); mk('line', { x1: -1e4, y1: q[1], x2: 1e4, y2: q[1], class: 'gd-l' }); } }
      /* REGLA: con las líneas de alineación activas, por el nodo elegido (y por el manejador naranja elegido) pasa una línea horizontal y/o vertical de lado a lado, para comparar a ojo con el resto */
      if (O.alMode !== 'none') {
        const wantH = O.alMode === 'h' || O.alMode === 'both', wantV = O.alMode === 'v' || O.alMode === 'both';
        const rule = pt => { if (wantV) mk('line', { x1: pt[0], y1: -1e4, x2: pt[0], y2: 1e4, class: 'al-rule' }); if (wantH) mk('line', { x1: -1e4, y1: pt[1], x2: 1e4, y2: pt[1], class: 'al-rule' }); };
        if (selSeg >= 0 && segs[selSeg] && segs[selSeg].c !== 'Z') { const e = g.endOf(segs[selSeg]); rule(P(e[0], e[1])); }
        const hs = selCtl && segs[selCtl.k] && selCtl.kk < segs[selCtl.k].p.length - 2 ? [segs[selCtl.k].p[selCtl.kk], segs[selCtl.k].p[selCtl.kk + 1]] : null; if (hs) rule(P(hs[0], hs[1]));
      }
      /* y se resaltan los nodos que quedan exactamente (verde) o casi (naranja) en la misma línea */
      if (!small && selSeg >= 0 && O.alMode !== 'none') {
        const al = alignInfo(), me = al && segs[selSeg] && g.endOf(segs[selSeg]);
        if (al) {
          const wantH = O.alMode === 'h' || O.alMode === 'both', wantV = O.alMode === 'v' || O.alMode === 'both';
          const line = (q, cls) => { const a = P(me[0], me[1]), z = P(q.p[0], q.p[1]); mk('line', { x1: a[0], y1: a[1], x2: z[0], y2: z[1], class: cls }); };
          const dist = q => Math.hypot(q.p[0] - me[0], q.p[1] - me[1]), pick = (list, cls) => list.slice().sort((a, b) => dist(a) - dist(b)).slice(0, O.alMax).forEach(q => line(q, cls));
          if (wantV) { pick(al.sameX, 'al-ok'); if (O.alNear) pick(al.nearX, 'al-near'); } if (wantH) { pick(al.sameY, 'al-ok'); if (O.alNear) pick(al.nearY, 'al-near'); }
        }
      }
      /* zonas de clic de cada tramo (para elegir un tramo tocando la línea) */
      if (!small) for (const q of geo) {
        const a = P(q.a[0], q.a[1]), e = P(q.e[0], q.e[1]); let d = 'M' + a[0] + ' ' + a[1];
        if (q.s.c === 'C') { const c1 = P(q.s.p[0], q.s.p[1]), c2 = P(q.s.p[2], q.s.p[3]); d += 'C' + c1[0] + ' ' + c1[1] + ' ' + c2[0] + ' ' + c2[1] + ' ' + e[0] + ' ' + e[1]; }
        else if (q.s.c === 'Q') { const c1 = P(q.s.p[0], q.s.p[1]); d += 'Q' + c1[0] + ' ' + c1[1] + ' ' + e[0] + ' ' + e[1]; } else d += 'L' + e[0] + ' ' + e[1];
        const hit = mk('path', { d, class: 'seg-hit' + (q.k === focusSeg ? ' on' : '') + (q.k === hoverSeg ? ' hov' : '') }); const title = document.createElementNS(SVGNS, 'title'); title.textContent = 'Tocar para elegir este tramo'; hit.append(title);
        hit.addEventListener('click', () => { if (drag) return; select(q.node, false); focusSeg = q.k; place(); inspector(); });
      }
      /* manejadores de curva (naranjas) y «fantasmas» en los tramos rectos, para poder curvarlos arrastrando */
      for (const q of geo) {
        if (!(ctlOf.has(q.k) || O.allCtl)) continue; const a = P(q.a[0], q.a[1]), e = P(q.e[0], q.e[1]);
        if (q.s.c === 'C') { const c1 = P(q.s.p[0], q.s.p[1]), c2 = P(q.s.p[2], q.s.p[3]); mk('line', { x1: a[0], y1: a[1], x2: c1[0], y2: c1[1], class: 'ctl-l' }); mk('line', { x1: e[0], y1: e[1], x2: c2[0], y2: c2[1], class: 'ctl-l' }); ctl(c1, q.k, 0, false); ctl(c2, q.k, 2, false); }
        else if (q.s.c === 'Q') { const c1 = P(q.s.p[0], q.s.p[1]); mk('line', { x1: a[0], y1: a[1], x2: c1[0], y2: c1[1], class: 'ctl-l' }); mk('line', { x1: e[0], y1: e[1], x2: c1[0], y2: c1[1], class: 'ctl-l' }); ctl(c1, q.k, 0, false); }
        else if ((q.s.c === 'L' || q.s.c === 'Z') && (Math.abs(q.a[0] - q.e[0]) > 1e-9 || Math.abs(q.a[1] - q.e[1]) > 1e-9) && ctlOf.has(q.k)) { ctl([a[0] + (e[0] - a[0]) / 3, a[1] + (e[1] - a[1]) / 3], q.k, 0, true); ctl([a[0] + (e[0] - a[0]) * 2 / 3, a[1] + (e[1] - a[1]) * 2 / 3], q.k, 2, true); }
      }
      function ctl(pt, k, kk, ghost) {
        const h = mk('rect', { x: pt[0] - 4, y: pt[1] - 4, width: 8, height: 8, class: 'ctl-h' + (ghost ? ' ghost' : '') + (!ghost && selCtl && selCtl.k === k && selCtl.kk === kk ? ' on' : ''), transform: 'rotate(45 ' + pt[0] + ' ' + pt[1] + ')' });
        const ti = document.createElementNS(SVGNS, 'title'); ti.textContent = ghost ? 'Arrastra para curvar este tramo recto' : 'Controla la curva de este tramo'; h.append(ti);
        h.addEventListener('pointerdown', ev => {
          if (!ghost) { selCtl = { k, kk }; startDrag(ev, k, 'c', kk); return; }
          const pre = clone(segs); g.curveSeg(segs, k); if (!segs[k] || segs[k].c !== 'C') { segs = pre; return; }
          selCtl = { k, kk }; startDrag(ev, k, 'c', kk, pre);
        });
      }
      /* «+» en la mitad de cada tramo: tocarlo agrega un nodo justo ahí */
      if (!small) for (const q of geo) {
        const s = q.s; let mp = null;
        if (s.c === 'L' || s.c === 'Z') mp = mid(q.a, q.e); else if (s.c === 'C') { const f = (a2, b2, c2, d2) => (a2 + 3 * b2 + 3 * c2 + d2) / 8; mp = [f(q.a[0], s.p[0], s.p[2], s.p[4]), f(q.a[1], s.p[1], s.p[3], s.p[5])]; } else if (s.c === 'Q') { const f = (a2, b2, d2) => (a2 + 2 * b2 + d2) / 4; mp = [f(q.a[0], s.p[0], s.p[2]), f(q.a[1], s.p[1], s.p[3])]; }
        if (!mp || s.c === 'A') continue;
        const A = P(q.a[0], q.a[1]), E = P(q.e[0], q.e[1]); if (ctlOf.has(q.k) && (s.c === 'L' || s.c === 'Z') && Math.hypot(E[0] - A[0], E[1] - A[1]) < 90) continue;     // no estorbar a los fantasmas en tramos cortos
        const pt = P(mp[0], mp[1]), gp = mk('g', { class: 'mid-h' }); mk('circle', { cx: pt[0], cy: pt[1], r: 7 }, gp); mk('path', { d: 'M' + (pt[0] - 3.5) + ' ' + pt[1] + 'h7M' + pt[0] + ' ' + (pt[1] - 3.5) + 'v7' }, gp);
        const title = document.createElementNS(SVGNS, 'title'); title.textContent = 'Agregar un nodo aquí'; gp.append(title);
        gp.addEventListener('pointerdown', ev => { if (ev.button && ev.button !== 0) return; ev.stopPropagation(); ev.preventDefault(); if (splitSeg(q.k, true)) startDrag(ev, q.k, 'n'); });
      }
      let nn = 0; const nearSel = new Set([selSeg - 1, selSeg, selSeg + 1]);
      segs.forEach((s, i) => {
        if (s.c === 'Z') return; nn++; const e = g.endOf(s), pt = P(e[0], e[1]), on = multi.includes(i) || i === selSeg;
        if (O.nums && (ns.length <= 60 || nearSel.has(i))) { const tx = mk('text', { x: pt[0] + 9, y: pt[1] - 8, class: 'nd-n' }); tx.textContent = String(nn); }
        nodePts.push({ i, x: pt[0] + b.left, y: pt[1] + b.top });
        const h = mk('circle', { cx: pt[0], cy: pt[1], r: i === selSeg ? 6.5 : 5, class: 'nd-h' + (on ? ' on' : '') + (i === selSeg ? ' main' : '') + (s.c === 'M' ? ' first' : '') });
        h.addEventListener('pointerdown', ev => {
          if (ev.button && ev.button !== 0) return; const now = Date.now();
          if (ev.shiftKey || ev.ctrlKey || ev.metaKey) { ev.preventDefault(); ev.stopPropagation(); select(i, true); place(); inspector(); return; }       // Mayús/Ctrl + clic: suma o quita de la selección
          if (lastTap.i === i && now - lastTap.t < 380) { ev.preventDefault(); ev.stopPropagation(); lastTap = { i: -1, t: 0 }; delSeg(i); return; }          // doble toque/clic = borrar (place() rehace los círculos, así que no sirve el evento dblclick)
          lastTap = { i, t: now };
          if (multi.length > 1 && multi.includes(i)) { selSeg = i; focusSeg = -1; selCtl = null; } else select(i, false);
          startDrag(ev, i, 'n');
        });
      });
    }
    /* selección por área (Mayús + arrastrar sobre el dibujo) */
    function marqueePick(rc, add) {
      const hit = nodePts.filter(p => p.x >= rc.l && p.x <= rc.r && p.y >= rc.t && p.y <= rc.b).map(p => p.i);
      if (!hit.length) { if (!add) { multi = []; selSeg = -1; focusSeg = -1; place(); inspector(); } return; }
      if (!add) multi = []; for (const i of hit) if (!multi.includes(i)) multi.push(i); selSeg = multi[multi.length - 1]; focusSeg = -1; place(); inspector();
    }

    /* ---- arrastrar ---- */
    /* Un manejador de curva «suave» (los dos lados alineados y opuestos) arrastra a su par: la curva sigue sin pico. Alt = mover solo uno. */
    function coupling(base, i, k) {
      const s = base[i]; if (s.c !== 'C') return null; let N, opp = null;
      if (k === 2) { N = [s.p[4], s.p[5]]; const nx = base[i + 1]; if (nx && nx.c === 'C') opp = { seg: i + 1, key: 0 }; }
      else { N = g.pointBefore(base, i); const pv = base[i - 1]; if (pv && pv.c === 'C') opp = { seg: i - 1, key: 2 }; }
      if (!opp || !N) return null;
      const hp = k === 2 ? [s.p[2], s.p[3]] : [s.p[0], s.p[1]], op = [base[opp.seg].p[opp.key], base[opp.seg].p[opp.key + 1]], hv = [hp[0] - N[0], hp[1] - N[1]], ov = [op[0] - N[0], op[1] - N[1]], hl = Math.hypot(hv[0], hv[1]), ol = Math.hypot(ov[0], ov[1]);
      if (hl < 1e-9 || ol < 1e-9) return null;
      if (Math.abs(hv[0] * ov[1] - hv[1] * ov[0]) / (hl * ol) > .02 || hv[0] * ov[0] + hv[1] * ov[1] > 0) return null;
      return { N, opp, ol, sym: Math.abs(hl - ol) / Math.max(hl, ol) < .02 };
    }
    function startDrag(ev, i, kind, k, pre) {
      if (ev.button && ev.button !== 0) return;
      ev.stopPropagation(); ev.preventDefault();
      const base = clone(segs), p0 = toLocal(ev.clientX, ev.clientY); if (!p0) return;
      const pos = kind === 'n' ? g.endOf(base[i]) : [base[i].p[k], base[i].p[k + 1]], off = [pos[0] - p0[0], pos[1] - p0[1]];
      const movers = kind === 'n' ? (multi.length > 1 && multi.includes(i) ? multi.slice() : [i]) : [], cp = kind === 'c' && (!!O.linkHandles !== !!ev.altKey) ? coupling(base, i, k) : null;
      let cands = null, hAnchor = null; selSeg = i; if (kind === 'c') focusSeg = i;
      if (kind === 'c') hAnchor = k === 2 ? g.endOf(base[i]) : g.pointBefore(base, i);
      drag = { moved: false }; inspector();
      const mv = e2 => {
        const q = toLocal(e2.clientX, e2.clientY); if (!q) return;
        if (!drag.moved && Math.hypot(e2.clientX - ev.clientX, e2.clientY - ev.clientY) < 3) return;
        if (!drag.moved && kind === 'n' && O.magnet) cands = snapCands(movers, base);
        if (!drag.moved && kind === 'c') {                                                   // el manejador también se pega a nodos y a otros manejadores (y a la recta de su propio nodo)
          cands = snapCands([], base); if (cands) { if (hAnchor) { cands.xs.push(hAnchor[0]); cands.ys.push(hAnchor[1]); } base.forEach((sg, j) => { if (sg.c !== 'C' && sg.c !== 'Q') return; for (let m = 0; m + 1 < sg.p.length - 2; m += 2) { if (j === i && m === k) continue; cands.xs.push(sg.p[m]); cands.ys.push(sg.p[m + 1]); } }); }
        }
        drag.moved = true; segs = clone(base); guides = null;
        let nx = q[0] + off[0], ny = q[1] + off[1]; if (O.dragSnap) { nx = Math.round(nx); ny = Math.round(ny); }
        if (kind === 'c') {
          if (hAnchor && e2.shiftKey) { if (Math.abs(nx - hAnchor[0]) >= Math.abs(ny - hAnchor[1])) ny = hAnchor[1]; else nx = hAnchor[0]; }          // Mayús: el manejador sale exactamente horizontal o vertical desde su nodo
          else if (cands && O.magnet) { const sx = nearest(cands.xs, nx, cands.thr), sy = nearest(cands.ys, ny, cands.thr); if (sx != null) { nx = sx; guides = guides || {}; guides.x = sx; } if (sy != null) { ny = sy; guides = guides || {}; guides.y = sy; } }
          segs[i].p[k] = nx; segs[i].p[k + 1] = ny;
          if (cp) { const hx = nx - cp.N[0], hy = ny - cp.N[1], hl = Math.hypot(hx, hy); if (hl > 1e-9) { const L = cp.sym ? hl : cp.ol; segs[cp.opp.seg].p[cp.opp.key] = cp.N[0] - hx / hl * L; segs[cp.opp.seg].p[cp.opp.key + 1] = cp.N[1] - hy / hl * L; } }
        } else {
          let dx = nx - pos[0], dy = ny - pos[1];
          if (e2.shiftKey) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0; }               // Mayús: solo horizontal o solo vertical
          if (cands) {                                                                                // imán: se pega a la X o la Y de otro nodo y dibuja la guía
            const sx = e2.shiftKey && dx === 0 ? null : nearest(cands.xs, pos[0] + dx, cands.thr), sy = e2.shiftKey && dy === 0 ? null : nearest(cands.ys, pos[1] + dy, cands.thr);
            if (sx != null) { dx = sx - pos[0]; guides = guides || {}; guides.x = sx; } if (sy != null) { dy = sy - pos[1]; guides = guides || {}; guides.y = sy; }
          }
          g.moveNodes(segs, movers, dx, dy);
        }
        const el = cl.map.get(sel); if (el) writeSegs(el, segs, 3);
        place();
      };
      const up = () => {
        removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
        const moved = drag && drag.moved; drag = null; guides = null;
        if (moved) { writeSegs(sel, segs); commit(false); } else if (pre) segs = pre;                  // un clic sobre un fantasma sin arrastrar no cambia nada
        place(); inspector();
      };
      addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
      place();
    }

    /* ---- guardar cambios en el SVG ---- */
    function commit(repaint) {
      c.setText(c.ser(doc, cur.text), { doc });
      if (repaint) { paint(); }
      c.status(); fillPicker();
    }
    const edited = (msg, keepCtl) => { writeSegs(sel, segs); multi = selSeg >= 0 ? [selSeg] : []; if (!keepCtl) selCtl = null; commit(true); place(); inspector(); if (msg) c.flash('ok', msg); };
    function delSeg(i) {
      const s = segs[i]; if (!s || s.c === 'Z') return;
      const total = nodeSegs().length;
      if (sel.localName === 'polygon' && total <= 3) { c.flash('warn', 'Un polígono necesita al menos 3 nodos.'); return; }
      if (total <= 2 && sel.localName !== 'path') { c.flash('warn', 'Quedarían menos de 2 nodos.'); return; }
      if (s.c === 'M') { const nx = segs[i + 1]; if (nx && nx.c !== 'Z' && nx.c !== 'M') segs.splice(i, 2, { c: 'M', p: g.endOf(nx) }); else segs.splice(i, 1); }
      else segs.splice(i, 1);
      segs = segs.filter((q, idx, a) => !(q.c === 'M' && (!a[idx + 1] || a[idx + 1].c === 'M' || a[idx + 1].c === 'Z')) && !(q.c === 'Z' && a[idx - 1] && a[idx - 1].c === 'Z'));
      if (!segs.length) { c.flash('warn', 'Borraste todos los nodos; usa «Deshacer» para recuperarlos.'); }
      selSeg = Math.min(i, segs.length - 1); if (segs[selSeg] && segs[selSeg].c === 'Z') selSeg--; focusSeg = -1; edited();
    }
    /* parte el tramo segs[k] (el que llega al nodo k, o el cierre Z) en dos; el nodo nuevo queda en el índice k */
    function splitSeg(k, silent) {
      const s0 = segs[k]; if (!s0 || s0.c === 'M') return false;
      let j = k; while (j > 0 && segs[j].c !== 'M') j--;
      const a = g.pointBefore(segs, k);
      if (s0.c === 'Z') segs.splice(k, 0, { c: 'L', p: mid(a, g.endOf(segs[j])) });
      else if (s0.c === 'L') segs.splice(k, 0, { c: 'L', p: mid(a, s0.p) });
      else if (s0.c === 'C') {
        const p1 = [s0.p[0], s0.p[1]], p2 = [s0.p[2], s0.p[3]], p3 = [s0.p[4], s0.p[5]], a1 = mid(a, p1), b1 = mid(p1, p2), c1 = mid(p2, p3), a2 = mid(a1, b1), b2 = mid(b1, c1), m = mid(a2, b2);
        segs.splice(k, 1, { c: 'C', p: [...a1, ...a2, ...m] }, { c: 'C', p: [...b2, ...c1, ...p3] });
      } else if (s0.c === 'Q') {
        const p1 = [s0.p[0], s0.p[1]], p2 = [s0.p[2], s0.p[3]], a1 = mid(a, p1), b1 = mid(p1, p2), m = mid(a1, b1);
        segs.splice(k, 1, { c: 'Q', p: [...a1, ...m] }, { c: 'Q', p: [...b1, ...p2] });
      } else { if (!silent) c.flash('warn', 'Para partir un arco primero conviértelo en curva (botón «Curvar» del tramo).'); return false; }
      writeSegs(sel, segs); selSeg = k; multi = [k]; focusSeg = -1; commit(true); place(); inspector(); return true;
    }
    /* «antes» = en el tramo que llega al nodo elegido; «después» = en el tramo que sale de él */
    function insertNear(after) {
      const i = selSeg, s0 = segs[i]; if (!s0 || s0.c === 'Z') { c.flash('warn', 'Elige primero un nodo.'); return; }
      if (after) {
        const nx = segs[i + 1]; if (!nx || nx.c === 'M') { extendEnd(i); return; }
        splitSeg(i + 1);
      } else if (s0.c === 'M') {
        let z = i + 1; while (z < segs.length && segs[z].c !== 'M' && segs[z].c !== 'Z') z++;
        if (segs[z] && segs[z].c === 'Z') splitSeg(z); else extendStart(i);
      } else splitSeg(i);
    }
    const insertAfter = () => insertNear(true);

    /* ---- recto ↔ curvo, alinear ---- */
    function curveIt(k) {
      const add = g.curveSeg(segs, k); if (segs[k] && segs[k].c !== 'C') { c.flash('warn', 'No pude curvar ese tramo.'); return; }
      if (selSeg >= k) selSeg += add; focusSeg = k; edited('Tramo convertido en curva: arrastra sus manejadores naranjas. La forma no cambió.');
    }
    function straightIt(k) { if (g.straightSeg(segs, k)) { focusSeg = k; edited('Tramo enderezado entre sus dos nodos.'); } }
    /* mueve el nodo elegido para que el tramo hacia `other` quede exactamente horizontal (igual Y) o vertical (igual X) */
    function alignTo(axis, other) {
      const me = g.endOf(segs[selSeg]), dx = axis === 'v' ? other[0] - me[0] : 0, dy = axis === 'h' ? other[1] - me[1] : 0; if (!dx && !dy) return;
      g.moveNodes(segs, [selSeg], dx, dy); edited(axis === 'h' ? 'Listo: el tramo quedó horizontal.' : 'Listo: el tramo quedó vertical.');
    }
    function alignSel(axis) {                                                       // varios nodos: toman la X o la Y del primero que elegiste
      const ref = g.endOf(segs[multi[0]]), val = axis === 'x' ? ref[0] : ref[1]; let n = 0;
      for (const i of multi.slice(1)) { const e = g.endOf(segs[i]), d = val - e[axis === 'x' ? 0 : 1]; if (Math.abs(d) < 1e-12) continue; g.moveNodes(segs, [i], axis === 'x' ? d : 0, axis === 'x' ? 0 : d); n++; }
      const keep = multi.slice(); edited(n ? n + (n === 1 ? ' nodo alineado' : ' nodos alineados') + (axis === 'x' ? ' en vertical (misma X)' : ' en horizontal (misma Y)') + '.' : 'Ya estaban alineados.'); multi = keep; place(); inspector();
    }
    function distribute(axis) {
      const ax = axis === 'x' ? 0 : 1, list = multi.map(i => ({ i, v: g.endOf(segs[i])[ax] })).sort((a, b) => a.v - b.v); if (list.length < 3) return;
      const lo = list[0].v, hi = list[list.length - 1].v; list.forEach((q, n) => { const d = lo + (hi - lo) * n / (list.length - 1) - g.endOf(segs[q.i])[ax]; if (Math.abs(d) > 1e-12) g.moveNodes(segs, [q.i], ax ? 0 : d, ax ? d : 0); });
      const keep = multi.slice(); edited('Nodos repartidos a la misma distancia.'); multi = keep; place(); inspector();
    }
    function smoothIt() {
      const k = selSeg; for (const j of [k + 1, k]) { const sg = segs[j]; if (sg && sg.c !== 'M' && sg.c !== 'Z' && sg.c !== 'C') { const add = g.curveSeg(segs, j); if (j === k) selSeg += add; } }
      if (g.smoothNode(segs, selSeg)) edited('Nodo suavizado: sus dos manejadores quedaron alineados.'); else c.flash('warn', 'Ese nodo necesita un tramo antes y otro después para poder suavizarlo.');
    }
    /* tramos rectos que casi son horizontales o verticales, en el trazado elegido (o en todos) */
    function nearCount(list) {
      let n = 0, tol = unitTol(); for (const el of list) { let sg; try { sg = readSegs(el); } catch (_) { continue; } for (let k = 0; k < sg.length; k++) { const s = sg[k]; if (s.c !== 'L' && s.c !== 'Z') continue; const a = g.pointBefore(sg, k), e = s.c === 'Z' ? g.startOfSub(sg, k) : s.p; if (a && e && /^casi/.test(g.lineKind(a, e, tol).kind)) n++; } } return n;
    }
    function straightenRun(all) {
      const targets = all ? shapes() : sel ? [sel] : [], tol = O.stTol || unitTol(); let moved = 0, paths = 0;
      for (const el of targets) { let sg; try { sg = readSegs(el); } catch (_) { continue; } const n = g.straighten(sg, tol, false); if (n) { writeSegs(el, sg); moved += n; paths++; } }
      if (!moved) { c.flash('ok', 'No encontré tramos casi rectos que enderezar.'); return; }
      load(sel); multi = []; selSeg = -1; commit(true); place(); inspector(); c.flash('ok', 'Enderezado: ' + moved + (moved === 1 ? ' nodo ajustado' : ' nodos ajustados') + ' en ' + paths + (paths === 1 ? ' trazado' : ' trazados') + '. Los tramos casi rectos ahora son exactos. Puedes deshacerlo.');
    }

    /* ---- separar en trazados / cortar ---- */
    /* un «subtrazado» es cada tramo que empieza con M dentro de un mismo <path> */
    const rangesOf = list => { const out = []; let a = -1; list.forEach((q, i) => { if (q.c === 'M') { if (a >= 0) out.push([a, i - 1]); a = i; } }); if (a >= 0) out.push([a, list.length - 1]); return out; };
    const fillNote = () => { const f = sel.getAttribute('fill'), fr = sel.getAttribute('fill-rule'); return (f !== 'none' || fr) ? ' Ojo: si alguna parte hacía de hueco, ahora se verá rellena (puedes deshacer).' : ''; };
    /* saca subtrazados a <path> propios (mismos atributos: color, trazo…) para que tengan nodos independientes */
    function separate(all) {
      if (!sel || sel.localName !== 'path') { c.flash('warn', 'Separar solo funciona con trazados <path>.'); return; }
      const rs = rangesOf(segs); if (rs.length < 2) { c.flash('warn', 'Este trazado tiene un solo subtrazado. Para sacar una parte, córtalo con «Cortar en este nodo» y luego sepárala.'); return; }
      const mine = rs.findIndex(([a, b]) => selSeg >= a && selSeg <= b); if (!all && mine < 0) { c.flash('warn', 'Elige primero un nodo de la parte que quieres separar.'); return; }
      const moved = all ? rs.map((_, k) => k).slice(1) : [mine], keep = rs.map((_, k) => k).filter(k => !moved.includes(k)), made = []; let after = sel;
      for (const k of moved) { const el = sel.cloneNode(false); el.removeAttribute('id'); writeSegs(el, segs.slice(rs[k][0], rs[k][1] + 1)); after.after(el); after = el; made.push(el); }
      segs = keep.flatMap(k => segs.slice(rs[k][0], rs[k][1] + 1)); writeSegs(sel, segs);
      commit(true); fillPicker(); choose(all ? sel : made[0]);
      c.flash('ok', moved.length === 1 ? 'Listo: esa parte ahora es un trazado propio, con nodos independientes (ya está elegido).' + fillNote() : 'Listo: ' + moved.length + ' trazados nuevos, uno por subtrazado.' + fillNote());
    }
    /* parte el trazado en el nodo elegido; si estaba cerrado, lo abre ahí */
    function cutHere() {
      const i = selSeg, s0 = segs[i]; if (!s0 || s0.c === 'Z') { c.flash('warn', 'Elige primero el nodo donde cortar.'); return; }
      const [a, b] = rangesOf(segs).find(([x, y]) => i >= x && i <= y), closed = segs[b].c === 'Z', last = closed ? b - 1 : b, P = g.endOf(s0), A = g.endOf(segs[a]), Lp = g.endOf(segs[last]), same = Math.hypot(A[0] - Lp[0], A[1] - Lp[1]) < 1e-9;
      if (!closed) {
        if (i === a || i === last) { c.flash('warn', 'Ese nodo es un extremo del trazado: no hay nada que cortar.'); return; }
        segs.splice(a, b - a + 1, ...segs.slice(a, i + 1), { c: 'M', p: P }, ...segs.slice(i + 1, b + 1));
      } else {
        const out = i === a ? [{ c: 'M', p: A }, ...segs.slice(a + 1, last + 1)] : [{ c: 'M', p: P }, ...segs.slice(i + 1, last + 1)];
        if (!same) out.push({ c: 'L', p: A }); if (i !== a) out.push(...segs.slice(a + 1, i + 1));
        segs.splice(a, b - a + 1, ...out); selSeg = a;
      }
      edited(closed ? 'Trazado abierto en este nodo.' : 'Cortado: ahora son dos subtrazados. Usa «Separar este subtrazado» para que cada uno sea un trazado propio.' + (sel.getAttribute('fill') !== 'none' ? ' Ojo: con relleno, cada parte se rellena por separado.' : ''));
    }

    /* ---- conectar: cerrar el trazado, unir dos extremos, alargarlo ---- */
    const stepLen = () => { const vb = viewBoxOf(c, root); return Math.max(1, Math.max(vb[2], vb[3]) * .04); };
    const unit2 = (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); return d < 1e-9 ? [1, 0] : [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };
    /* «insertar después» en el último nodo de un trazado abierto: lo alarga con un nodo nuevo (arrástralo adonde quieras) */
    function extendEnd(i) {
      const P = g.endOf(segs[i]), a = g.pointBefore(segs, i), d = a ? unit2(a, P) : [1, 0], L = a ? Math.min(stepLen(), Math.max(.5, Math.hypot(P[0] - a[0], P[1] - a[1]))) : stepLen();
      segs.splice(i + 1, 0, { c: 'L', p: [P[0] + d[0] * L, P[1] + d[1] * L] }); selSeg = i + 1; edited('Nodo agregado al final. Arrástralo adonde quieras. Para unir el último nodo con el primero usa «Cerrar trazado».');
    }
    function extendStart(i) {
      const P = g.endOf(segs[i]), q = segs[i + 1], Q = q && q.c !== 'M' && q.c !== 'Z' ? g.endOf(q) : null, d = Q ? unit2(Q, P) : [-1, 0], L = Q ? Math.min(stepLen(), Math.max(.5, Math.hypot(P[0] - Q[0], P[1] - Q[1]))) : stepLen();
      segs.splice(i, 1, { c: 'M', p: [P[0] + d[0] * L, P[1] + d[1] * L] }, { c: 'L', p: P }); selSeg = i; edited('Nodo agregado al inicio. Arrástralo adonde quieras. Para unir el último nodo con el primero usa «Cerrar trazado».');
    }
    const isOpen = r => segs[r[1]].c !== 'Z' && r[1] > r[0];
    /* cierra el subtrazado del nodo elegido: se dibuja una recta del último nodo al primero (luego puedes curvarla) */
    function closePath(r) {
      if (r[1] - r[0] < 2) { c.flash('warn', 'Para cerrar hacen falta al menos 3 nodos.'); return; }
      segs.splice(r[1] + 1, 0, { c: 'Z', p: [] }); edited('Trazado cerrado: el último nodo ya está conectado con el primero. Si lo quieres curvo, elige uno de los dos nodos y toca «Curvar» en ese tramo.');
    }
    /* une dos nodos que son extremos de trazados abiertos (del mismo o de dos distintos) */
    function joinEnds(i, j) {
      const rs = rangesOf(segs), ri = rs.find(([a, b]) => i >= a && i <= b), rj = rs.find(([a, b]) => j >= a && j <= b), ends = (r, k) => isOpen(r) && (k === r[0] || k === r[1]);
      if (!ri || !rj || !ends(ri, i) || !ends(rj, j)) { c.flash('warn', 'Solo se pueden unir nodos que sean el primero o el último de un trazado abierto.'); return; }
      if (ri === rj) { closePath(ri); return; }
      let A = segs.slice(ri[0], ri[1] + 1), B = segs.slice(rj[0], rj[1] + 1);
      if (i === ri[0]) A = g.reverseSub(A); if (j === rj[1]) B = g.reverseSub(B);
      const merged = [...A, { c: 'L', p: B[0].p.slice() }, ...B.slice(1)], lo = ri[0] < rj[0] ? ri : rj, hi = lo === ri ? rj : ri;
      segs = [...segs.slice(0, lo[0]), ...merged, ...segs.slice(lo[1] + 1, hi[0]), ...segs.slice(hi[1] + 1)]; selSeg = lo[0] + A.length - 1;
      edited('Listo: los dos trazados quedaron unidos en uno solo.');
    }

    /* ---- panel derecho ---- */
    function segRow(k, dir) {                                                       // una fila por línea vecina del nodo elegido: «del nodo 2 a este» / «de este al nodo 4»
      const s = segs[k]; if (!s || s.c === 'M') return null;
      const a = g.pointBefore(segs, k), e = s.c === 'Z' ? g.startOfSub(segs, k) : g.endOf(s); if (!a || !e) return null;
      const startIdx = segs[k - 1] && segs[k - 1].c !== 'Z' ? k - 1 : null, endIdx = s.c === 'Z' ? (() => { let j = k; while (j > 0 && segs[j].c !== 'M') j--; return j; })() : k;
      const me = numOf(selSeg), other = dir === 'in' ? (startIdx != null ? numOf(startIdx) : '?') : numOf(endIdx);
      const title = dir === 'in' ? 'Línea del nodo ' + other + ' a este nodo (' + me + ')' : 'Línea de este nodo (' + me + ') al nodo ' + other + (s.c === 'Z' ? ' (cierre)' : '');
      const btn = (txt, ti, fn, dis) => t('button', { type: 'button', class: 'btn sm', text: txt, title: ti, disabled: !!dis, onclick: fn }), tol = unitTol(), btns = [];
      let state = '';
      if (s.c === 'L' || s.c === 'Z') {
        const lk = g.lineKind(a, e, tol), far = dir === 'in' ? a : e, movable = lk.kind !== 'punto' && (s.c !== 'Z' || dir === 'out');
        state = { h: '✓ Recta y horizontal', v: '✓ Recta y vertical', d: 'Recta inclinada', punto: 'Recta sin largo', 'casi-h': '⚠ Casi horizontal (le falta ' + f2(Math.abs(lk.dy)) + ' para estar recta)', 'casi-v': '⚠ Casi vertical (le falta ' + f2(Math.abs(lk.dx)) + ' para estar recta)' }[lk.kind];
        if (movable) btns.push(btn('Poner horizontal', 'Mueve el nodo ' + me + ' para que esta línea quede perfectamente horizontal', () => alignTo('h', far), lk.kind === 'h'), btn('Poner vertical', 'Mueve el nodo ' + me + ' para que esta línea quede perfectamente vertical', () => alignTo('v', far), lk.kind === 'v'));
        btns.push(btn('Curvar', 'Convertir en curva: aparecen manejadores naranjas para doblarla', () => curveIt(k)));
      } else if (s.c === 'C' || s.c === 'Q') { state = 'Curva (se dobla con los manejadores naranjas)'; btns.push(btn('Hacer recta', 'Convertir en una línea recta entre los dos nodos', () => straightIt(k))); }
      else if (s.c === 'A') { state = 'Arco (parte de un círculo, aún sin manejadores)'; btns.push(btn('Hacer recta', 'Convertir el arco en una línea recta entre los dos nodos', () => straightIt(k)), btn('Curvar', 'Convertir el arco en curvas editables, con manejadores', () => curveIt(k))); }
      const row = t('div', { class: 'svg-segrow', tabindex: 0 }, t('div', { class: 'svg-segname' }, t('strong', { text: title }), t('div', { class: 'svg-segstate', text: state })), t('div', { class: 'btns' }, btns));
      const hov = on => { hoverSeg = on ? k : -1; place(); };
      row.addEventListener('mouseenter', () => hov(true)); row.addEventListener('mouseleave', () => hov(false)); row.addEventListener('focusin', () => hov(true)); row.addEventListener('focusout', () => hov(false));
      return row;
    }
    function inspector() {
      const kids = []; let optsBody = null; hoverSeg = -1;
      if (readErr) kids.push(t('p', { class: 'alert err', text: 'No pude leer este trazado: ' + readErr }));
      else if (segs) {
        const ns = nodeSegs(), idx = ns.findIndex(([, i]) => i === selSeg), many = multi.length > 1;
        kids.push(t('p', { class: 'md-info', text: ns.length + ' nodos' + (many ? ' · ' + multi.length + ' elegidos' : idx >= 0 ? ' · nodo ' + (idx + 1) + ' seleccionado' : ' · ningún nodo seleccionado') }));
        if (many) {
          kids.push(t('div', { class: 'svg-nalign' }, t('p', { class: 'md-info', text: 'Se alinean con el primero que elegiste (nodo ' + numOf(multi[0]) + '); ese no se mueve.' }),
            t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn', text: 'Misma altura (Y)', title: 'Deja los nodos en una línea horizontal', onclick: () => alignSel('y') }), t('button', { type: 'button', class: 'btn', text: 'Misma X', title: 'Deja los nodos en una línea vertical', onclick: () => alignSel('x') }),
              multi.length > 2 ? t('button', { type: 'button', class: 'btn', text: 'Repartir en X', title: 'Misma distancia horizontal entre nodos', onclick: () => distribute('x') }) : null, multi.length > 2 ? t('button', { type: 'button', class: 'btn', text: 'Repartir en Y', title: 'Misma distancia vertical entre nodos', onclick: () => distribute('y') }) : null)));
        }
        if (idx >= 0 && !many) {
          const e = g.endOf(segs[selSeg]), setXY = (k, val) => { if (!isFinite(val)) return; g.moveNodes(segs, [selSeg], k ? 0 : val - e[0], k ? val - e[1] : 0); edited(); };
          const mkIn = (lbl, k) => { const i = t('input', { type: 'number', step: '0.1', value: String(+e[k].toFixed(3)), 'aria-label': lbl }); i.addEventListener('change', () => setXY(k, parseFloat(i.value))); return t('label', { class: 'svg-nxy' }, lbl + ' ', i); };
          kids.push(t('div', { class: 'svg-nxy-row' }, mkIn('X', 0), mkIn('Y', 1)));
          kids.push(t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn', text: 'Borrar nodo', onclick: () => delSeg(selSeg) }), t('button', { type: 'button', class: 'btn', text: 'Insertar antes', title: 'Agrega un nodo en el tramo que llega a este nodo', onclick: () => insertNear(false) }), t('button', { type: 'button', class: 'btn', text: 'Insertar después', title: 'Agrega un nodo en el tramo que sale de este nodo', onclick: () => insertNear(true) })));
          if (selCtl && segs[selCtl.k] && (segs[selCtl.k].c === 'C' || segs[selCtl.k].c === 'Q')) {      // manejador naranja elegido: ¿sale derecho de su nodo?
            const sg = segs[selCtl.k], H = [sg.p[selCtl.kk], sg.p[selCtl.kk + 1]], N = selCtl.kk === 2 ? g.endOf(sg) : g.pointBefore(segs, selCtl.k);
            if (N) {
              const lk = g.lineKind(N, H, unitTol()), st = { h: '✓ sale recto, horizontal', v: '✓ sale recto, vertical', d: 'sale inclinado', punto: 'está pegado a su nodo', 'casi-h': '⚠ casi horizontal (le falta ' + f2(Math.abs(lk.dy)) + ')', 'casi-v': '⚠ casi vertical (le falta ' + f2(Math.abs(lk.dx)) + ')' }[lk.kind], dueño = selCtl.kk === 2 ? numOf(selCtl.k) : numOf(selCtl.k - 1);
              const setH = ax => { if (ax === 'h') sg.p[selCtl.kk + 1] = N[1]; else sg.p[selCtl.kk] = N[0]; edited(ax === 'h' ? 'Manejador horizontal: sale recto hacia el lado.' : 'Manejador vertical: sale recto hacia arriba o abajo.', true); };
              kids.push(t('div', { class: 'svg-segrow' }, t('div', { class: 'svg-segname' }, t('strong', { text: 'Manejador naranja del nodo ' + dueño + ': ' }), st, t('div', { class: 'svg-segstate', text: 'Horizontal = a la misma altura que su nodo. Vertical = justo encima o debajo.' })), t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn sm', text: 'Dejarlo horizontal', title: 'Deja el manejador a la misma altura que su nodo', disabled: lk.kind === 'h' || lk.kind === 'punto', onclick: () => setH('h') }), t('button', { type: 'button', class: 'btn sm', text: 'Dejarlo vertical', title: 'Deja el manejador justo encima o debajo de su nodo', disabled: lk.kind === 'v' || lk.kind === 'punto', onclick: () => setH('v') }))));
            }
          }
          const rows = [segs[selSeg].c !== 'M' ? segRow(selSeg, 'in') : null, segs[selSeg + 1] && segs[selSeg + 1].c !== 'M' ? segRow(selSeg + 1, 'out') : null].filter(Boolean);
          if (rows.length) kids.push(t('div', { class: 'svg-segs' }, ...rows, segs[selSeg].c === 'C' && segs[selSeg + 1] && segs[selSeg + 1].c === 'C' ? t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn sm', text: 'Suavizar nodo', title: 'Alinea los dos manejadores para que la curva pase sin pico', onclick: () => smoothIt() })) : null));
          const al = O.alMode === 'none' ? null : alignInfo();
          if (al) {
            const wantH = O.alMode === 'h' || O.alMode === 'both', wantV = O.alMode === 'v' || O.alMode === 'both'; if (!wantV) { al.sameX = []; al.nearX = []; } if (!wantH) { al.sameY = []; al.nearY = []; }
            const nm = l => l.slice(0, 4).map(q => numOf(q.i)).join(', ') + (l.length > 4 ? '…' : ''), lines = [];
            if (al.sameX.length) lines.push('Misma X (vertical) que el nodo ' + nm(al.sameX) + '.'); if (al.sameY.length) lines.push('Misma Y (horizontal) que el nodo ' + nm(al.sameY) + '.');
            const near = []; for (const q of al.nearX.slice(0, 2)) near.push(t('button', { type: 'button', class: 'btn sm', text: 'Igualar X con el nodo ' + numOf(q.i), title: 'Casi alineados (diferencia ' + f2(q.d) + '): mueve este nodo', onclick: () => alignTo('v', q.p) })); for (const q of al.nearY.slice(0, 2)) near.push(t('button', { type: 'button', class: 'btn sm', text: 'Igualar Y con el nodo ' + numOf(q.i), title: 'Casi alineados (diferencia ' + f2(q.d) + '): mueve este nodo', onclick: () => alignTo('h', q.p) }));
            if (lines.length || near.length) kids.push(t('div', { class: 'svg-nal' }, ...lines.map(x => t('p', { class: 'md-info al-ok', text: '✓ ' + x })), near.length ? t('p', { class: 'md-info al-near', text: '≈ Casi alineado con otros nodos:' }) : null, near.length ? t('div', { class: 'btns' }, near) : null));
          }
        }
        if (sel.localName === 'path') {                                              // conectar nodos
          const rs = rangesOf(segs), r = (selSeg >= 0 && rs.find(([a, b]) => selSeg >= a && selSeg <= b)) || rs[0];
          if (many && multi.length === 2) {
            const ok = multi.every(k => rs.some(q => isOpen(q) && (k === q[0] || k === q[1])));
            kids.push(t('div', { class: 'svg-sep' }, t('p', { class: 'md-info', text: ok ? 'Puedes unir estos dos nodos (nodo ' + numOf(multi[0]) + ' y nodo ' + numOf(multi[1]) + ') con una línea.' : 'Para unir dos nodos, ambos deben ser el primero o el último de un trazado abierto.' }),
              t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn sm primary', text: 'Unir estos dos nodos', disabled: !ok, onclick: () => joinEnds(multi[0], multi[1]) }))));
          } else if (!many && r && isOpen(r)) {
            const first = numOf(r[0]), last = numOf(r[1]);
            kids.push(t('div', { class: 'svg-sep' }, t('p', { class: 'md-info', text: 'Este trazado está abierto: el nodo ' + last + ' (último) no se conecta con el nodo ' + first + ' (primero).' }),
              t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn sm primary', text: 'Cerrar trazado (unir ' + last + ' con ' + first + ')', title: 'Dibuja una línea del último nodo al primero', onclick: () => closePath(r) }))));
          }
        }
        if (sel.localName === 'path') {                                              // separar en trazados independientes
          const n = rangesOf(segs).length, one = idx >= 0 && !many, bt = (txt, ti, fn, dis) => t('button', { type: 'button', class: 'btn sm', text: txt, title: ti, disabled: !!dis, onclick: fn });
          kids.push(t('div', { class: 'svg-sep' }, t('p', { class: 'md-info', text: n > 1 ? 'Este trazado tiene ' + n + ' partes sueltas (subtrazados) dentro de un mismo <path>.' : 'Este trazado tiene una sola parte.' }),
            t('div', { class: 'btns' }, bt('Separar este subtrazado', 'La parte del nodo elegido pasa a ser un trazado nuevo, con nodos independientes', () => separate(false), n < 2 || !one), bt('Separar todos', 'Cada parte pasa a ser su propio trazado', () => separate(true), n < 2), bt('Cortar en este nodo', 'Parte el trazado en el nodo elegido (o lo abre si es cerrado)', () => cutHere(), !one))));
        }
        const chk = (lbl, key, id, ti) => { const i = t('input', { type: 'checkbox', id, checked: O[key], onchange: () => { O[key] = i.checked; savePrefs(); if (key === 'allCtl' || key === 'nums') place(); } }); return t('label', { class: 'svg-check', htmlFor: id, title: ti || null }, i, ' ' + lbl); };
        optsBody = [chk('Pegar a números enteros al arrastrar', 'dragSnap', 'nd-snap'), chk('Ver los controles de todas las curvas', 'allCtl', 'nd-all'), chk('Mostrar el número de cada nodo', 'nums', 'nd-nums', 'Así sabes de qué nodo habla el panel («nodo 3», «nodo 15»…)'), chk('Mover juntos los dos manejadores de un nodo suave (Alt hace lo contrario)', 'linkHandles', 'nd-link', 'Apagado: cada manejador naranja se mueve por separado. Encendido: si los dos están alineados con el nodo, uno arrastra al otro.')];
        kids.push(chk('Imán: alinear con otros nodos al arrastrar', 'magnet', 'nd-mag', 'Se pega a la X o la Y de otros nodos y muestra una guía. Mayús al arrastrar: solo horizontal o vertical.'));
        /* líneas de alineación: apagadas por defecto; eliges si quieres horizontales (misma Y), verticales (misma X) o ambas, y cuántas */
        const alSel = t('select', { 'aria-label': 'Líneas de alineación', onchange: () => { O.alMode = alSel.value; savePrefs(); place(); inspector(); } }, [['none', 'No mostrar'], ['h', 'Solo horizontales (misma Y)'], ['v', 'Solo verticales (misma X)'], ['both', 'Horizontales y verticales']].map(([v, l]) => new Option(l, v))); alSel.value = O.alMode;
        kids.push(t('label', { class: 'ie-row' }, t('span', { class: 'ie-l', text: 'Líneas de alineación' }), alSel));
        if (O.alMode !== 'none') {
          const mo = t('output', { class: 'ie-out', text: String(O.alMax) }), mr = t('input', { type: 'range', min: 1, max: 10, step: 1, value: O.alMax, 'aria-label': 'Máximo de líneas por dirección' });
          mr.addEventListener('input', () => { O.alMax = +mr.value; mo.textContent = mr.value; savePrefs(); place(); });
          kids.push(t('label', { class: 'ie-row' }, t('span', { class: 'ie-l', text: 'Máximo de líneas por dirección' }), t('span', { class: 'ie-inl' }, mr, mo)),
            t('label', { class: 'svg-check', htmlFor: 'nd-aln' }, t('input', { type: 'checkbox', id: 'nd-aln', checked: O.alNear, onchange: e => { O.alNear = e.target.checked; savePrefs(); place(); inspector(); } }), ' Incluir los casi alineados (en naranja)'));
        }
      }
      if (optsBody) kids.push(t('details', { class: 'svg-sec' }, t('summary', { text: 'Más opciones de edición' }), t('div', { class: 'svg-secbody' }, optsBody)));
      insp.replaceChildren(...kids); alignUi();
    }
    /* enderezar: detecta los tramos «casi rectos» y los deja exactos */
    function alignUi() {
      const near = sel ? nearCount([sel]) : 0, total = shapes().length > 1 ? nearCount(shapes()) : near;
      const tolIn = t('input', { type: 'range', min: .05, max: Math.max(1, +(unitTol() * 8).toFixed(2)), step: .05, value: O.stTol || unitTol(), 'aria-label': 'Tolerancia' }), tolOut = t('output', { text: f2(+tolIn.value) + ' u' });
      tolIn.addEventListener('input', () => { O.stTol = +tolIn.value; tolOut.textContent = f2(+tolIn.value) + ' u'; });
      alignBox.replaceChildren(t('h3', { text: 'Rectas perfectas' }),
        t('p', { class: near ? 'md-info al-near' : 'md-info al-ok', text: near ? '≈ ' + near + (near === 1 ? ' tramo recto está casi' : ' tramos rectos están casi') + ' horizontal(es) o vertical(es) en este trazado, pero no exactos.' : '✓ Los tramos rectos de este trazado ya son exactos.' }),
        t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn' + (near ? ' primary' : ''), text: 'Enderezar este trazado', disabled: !sel, onclick: () => straightenRun(false) }), total > near ? t('button', { type: 'button', class: 'btn', text: 'Enderezar todos (' + total + ')', onclick: () => straightenRun(true) }) : null),
        t('details', { class: 'svg-nadv' }, t('summary', { text: 'Ajuste fino' }), t('label', { class: 'ie-row' }, t('span', { class: 'ie-l', text: 'Qué tan «casi» cuenta' }), t('span', { class: 'ie-inl' }, tolIn, tolOut)), t('p', { class: 'md-info', text: 'Unidades del dibujo. Los nodos unidos por tramos casi verticales (u horizontales) pasan a tener exactamente la misma X (o Y).' })));
    }

    function cleanUi() {
      const num = (lbl, key, min, max, step, unit) => { const out = t('output', { text: O[key] + unit }), r = t('input', { type: 'range', min, max, step, value: O[key] }); r.addEventListener('input', () => { O[key] = +r.value; out.textContent = O[key] + unit; }); return t('label', { class: 'ie-row' }, t('span', { class: 'ie-l', text: lbl }), t('span', { class: 'ie-inl' }, r, out)); };
      const chk = (lbl, key, id) => { const i = t('input', { type: 'checkbox', id, checked: O[key], onchange: () => { O[key] = i.checked; } }); return t('label', { class: 'svg-check', htmlFor: id }, i, ' ' + lbl); };
      const scope = t('select', { 'aria-label': 'Aplicar a' }, [['sel', 'Solo el trazado elegido'], ['all', 'Todos los trazados del SVG']].map(([k, l]) => new Option(l, k))); scope.value = O.scope; scope.onchange = () => { O.scope = scope.value; };
      cleanBox.replaceChildren(t('h3', { text: 'Limpieza automática' }),
        t('p', { class: 'md-info', text: 'Arregla micro-escalones de 1 px en esquinas rectas, quita puntos sobrantes en línea recta y, si quieres, redondea o suaviza.' }),
        num('Fusionar nodos a menos de', 'merge', 0, 4, .1, ' px'), chk('Quitar puntos colineales', 'collinear', 'nd-col'), chk('Ajustar coordenadas a enteros (cuadrícula)', 'snap', 'nd-snap2'),
        chk('Suavizar curvas dentadas (RDP + Bézier)', 'smooth', 'nd-smooth'), num('Tolerancia del suavizado', 'tol', .3, 3, .1, ' px'), t('label', { class: 'ie-row' }, t('span', { class: 'ie-l', text: 'Aplicar a' }), scope),
        t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn primary', text: 'Limpiar', onclick: () => runClean({}) })));
    }
    function runClean(extra, targetsOverride) {
      const targets = targetsOverride || (O.scope === 'all' ? shapes() : sel ? [sel] : []); let b = 0, a = 0, n = 0, bad = 0;
      for (const el of targets) {
        let sg; try { sg = readSegs(el); } catch (_) { bad++; continue; }
        const before = g.stringify(sg, { prec: 6 }), r = g.cleanSegs(sg, Object.assign({ merge: O.merge, collinear: O.collinear, snap: O.snap, smooth: O.smooth, tol: O.tol }, extra));
        if (g.stringify(r.segs, { prec: 6 }) === before) continue;
        writeSegs(el, r.segs); b += r.before; a += r.after; n++;
      }
      if (!n) { c.flash('ok', 'No encontré nada que limpiar con esos ajustes' + (bad ? ' (' + bad + ' trazados no se pudieron leer)' : '') + '.'); return; }
      load(sel); commit(true); inspector(); jag();
      c.flash('ok', 'Limpieza lista: ' + n + (n === 1 ? ' trazado' : ' trazados') + ', de ' + b.toLocaleString('es') + ' a ' + a.toLocaleString('es') + ' nodos (' + (b - a).toLocaleString('es') + ' menos). Puedes deshacerlo.');
    }
    function jag() {
      const all = shapes(); if (all.length > 400) { jagBox.replaceChildren(); return; }
      const bad = []; for (const el of all) { try { const r = g.analyze(readSegs(el)); if (r.jagged) bad.push([el, r]); } catch (_) { /* ilegible */ } }
      if (!bad.length) { jagBox.replaceChildren(); return; }
      jagBox.replaceChildren(t('div', { class: 'alert warn' }, t('p', { text: (bad.length === 1 ? 'Un trazado parece' : bad.length + ' trazados parecen') + ' una curva pixelada: tiene cientos de tramos rectos de ≈1 unidad en escalera (' + bad.map(([el, r]) => labelOf(el, all.indexOf(el), r.nodes)).slice(0, 3).join('; ') + (bad.length > 3 ? '…' : '') + '). Pesa de más y se ve dentada al escalar.' }),
        t('button', { type: 'button', class: 'btn primary', text: 'Suavizar ' + (bad.length === 1 ? 'esa curva' : 'esas curvas'), onclick: () => runClean({ smooth: true }, bad.map(x => x[0])) })));
    }

    /* ---- pantalla completa: solo el dibujo y una barra con lo necesario ---- */
    const bodyEl = c.body, fsOn = () => bodyEl.classList.contains('svg-fsmode');
    function setFs(on) {
      bodyEl.classList.toggle('svg-fsmode', on); bodyEl._apiFs = false;
      if (on && bodyEl.requestFullscreen) { bodyEl.requestFullscreen().then(() => { bodyEl._apiFs = true; }).catch(() => { /* queda en modo ventana completa */ }); }
      if (!on && document.fullscreenElement) { try { document.exitFullscreen(); } catch (_) { /* ya salió */ } }
      setTimeout(() => { v.layout(); }, 60); fsBtn.textContent = on ? 'Salir de pantalla completa' : 'Pantalla completa';
    }
    if (!bodyEl._fsHook) {
      bodyEl._fsHook = true;
      document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && bodyEl._apiFs) { bodyEl._apiFs = false; bodyEl.classList.remove('svg-fsmode'); } });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && bodyEl.classList.contains('svg-fsmode') && !bodyEl._apiFs) bodyEl.classList.remove('svg-fsmode'); });
    }
    const fsBtn = t('button', { type: 'button', class: 'btn', text: 'Pantalla completa', onclick: () => setFs(!fsOn()) });
    new MutationObserver(() => { fsBtn.textContent = fsOn() ? 'Salir de pantalla completa' : 'Pantalla completa'; fsBtn.setAttribute('aria-pressed', String(fsOn())); }).observe(bodyEl, { attributes: true, attributeFilter: ['class'] });
    let clean = false; const cleanBtns = [];
    const cleanBtn = () => { const b = t('button', { type: 'button', class: 'btn', text: 'Vista limpia', 'aria-pressed': 'false', onclick: () => setClean(!clean) }); cleanBtns.push(b); return b; };
    function setClean(on) {
      clean = on; ovl.style.display = on ? 'none' : '';
      cleanBtns.forEach(b => { b.textContent = on ? 'Ver nodos' : 'Vista limpia'; b.setAttribute('aria-pressed', String(on)); });
      if (on) { multi = []; selSeg = -1; focusSeg = -1; selCtl = null; inspector(); }
      place();
    }
    function goNode(n) {
      setClean(false); if (n.el !== sel) choose(n.el); select(n.seg, false); place(); inspector();
      const p = window.__svgCut.matrix(n.el).transformPoint({ x: n.x, y: n.y }), vb = root.viewBox && root.viewBox.baseVal, r = ((vb && vb.width) || c.intrinsic(root).w || 100) * .06;
      v.focusBox({ x: p.x - r, y: p.y - r, x2: p.x + r, y2: p.y + r });
    }
    const pick2 = t('select', { 'aria-label': 'Trazado a editar', class: 'svg-npick' }), hudInfo = t('span', { class: 'svg-hudinfo' });
    const step = d => { const all = shapes(), i = all.indexOf(sel); if (!all.length) return; choose(all[(i + d + all.length) % all.length]); pick2.value = picker.value; };
    pick2.onchange = () => { picker.value = pick2.value; choose(shapes()[+pick2.value]); };
    const hudSnap = t('input', { type: 'checkbox', 'aria-label': 'Pegar a enteros', onchange: () => { O.dragSnap = hudSnap.checked; } }), hudOp = t('input', { type: 'range', min: 0, max: 1, step: .01, 'aria-label': 'Opacidad de la referencia', hidden: !cur.ref });
    if (cur.ref) { hudOp.value = cur.ref.opacity; hudOp.oninput = () => { cur.ref.opacity = +hudOp.value; v.layout(); }; }
    const hud = t('div', { class: 'svg-fshud' }, cleanBtn(),
      t('button', { type: 'button', class: 'btn', text: '◀', title: 'Trazado anterior', 'aria-label': 'Trazado anterior', onclick: () => step(-1) }), pick2, t('button', { type: 'button', class: 'btn', text: '▶', title: 'Trazado siguiente', 'aria-label': 'Trazado siguiente', onclick: () => step(1) }), hudInfo,
      t('button', { type: 'button', class: 'btn', text: 'Borrar nodo', onclick: () => delSeg(selSeg) }), t('button', { type: 'button', class: 'btn', text: 'Insertar antes', onclick: () => insertNear(false) }), t('button', { type: 'button', class: 'btn', text: 'Insertar después', onclick: () => insertNear(true) }), t('button', { type: 'button', class: 'btn', text: 'Deshacer', onclick: () => c.undo() }),
      t('label', { class: 'svg-check' }, hudSnap, ' Enteros'), cur.ref ? t('label', { class: 'svg-check' }, 'Ref. ', hudOp) : null,
      t('button', { type: 'button', class: 'btn primary', text: 'Salir', onclick: () => setFs(false) }));
    const syncHud = () => { pick2.replaceChildren(...[...picker.options].map(o => new Option(o.text, o.value))); pick2.value = picker.value; const n = segs ? nodeSegs().length : 0; hudInfo.textContent = n + ' nodos'; hudSnap.checked = O.dragSnap; };
    const _insp = inspector; inspector = function () { _insp(); syncHud(); };
    const _fp = fillPicker; fillPicker = function () { _fp(); syncHud(); };
    const secClean = t('details', { class: 'svg-sec' }, t('summary', { text: 'Limpieza automática' }), cleanBox), secHelp = t('details', { class: 'svg-sec' }, t('summary', { text: 'Cómo se usa' }), hint);
    const side = t('div', { class: 'svg-nside' }, t('div', { class: 'svg-nside-top' }, picker, fsBtn, cleanBtn()), window.__svgFind.panel({ t, shapes, selected: () => sel, read: readSegs, go: goNode }), jagBox, insp, alignBox, window.__svgCut.panel({ t, root, ref: cur.ref, selected: () => sel, flash: c.flash, done: () => { commit(true); const all = shapes(); if (all.length) choose(all.includes(sel) ? sel : all[0]); } }), secClean, secHelp);
    c.body.replaceChildren(t('div', { class: 'tpanel svg-nodes' }, t('div', { class: 'svg-nmain' }, v.el, hud), side));
    fillPicker(); paint(); inspector(); cleanUi(); jag();
    const kd = e => {
      if (!document.body.contains(side)) { document.removeEventListener('keydown', kd); return; }
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName)) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selSeg >= 0) { e.preventDefault(); delSeg(selSeg); return; }
      const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], ae = document.activeElement;
      if (arrow && selSeg >= 0 && !e.ctrlKey && !e.metaKey && (ae === document.body || v.stage.contains(ae))) {          // flechas: empujar el/los nodos elegidos
        e.preventDefault(); const st = e.shiftKey ? 10 : e.altKey ? .1 : 1, keep = multi.length > 1 ? multi.slice() : null;
        g.moveNodes(segs, multi.length ? multi : [selSeg], arrow[0] * st, arrow[1] * st); edited(); if (keep) { multi = keep; place(); inspector(); }
      }
    };
    document.addEventListener('keydown', kd);
  }

  /* ================= OPTIMIZAR ================= */
  async function visualDiff(a, b) {
    const load = txt => new Promise((res, rej) => { const u = URL.createObjectURL(new Blob([txt], { type: 'image/svg+xml' })), im = new Image(); im.onload = () => res([im, u]); im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('no se pudo dibujar')); }; im.src = u; });
    const [[A, ua], [B, ub]] = await Promise.all([load(a), load(b)]), S = 256, px = im => { const cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, S, S); x.drawImage(im, 0, 0, S, S); return x.getImageData(0, 0, S, S).data; };
    const da = px(A), db = px(B); URL.revokeObjectURL(ua); URL.revokeObjectURL(ub);
    let sum = 0, bad = 0; for (let i = 0; i < da.length; i += 4) { const d = (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2])) / 3; sum += d; if (d > 24) bad++; }
    return { mean: sum / (S * S) / 255, frac: bad / (S * S) };
  }
  function drawOpt(c) {
    const g = G(), t = c.t, cur = c.cur, p = c.parsed();
    if (p.err) { c.body.replaceChildren(c.errorBox(p)); return; }
    const st = cur.optSt || (cur.optSt = { styles: true, rects: true, compact: true, prec: 2, purge: true, ids: true, clean: false, minify: false });
    const res = t('div', { class: 'svg-optres', 'aria-live': 'polite' }), btn = t('button', { type: 'button', class: 'btn primary', text: 'Aplicar optimización' });
    const chk = (lbl, key, id, desc) => { const i = t('input', { type: 'checkbox', id, checked: st[key], onchange: () => { st[key] = i.checked; calc(); } }); return t('label', { class: 'svg-check svg-optopt', htmlFor: id }, i, t('span', {}, t('b', { text: lbl }), desc ? t('small', { text: desc }) : null)); };
    const precSel = t('select', { 'aria-label': 'Decimales' }, [['0', 'Enteros (ajustar a la cuadrícula)'], ['1', '1 decimal'], ['2', '2 decimales (recomendado)'], ['3', '3 decimales'], ['4', '4 decimales']].map(([k, l]) => new Option(l, k))); precSel.value = String(st.prec); precSel.onchange = () => { st.prec = +precSel.value; calc(); };
    let last = null, tm = 0, seq = 0;
    function build() {
      const r = c.parse(cur.text); if (r.err) return null;
      const log = [];
      if (st.clean) { let b = 0, a = 0; for (const el of r.doc.documentElement.querySelectorAll(SHAPES)) { try { const sg = readSegs(el), o = g.cleanSegs(sg, { snap: st.prec === 0 }); if (o.after < o.before) { writeSegs(el, o.segs, 6); b += o.before; a += o.after; } } catch (_) { /* se deja igual */ } } if (b > a) log.push('Nodos sobrantes y micro-escalones limpiados (' + (b - a) + ' nodos menos)'); }
      log.push(...g.optimize(r.doc, { styles: st.styles, rects: st.rects, compact: st.compact, prec: st.prec, purge: st.purge, ids: st.ids }));
      return { txt: c.format(r.doc, st.minify ? false : null, cur.text), log };
    }
    async function calc() {
      clearTimeout(tm); const my = ++seq; res.replaceChildren(t('p', { class: 'md-info', text: 'Calculando…' }));
      tm = setTimeout(async () => {
        const o = build(); if (!o) return; last = o;
        const b0 = new Blob([cur.text]).size, b1 = new Blob([o.txt]).size;
        const box = t('div', {}, t('p', { class: 'svg-optsize', text: kbs(b0) + ' → ' + kbs(b1) + (b1 < b0 ? '  (−' + Math.round((1 - b1 / b0) * 100) + ' %)' : '  (sin ahorro)') }), t('ul', { class: 'svg-optlog' }, (o.log.length ? o.log : ['Nada que optimizar con estas opciones.']).map(x => t('li', { text: x }))));
        const dv = t('p', { class: 'md-info', text: 'Comparando el dibujo antes y después…' }); box.append(dv); res.replaceChildren(box);
        try { const d = await visualDiff(cur.text, o.txt); if (my !== seq) return; const pc = (d.mean * 100).toFixed(2).replace('.', ','); dv.className = d.frac > .005 ? 'alert warn' : 'md-info'; dv.textContent = d.frac > .005 ? 'Ojo: el dibujo cambió un poco (' + pc + ' % de diferencia). Suele pasar al redondear a enteros; revisa el resultado en «Vista» antes de descargar.' : 'Diferencia visual: ' + pc + ' % (el dibujo se ve igual).'; }
        catch (_) { if (my === seq) dv.textContent = 'No pude comparar el dibujo (el resultado se aplicó igual si lo confirmas).'; }
      }, 120);
    }
    btn.onclick = () => { if (!last) return; if (last.txt === cur.text) { c.flash('ok', 'Ya estaba optimizado.'); return; } const b0 = new Blob([cur.text]).size; c.setText(last.txt); c.flash('ok', 'SVG optimizado: ' + kbs(b0) + ' → ' + kbs(new Blob([last.txt]).size) + '. Puedes deshacerlo.'); c.redraw(); };
    c.body.replaceChildren(t('div', { class: 'tpanel svg-opt' },
      t('p', { class: 'md-info', text: 'Reduce el peso sin cambiar cómo se ve. Verás cuánto ahorras y si el dibujo cambió antes de aplicar.' }),
      chk('Estilos internos → atributos', 'styles', 'op-st', 'Pasa <style>.st0{fill:…}</style> a fill="…" y quita las clases (evita choques entre varios SVG en la misma página).'),
      chk('Fondos rectangulares → <rect>', 'rects', 'op-rc', 'Cambia un trazado «M0 0L400 0L400 400L0 400Z» por <rect width height>.'),
      chk('Compactar comandos y decimales', 'compact', 'op-cp', 'Usa comandos relativos cortos (h, v, c…) y limita los decimales.'), t('label', { class: 'ie-row' }, t('span', { class: 'ie-l', text: 'Precisión' }), precSel),
      chk('Quitar datos sobrantes', 'purge', 'op-pg', 'version, x/y, xml:space, enable-background, xmlns sin uso, clases autogeneradas (sc-…).'),
      chk('Quitar los id que nadie usa', 'ids', 'op-id', 'Desmárcalo si tu página o tu CSS buscan elementos por id.'),
      chk('Limpiar nodos antes', 'clean', 'op-cl', 'Micro-escalones y puntos en línea recta (ver pestaña «Nodos»).'),
      chk('Minificar el código al final', 'minify', 'op-mn', 'Sin sangrías ni saltos de línea.'),
      res, t('div', { class: 'btns' }, btn)));
    calc();
  }

  /* ================= VARIANTES ================= */
  const norm = v => { v = (v || '').trim().toLowerCase(); const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v); return m ? '#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3] : v; };
  function bboxIn(el) {
    const bb = el.getBBox(); let m = null; try { const tl = el.transform && el.transform.baseVal; if (tl && tl.numberOfItems) m = tl.consolidate().matrix; } catch (_) { m = null; }
    if (!m) return { x: bb.x, y: bb.y, x2: bb.x + bb.width, y2: bb.y + bb.height };
    const pts = [[bb.x, bb.y], [bb.x + bb.width, bb.y], [bb.x, bb.y + bb.height], [bb.x + bb.width, bb.y + bb.height]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
    return { x: Math.min(...pts.map(q => q[0])), y: Math.min(...pts.map(q => q[1])), x2: Math.max(...pts.map(q => q[0])), y2: Math.max(...pts.map(q => q[1])) };
  }
  function viewBoxOf(c, root) { const m = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number); if (m.length === 4 && m.every(isFinite) && m[2] > 0 && m[3] > 0) return m; const it = c.intrinsic(root); return [0, 0, it.w, it.h]; }
  const isShapeEl = e => /^(rect|path|polygon|circle|ellipse)$/.test(e.localName);

  /* mide con un clon invisible; detecta el fondo (primer elemento que cubre casi todo el viewBox) */
  function measure(c, doc) {
    const root = doc.documentElement, vb = viewBoxOf(c, root);
    const content = [...root.children].filter(e => e.namespaceURI === SVGNS && !SKIP.has(e.localName));
    if (!content.length) throw new Error('El SVG no tiene dibujo que medir.');
    const wrap = doc.createElementNS(SVGNS, 'g'); content.forEach(e => wrap.append(e)); root.append(wrap);
    const cl = c.inlineClone(doc), host = cl.host; host.style.cssText = 'position:fixed;left:-99999px;top:0;width:800px;height:800px;visibility:hidden;pointer-events:none'; document.body.append(host);
    try {
      const info = content.map(e => { const ce = cl.map.get(e); let b = null; try { b = bboxIn(ce); } catch (_) { b = null; } return { e, b }; });
      let bg = null; const f = info[0];
      if (f && f.b && isShapeEl(f.e) && (f.e.getAttribute('fill') || '') !== 'none' && (f.b.x2 - f.b.x) * (f.b.y2 - f.b.y) >= .98 * vb[2] * vb[3] && f.b.x <= vb[0] + .02 * vb[2] && f.b.y <= vb[1] + .02 * vb[3]) bg = f.e;
      const rest = info.filter(i => i.e !== bg && i.b && isFinite(i.b.x));
      let sw = 0; for (const e of root.querySelectorAll('*')) { const s = e.getAttribute('stroke'); if (s && s !== 'none') sw = Math.max(sw, parseFloat(e.getAttribute('stroke-width') || '1') / 2 || 0); }
      if (!rest.length) throw new Error('No encontré un dibujo visible que medir.');
      const b = { x: Math.min(...rest.map(i => i.b.x)) - sw, y: Math.min(...rest.map(i => i.b.y)) - sw, x2: Math.max(...rest.map(i => i.b.x2)) + sw, y2: Math.max(...rest.map(i => i.b.y2)) + sw };
      return { root, wrap, bg, b, vb, content };
    } finally { host.remove(); }
  }
  function fitBox(c, o) {
    const r = c.parse(c.cur.text); if (r.err) throw new Error('Corrige primero el error de sintaxis.');
    const doc = r.doc, m = measure(c, doc), { root, wrap, bg, b } = m, bw = b.x2 - b.x, bh = b.y2 - b.y;
    if (!(bw > 0 && bh > 0)) throw new Error('El dibujo no tiene tamaño medible.');
    const s = o.sym / Math.max(bw, bh), tx = (o.box - bw * s) / 2 - b.x * s, ty = (o.box - bh * s) / 2 - b.y * s;
    let note = '';
    if (bg) { bg.remove(); }
    wrap.setAttribute('transform', 'translate(' + f4(tx) + ' ' + f4(ty) + ')' + (Math.abs(s - 1) > 1e-6 ? ' scale(' + f4(s) + ')' : ''));
    root.setAttribute('viewBox', '0 0 ' + o.box + ' ' + o.box); root.setAttribute('width', o.box); root.setAttribute('height', o.box); root.removeAttribute('x'); root.removeAttribute('y');
    if (bg && o.keepBg) {
      const rect = doc.createElementNS(SVGNS, 'rect'); rect.setAttribute('width', o.box); rect.setAttribute('height', o.box);
      for (const a of ['fill', 'fill-opacity', 'opacity', 'class', 'style']) if (bg.hasAttribute(a)) rect.setAttribute(a, bg.getAttribute(a));
      root.insertBefore(rect, wrap); note = 'El fondo se rehízo como <rect> de ' + o.box + '×' + o.box + '. ';
    } else if (bg) note = 'Se detectó un fondo y se quitó para dejar solo el símbolo. ';
    else if (o.keepBg && o.makeBg) {
      const rect = doc.createElementNS(SVGNS, 'rect'); rect.setAttribute('width', o.box); rect.setAttribute('height', o.box); rect.setAttribute('fill', o.bgColor || '#ffffff'); root.insertBefore(rect, wrap);
      const pad = (o.box - bw * s) / 2, padV = (o.box - bh * s) / 2; note = 'No tenía fondo: creé uno de ' + (o.bgColor || '#ffffff') + ' con margen alrededor del símbolo (' + f4(Math.min(pad, padV)) + ' unidades como mínimo, ' + Math.round(Math.min(pad, padV) / o.box * 100) + ' % del lado). ';
    }
    else if (o.keepBg) note = 'No encontré un fondo que ajustar (el SVG queda transparente). ';
    return { txt: c.format(doc, true, c.cur.text), note, scale: s };
  }
  /* luminosidad 0–1 de un color #rgb/#rrggbb (si no se entiende, 0 = oscuro) */
  const lumOf = v => { const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(v || '').trim()); if (!m) return 0; let h = m[1]; if (h.length === 3) h = h.replace(/./g, q => q + q); const n = parseInt(h, 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255; return (.2126 * r + .7152 * g + .0722 * b) / 255; };
  /* color de fondo que contrasta con el símbolo: blanco para símbolos oscuros/coloridos, gris muy oscuro para símbolos claros */
  const autoBgColor = doc => { const top = colorsOf(doc)[0]; return top && lumOf(top[0]) > .7 ? '#1f2937' : '#ffffff'; };
  function colorsOf(doc) {
    const n = new Map(); for (const e of doc.documentElement.querySelectorAll('*')) for (const a of ['fill', 'stroke']) { const v = e.getAttribute(a); if (v && v !== 'none' && !/^url\(|^inherit|^currentcolor/i.test(v)) n.set(norm(v), (n.get(norm(v)) || 0) + 1); }
    return [...n.entries()].sort((a, b) => b[1] - a[1]);
  }
  function toCurrentColor(c, color) {
    const r = c.parse(c.cur.text); if (r.err) throw new Error('Corrige primero el error de sintaxis.'); const root = r.doc.documentElement; let n = 0;
    if (color === '__default') { if (!root.hasAttribute('fill')) { root.setAttribute('fill', 'currentColor'); n = 1; } }
    else for (const e of root.querySelectorAll('*')) for (const a of ['fill', 'stroke']) if (norm(e.getAttribute(a)) === color) { e.setAttribute(a, 'currentColor'); n++; }
    return { txt: c.format(r.doc, true, c.cur.text), n };
  }
  function invert(c) {
    const r = c.parse(c.cur.text); if (r.err) throw new Error('Corrige primero el error de sintaxis.'); const doc = r.doc, root = doc.documentElement;
    const m = measure(c, doc);
    if (!m.bg) {                                                           // sin fondo: se crea uno cuadrado con margen (25 % del lado mayor) y se invierte contra él
      const bw = m.b.x2 - m.b.x, bh = m.b.y2 - m.b.y; if (!(bw > 0 && bh > 0)) throw new Error('El dibujo no tiene tamaño medible.');
      const pad = Math.max(bw, bh) * .25, side = Math.max(bw, bh) + 2 * pad, cx = (m.b.x + m.b.x2) / 2, cy = (m.b.y + m.b.y2) / 2, it = c.intrinsic(root);
      const top = colorsOf(doc)[0], bgc = top && lumOf(top[0]) > .7 ? '#1f2937' : '#ffffff';                    // el color «de la página» contra el que se invierte
      const rect = doc.createElementNS(SVGNS, 'rect'); rect.setAttribute('x', f4(cx - side / 2)); rect.setAttribute('y', f4(cy - side / 2)); rect.setAttribute('width', f4(side)); rect.setAttribute('height', f4(side)); rect.setAttribute('fill', bgc); root.insertBefore(rect, m.wrap); m.bg = rect;
      root.setAttribute('viewBox', [cx - side / 2, cy - side / 2, side, side].map(f4).join(' ')); const W = it.w * side / m.vb[2], H = it.h * side / m.vb[3]; root.setAttribute('width', String(+W.toFixed(2))); root.setAttribute('height', String(+H.toFixed(2))); root.removeAttribute('x'); root.removeAttribute('y');
    }
    for (const e of [...m.wrap.children]) root.insertBefore(e, m.wrap); m.wrap.remove(); if (m.bg.parentNode !== root) root.insertBefore(m.bg, root.firstChild);
    const A = norm(m.bg.getAttribute('fill') || '#000000'), others = colorsOf(doc).filter(([k]) => k !== A);
    const B = others.length ? others[0][0] : '#000000', implicit = !others.length;
    if (A === B) throw new Error('El fondo y el símbolo ya tienen el mismo color.');
    let n = 0;
    for (const e of root.querySelectorAll('*')) {
      for (const a of ['fill', 'stroke', 'stop-color']) { const v = norm(e.getAttribute(a)); if (v === A) { e.setAttribute(a, B); n++; } else if (v === B) { e.setAttribute(a, A); n++; } }
      if (implicit && e !== m.bg && isShapeEl(e) && !e.hasAttribute('fill') && !e.closest('defs')) { e.setAttribute('fill', A); n++; }
    }
    return { txt: c.format(doc, true, c.cur.text), n, A, B };
  }
  function renameVariant(name) {
    if (/claro/i.test(name)) return name.replace(/claro/i, m => m === m.toUpperCase() ? 'OSCURO' : m[0] === 'C' ? 'Oscuro' : 'oscuro');
    if (/oscuro/i.test(name)) return name.replace(/oscuro/i, m => m === m.toUpperCase() ? 'CLARO' : m[0] === 'O' ? 'Claro' : 'claro');
    return name.replace(/(\.svgz?)?$/i, '-invertido.svg').replace(/\.svg-invertido/, '-invertido');
  }

  async function syncGeometry(c, master, sec) {
    const g = G(), ps = () => parseFor(master), report = [];
    async function parseFor(d) { if (d.text == null) { const r = await c.readSvg(d.f); d.text = d.orig = r.text; d.enc = r.enc; d.gz = r.gz; } return c.parse(d.text); }
    const M = await ps(); if (M.err) throw new Error('El maestro tiene un error de sintaxis.');
    const mRoot = M.doc.documentElement, mShapes = [...mRoot.querySelectorAll('path,polygon')];
    if (!mShapes.length) throw new Error('El maestro no tiene capas (path o polygon).');
    for (const d of sec) {
      const S = await parseFor(d); if (S.err) { report.push([d, 'tiene un error de sintaxis; se saltó']); continue; }
      const root = S.doc.documentElement, sh = [...root.querySelectorAll('path,polygon')];
      if (sh.length !== mShapes.length) { report.push([d, 'tiene ' + sh.length + ' capas y el maestro ' + mShapes.length + '; no se tocó']); continue; }
      if (sh.some((e, i) => e.localName !== mShapes[i].localName)) { report.push([d, 'sus capas no son del mismo tipo (path / polygon) que las del maestro; no se tocó']); continue; }
      for (const a of ['viewBox', 'width', 'height']) { if (mRoot.hasAttribute(a)) root.setAttribute(a, mRoot.getAttribute(a)); else root.removeAttribute(a); }
      sh.forEach((e, i) => { const k = e.localName === 'path' ? 'd' : 'points'; e.setAttribute(k, mShapes[i].getAttribute(k)); });
      const txt = c.format(S.doc, true, d.text); c.applyTo(d, txt); report.push([d, 'sincronizado (' + sh.length + ' capas; colores intactos)']);
    }
    return report;
  }


  /* ---------- comparar con una referencia / igualar tamaño ---------- */
  function matchTo(c, refText, candText) {
    const R = c.parse(refText), C = c.parse(candText); if (R.err || C.err) throw new Error('Uno de los SVG tiene un error de sintaxis.');
    const mr = measure(c, R.doc), mc = measure(c, C.doc), rw = mr.b.x2 - mr.b.x, rh = mr.b.y2 - mr.b.y, cw = mc.b.x2 - mc.b.x, ch = mc.b.y2 - mc.b.y;
    if (!(rw > 0 && rh > 0 && cw > 0 && ch > 0)) throw new Error('No pude medir el dibujo.');
    const s = Math.min(rw / cw, rh / ch), tx = (mr.b.x + mr.b.x2) / 2 - (mc.b.x + mc.b.x2) / 2 * s, ty = (mr.b.y + mr.b.y2) / 2 - (mc.b.y + mc.b.y2) / 2 * s, root = mc.root, vb = mr.vb;
    if (mc.bg) mc.bg.remove();
    mc.wrap.setAttribute('transform', 'translate(' + f4(tx) + ' ' + f4(ty) + ')' + (Math.abs(s - 1) > 1e-6 ? ' scale(' + f4(s) + ')' : ''));
    root.setAttribute('viewBox', vb.map(f4).join(' '));
    for (const a of ['width', 'height']) { const v = mr.root.getAttribute(a); if (v != null) root.setAttribute(a, v); else root.removeAttribute(a); }
    if (mc.bg) {
      const rect = C.doc.createElementNS(SVGNS, 'rect'); rect.setAttribute('x', f4(vb[0])); rect.setAttribute('y', f4(vb[1])); rect.setAttribute('width', f4(vb[2])); rect.setAttribute('height', f4(vb[3]));
      for (const a of ['fill', 'fill-opacity', 'opacity', 'class', 'style']) if (mc.bg.hasAttribute(a)) rect.setAttribute(a, mc.bg.getAttribute(a));
      root.insertBefore(rect, mc.wrap);
    }
    return c.format(C.doc, true, candText);
  }
  const SIDE = 256;
  async function renderTo(c, text) {
    const r = c.parse(text); if (r.err) throw new Error('error de sintaxis');
    const root = r.doc.documentElement, it = c.intrinsic(root);
    if (!root.hasAttribute('viewBox')) root.setAttribute('viewBox', '0 0 ' + it.w + ' ' + it.h);
    root.setAttribute('width', SIDE); root.setAttribute('height', SIDE);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(r.doc)], { type: 'image/svg+xml' }));
    try {
      const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('no se pudo dibujar')); i.src = url; });
      const cv = document.createElement('canvas'); cv.width = cv.height = SIDE; const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, SIDE, SIDE); x.drawImage(im, 0, 0, SIDE, SIDE); return cv;
    } finally { URL.revokeObjectURL(url); }
  }
  /* bordes = donde cambia el color: dos paletas distintas de la misma forma tienen los mismos bordes */
  function edgeMap(cv) {
    const d = cv.getContext('2d').getImageData(0, 0, SIDE, SIDE).data, E = new Uint8Array(SIDE * SIDE), df = (a, b) => Math.max(Math.abs(d[a] - d[b]), Math.abs(d[a + 1] - d[b + 1]), Math.abs(d[a + 2] - d[b + 2]));
    for (let y = 0; y < SIDE - 1; y++) for (let x = 0; x < SIDE - 1; x++) { const i = (y * SIDE + x) * 4; if (df(i, i + 4) > 28 || df(i, i + SIDE * 4) > 28) E[y * SIDE + x] = 1; }
    return E;
  }
  const dilate = E => { const o = new Uint8Array(E.length); for (let y = 1; y < SIDE - 1; y++) for (let x = 1; x < SIDE - 1; x++) { const i = y * SIDE + x; if (E[i] || E[i - 1] || E[i + 1] || E[i - SIDE] || E[i + SIDE] || E[i - SIDE - 1] || E[i - SIDE + 1] || E[i + SIDE - 1] || E[i + SIDE + 1]) o[i] = 1; } return o; };
  function compareMaps(A, B) {
    const dA = dilate(A), dB = dilate(B); let a = 0, b = 0, ma = 0, mb = 0;
    for (let i = 0; i < A.length; i++) { if (A[i]) { a++; if (dB[i]) ma++; } if (B[i]) { b++; if (dA[i]) mb++; } }
    return a + b === 0 ? 1 : (ma + mb) / (a + b);
  }
  function keyOf(el) {
    const g = G(), n = el.localName, at = k => el.getAttribute(k) || '';
    try {
      if (n === 'path') return 'p:' + g.stringify(g.parsePath(at('d')), { prec: 2 });
      if (n === 'polygon' || n === 'polyline') return n + ':' + g.segsToPoints(g.pointsToSegs(g.parsePoints(at('points')), false), 2);
    } catch (_) { return n + ':?' + at('d'); }
    return n + ':' + ['x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2'].map(k => (+at(k) || 0)).join(',');
  }
  function structure(c, refDoc, candDoc) {
    const q = d => [...d.documentElement.querySelectorAll('path,polygon,polyline,rect,circle,ellipse,line')].filter(e => !e.closest('defs,clipPath,mask,symbol,pattern,marker')).map(keyOf);
    const A = q(refDoc), B = q(candDoc), sameN = A.length === B.length, sortedEq = sameN && [...A].sort().join('\n') === [...B].sort().join('\n'), byIdx = sameN ? A.filter((k, i) => k === B[i]).length : 0;
    const pa = new Set(colorsOf(refDoc).map(x => x[0])), pb = new Set(colorsOf(candDoc).map(x => x[0]));
    return { nA: A.length, nB: B.length, sameN, exact: sameN && byIdx === A.length, sameSet: sortedEq, byIdx, palDiff: pa.size !== pb.size || [...pa].some(k => !pb.has(k)), vbA: (refDoc.documentElement.getAttribute('viewBox') || '').trim(), vbB: (candDoc.documentElement.getAttribute('viewBox') || '').trim() };
  }

  function compareCard(c, say) {
    const t = c.t, docs = c.docs, cur = c.cur, pool = docs.map(d => ({ name: d.f.name, doc: d }));
    const refSel = t('select', { 'aria-label': 'SVG de referencia' }), list = t('div', { class: 'svg-vchecks' }), res = t('div', { class: 'svg-cmpres' });
    const fileA = t('input', { type: 'file', accept: '.svg,.svgz,image/svg+xml', hidden: true }), fileB = t('input', { type: 'file', accept: '.svg,.svgz,image/svg+xml', multiple: true, hidden: true });
    const checked = new Set(); let refIdx = Math.max(0, docs.indexOf(cur));
    const textOf = async it => { if (it.doc) { if (it.doc.text == null) { const r = await c.readSvg(it.doc.f); it.doc.text = it.doc.orig = r.text; it.doc.enc = r.enc; it.doc.gz = r.gz; } return it.doc.text; } return it.text; };
    function fill() {
      refSel.replaceChildren(...pool.map((it, i) => new Option(it.name + (it.doc ? '' : ' (subido)'), i))); refSel.value = String(refIdx);
      list.replaceChildren(...pool.map((it, i) => { if (i === refIdx) return null; const k = t('input', { type: 'checkbox', checked: checked.has(it), onchange: () => { k.checked ? checked.add(it) : checked.delete(it); } }); return t('label', { class: 'svg-check' }, k, ' ' + it.name + (it.doc ? '' : ' (subido)')); }).filter(Boolean));
      if (pool.length < 2) list.append(t('p', { class: 'md-info', text: 'Sube o abre al menos un SVG más para comparar.' }));
    }
    refSel.onchange = () => { refIdx = +refSel.value; checked.delete(pool[refIdx]); fill(); };
    const addFiles = async (files, asRef) => {
      for (const f of files) { try { const r = await c.readSvg(f); const it = { name: f.name, text: r.text, file: f }; pool.push(it); if (asRef) { refIdx = pool.length - 1; } else checked.add(it); } catch (e) { say('err', 'No pude leer «' + f.name + '»: ' + (e.message || e)); } }
      fill();
    };
    fileA.onchange = () => { addFiles([...fileA.files], true); fileA.value = ''; }; fileB.onchange = () => { addFiles([...fileB.files], false); fileB.value = ''; };
    docs.forEach(d => { if (d !== docs[refIdx]) checked.add(pool.find(p => p.doc === d)); });
    fill();

    async function compare() {
      const ref = pool[refIdx], cands = pool.filter((it, i) => i !== refIdx && checked.has(it)); if (!cands.length) { res.replaceChildren(t('p', { class: 'alert warn', text: 'Marca al menos un SVG para comparar con la referencia.' })); return; }
      res.replaceChildren(t('p', { class: 'md-info', text: 'Comparando…' }));
      try {
        const rText = await textOf(ref), R = c.parse(rText); if (R.err) throw new Error('la referencia tiene un error de sintaxis');
        const rCv = await renderTo(c, rText), rE = edgeMap(rCv), blocks = [];
        for (const it of cands) {
          const cText = await textOf(it), C = c.parse(cText);
          if (C.err) { blocks.push(t('div', { class: 'svg-cmpitem' }, t('h4', { text: it.name }), t('p', { class: 'alert err', text: 'Tiene un error de sintaxis; corrígelo en «Código».' }))); continue; }
          const cCv = await renderTo(c, cText), cE = edgeMap(cCv), score = compareMaps(rE, cE), st = structure(c, R.doc, C.doc), pc = Math.round(score * 100);
          const sameBox = st.vbA === st.vbB;
          let kind, head;
          if ((st.exact || st.sameSet) && score >= .9) { kind = 'ok'; head = (st.palDiff ? 'Misma forma, otra paleta de colores' : 'Misma forma y mismos colores') + (st.exact ? ' (las ' + st.nA + ' rutas son idénticas)' : ' (mismas rutas en otro orden)') + (sameBox ? '' : ' · distinto tamaño de lienzo'); }
          else if (score >= .97) { kind = 'ok'; head = 'Se ve igual en forma' + (st.palDiff ? ', con otra paleta' : '') + ' (los trazados no son idénticos, pero coinciden al verlos)'; }
          else if (score >= .85) { kind = 'warn'; head = 'Muy parecida, con pequeñas diferencias de forma'; }
          else { kind = 'err'; head = 'No son la misma forma'; }
          const lines = ['Coincidencia visual de bordes: ' + pc + ' %', 'Capas: referencia ' + st.nA + ' · este ' + st.nB + (st.sameN ? (st.exact ? ' · rutas idénticas capa por capa' : ' · ' + st.byIdx + ' de ' + st.nA + ' capas con la misma ruta') : ' · distinta cantidad'), 'Lienzo (viewBox): ' + (sameBox ? 'igual (' + (st.vbA || 'sin viewBox') + ')' : 'referencia «' + (st.vbA || '—') + '» · este «' + (st.vbB || '—') + '»')];
          const cv = document.createElement('canvas'); cv.width = cv.height = SIDE; cv.className = 'svg-cmpcv';
          const draw = mode => {
            const x = cv.getContext('2d'); x.clearRect(0, 0, SIDE, SIDE);
            if (mode === 'ref') x.drawImage(rCv, 0, 0); else if (mode === 'cand') x.drawImage(cCv, 0, 0);
            else if (mode === 'over') { x.drawImage(rCv, 0, 0); x.globalAlpha = .5; x.drawImage(cCv, 0, 0); x.globalAlpha = 1; }
            else { const im = x.createImageData(SIDE, SIDE), dA = dilate(rE), dB = dilate(cE); for (let i = 0; i < rE.length; i++) { let col = [255, 255, 255]; const a = rE[i], b = cE[i]; if (a && b) col = [90, 90, 90]; else if (a && !dB[i]) col = [225, 40, 40]; else if (b && !dA[i]) col = [30, 90, 230]; else if (a || b) col = [160, 160, 160]; im.data.set([col[0], col[1], col[2], 255], i * 4); } x.putImageData(im, 0, 0); }
          };
          const modes = [['over', 'Superpuestas'], ['diff', 'Diferencias'], ['ref', 'Referencia'], ['cand', 'Este']], mb = t('div', { class: 'btns svg-cmpmodes' });
          modes.forEach(([k, l]) => { const b = t('button', { type: 'button', class: 'btn', text: l, 'aria-pressed': String(k === 'over'), onclick: () => { mb.querySelectorAll('.btn').forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(k); } }); mb.append(b); });
          draw('over');
          const acts = t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn', text: 'Igualar tamaño a la referencia', onclick: async () => {
            try { const nt = matchTo(c, rText, cText); if (it.doc) { c.applyTo(it.doc, nt); if (it.doc === c.cur) c.redraw(); } else it.text = nt; say('ok', '«' + it.name + '» ahora usa el lienzo y la escala de la referencia.'); compare(); } catch (e) { say('err', e.message || String(e)); }
          } }));
          if (!it.doc) acts.append(t('button', { type: 'button', class: 'btn', text: 'Descargar', onclick: () => { const a = t('a', { href: URL.createObjectURL(new Blob([it.text], { type: 'image/svg+xml' })), download: it.name.replace(/\.svgz$/i, '.svg') }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); } }), t('button', { type: 'button', class: 'btn', text: 'Añadir a mi bandeja', onclick: () => { Visor.shell.ingest([new File([it.text], it.name.replace(/\.svgz$/i, '.svg'), { type: 'image/svg+xml' })], { from: c.cur.f.name }); say('ok', '«' + it.name + '» quedó en tu bandeja; márcalo para abrirlo.'); } }));
          blocks.push(t('div', { class: 'svg-cmpitem' }, t('h4', { text: it.name }), t('p', { class: 'alert ' + kind, text: head }), t('div', { class: 'svg-cmpgrid' }, t('div', {}, cv, mb, t('p', { class: 'md-info', text: 'Rojo = solo en la referencia · azul = solo en este · gris = coinciden.' })), t('ul', { class: 'svg-optlog' }, lines.map(x => t('li', { text: x })))), acts));
        }
        res.replaceChildren(...blocks);
      } catch (e) { res.replaceChildren(t('p', { class: 'alert err', text: e.message || String(e) })); }
    }
    const all = t('button', { type: 'button', class: 'btn', text: 'Igualar el tamaño de todos los marcados', onclick: async () => {
      const ref = pool[refIdx], cands = pool.filter((it, i) => i !== refIdx && checked.has(it)); let n = 0;
      try { const rText = await textOf(ref); for (const it of cands) { const nt = matchTo(c, rText, await textOf(it)); if (it.doc) c.applyTo(it.doc, nt); else it.text = nt; n++; } c.redraw && 0; say('ok', n + ' SVG con el lienzo y la escala de «' + ref.name + '». Puedes deshacerlo en cada uno.'); compare(); } catch (e) { say('err', e.message || String(e)); }
    } });
    return t('section', { class: 'svg-vcard' }, t('h3', { text: 'Comparar con una referencia y acomodar el tamaño' }),
      t('p', { class: 'md-info', text: 'Sube un SVG de referencia y otros para comparar. Se superponen y se marcan las diferencias de forma sin importar los colores: sirve para saber si dos SVG son «iguales» y solo cambia la paleta. Luego puedes igualar su lienzo y su escala.' }),
      t('label', { class: 'ie-row' }, t('span', { class: 'ie-l', text: 'Referencia' }), refSel), t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn', text: 'Subir referencia…', onclick: () => fileA.click() }), t('button', { type: 'button', class: 'btn', text: 'Subir SVG a comparar…', onclick: () => fileB.click() }), fileA, fileB),
      list, t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn primary', text: 'Comparar', onclick: compare }), all), res);
  }

  function drawVar(c) {
    const t = c.t, cur = c.cur, p = c.parsed();
    if (p.err) { c.body.replaceChildren(c.errorBox(p)); return; }
    const out = t('div', { 'aria-live': 'polite' }), say = (k, x, extra) => out.replaceChildren(t('div', { class: 'alert ' + k }, t('p', { text: x }), extra || null));
    const run = fn => { try { fn(); } catch (e) { say('err', e.message || String(e)); } };
    const card = (title, desc, ...kids) => t('section', { class: 'svg-vcard' }, t('h3', { text: title }), t('p', { class: 'md-info', text: desc }), ...kids);

    /* 1) encajar en caja estándar */
    const mode = t('select', { 'aria-label': 'Caja' }, [['iso', 'Isotipo / ícono aislado · 180 × 180'], ['logo', 'Logo con fondo · 400 × 400 (símbolo de 180 centrado)'], ['custom', 'Personalizado…']].map(([k, l]) => new Option(l, k)));
    const box = t('input', { type: 'number', min: 8, max: 4096, value: 256, 'aria-label': 'Lado de la caja' }), sym = t('input', { type: 'number', min: 4, max: 4096, value: 180, 'aria-label': 'Lado del símbolo' });
    const mkBg = t('input', { type: 'checkbox', id: 'vr-mkbg', checked: true }), bgCol = t('input', { type: 'color', value: autoBgColor(p.doc), 'aria-label': 'Color del fondo nuevo' });
    const bgRow = t('div', { class: 'svg-nxy-row' }, t('label', { class: 'svg-check', htmlFor: 'vr-mkbg' }, mkBg, ' Si no tiene fondo, crear uno con margen'), t('label', { class: 'svg-nxy' }, 'Color ', bgCol)); mkBg.onchange = () => { bgCol.disabled = !mkBg.checked; };
    const cust = t('div', { class: 'svg-nxy-row', hidden: true }, t('label', { class: 'svg-nxy' }, 'Caja ', box), t('label', { class: 'svg-nxy' }, 'Símbolo ', sym)); mode.onchange = () => { cust.hidden = mode.value !== 'custom'; bgRow.hidden = mode.value === 'iso'; }; bgRow.hidden = mode.value === 'iso';
    const fit = card('Centrar y escalar en una caja estándar', 'Mide el dibujo y lo escala sin deformarlo, centrado en un lienzo cuadrado (viewBox y tamaño incluidos). Si hay un fondo que cubre todo, en «Logo» se rehace del tamaño de la caja; si no hay fondo, se crea uno con margen alrededor del símbolo.', t('label', { class: 'ie-row' }, t('span', { class: 'ie-l', text: 'Tipo' }), mode), cust, bgRow,
      t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn primary', text: 'Encajar en la caja', onclick: () => run(() => {
        const o = mode.value === 'iso' ? { box: 180, sym: 180, keepBg: false } : mode.value === 'logo' ? { box: 400, sym: 180, keepBg: true } : { box: +box.value, sym: Math.min(+sym.value, +box.value), keepBg: true };
        o.makeBg = mkBg.checked && o.keepBg; o.bgColor = bgCol.value;
        if (!(o.box > 0 && o.sym > 0)) throw new Error('Pon medidas válidas.');
        const r = fitBox(c, o); c.setText(r.txt); c.redraw(); c.flash('ok', r.note + 'Listo: ' + o.box + ' × ' + o.box + ', símbolo de ' + o.sym + ' (escala ' + f4(r.scale) + '). Puedes deshacerlo.');
      }) })));

    /* 2) currentColor */
    const cols = colorsOf(p.doc), colSel = t('select', { 'aria-label': 'Color a convertir' }, (cols.length ? cols.map(([k, n]) => new Option(k + ' (' + n + ')', k)) : [new Option('Sin color declarado (negro por defecto)', '__default')]));
    const cc = card('Color adaptable (currentColor)', 'En íconos sin fondo, deja que el color lo ponga el CSS de tu página (propiedad color). Elige qué color pasa a currentColor.', t('label', { class: 'ie-row' }, t('span', { class: 'ie-l', text: 'Color' }), colSel),
      t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn', text: 'Usar currentColor', onclick: () => run(() => { const r = toCurrentColor(c, colSel.value); if (!r.n) throw new Error('No cambié nada.'); c.setText(r.txt); c.redraw(); c.flash('ok', 'Listo: ' + r.n + ' relleno(s) ahora usan currentColor.'); }) })));

    /* 3) variante invertida */
    const inv = card('Generar variante invertida', 'Duplica el logo e intercambia el color del fondo y el del símbolo. El original no cambia. Si el SVG no tiene fondo, se crea uno cuadrado con margen para poder invertirlo.',
      t('div', { class: 'btns' },
        t('button', { type: 'button', class: 'btn', text: 'Crear y añadir a mis archivos', onclick: () => run(() => { const r = invert(c), name = renameVariant(cur.f.name), file = new File([r.txt], name, { type: 'image/svg+xml' }); Visor.shell.ingest([file], { from: cur.f.name }); say('ok', 'Creé «' + name + '» (' + r.A + ' ⇄ ' + r.B + ') y quedó en tu bandeja; márcalo para abrirlo.'); }) }),
        t('button', { type: 'button', class: 'btn', text: 'Descargarla', onclick: () => run(() => { const r = invert(c), name = renameVariant(cur.f.name); const a = t('a', { href: URL.createObjectURL(new Blob([r.txt], { type: 'image/svg+xml' })), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); say('ok', 'Descargada «' + name + '» (' + r.A + ' ⇄ ' + r.B + ').'); }) })));

    /* 4) sincronizar con un maestro */
    const docs = c.docs; let syncCard = null;
    if (docs.length > 1) {
      const ms = t('select', { 'aria-label': 'SVG maestro' }, docs.map((d, i) => new Option(d.f.name, i))); ms.value = String(docs.indexOf(cur));
      const checks = t('div', { class: 'svg-vchecks' });
      const fillChecks = () => { checks.replaceChildren(...docs.filter(d => d !== docs[+ms.value]).map(d => { const i = t('input', { type: 'checkbox', checked: true, 'data-i': docs.indexOf(d) }); return t('label', { class: 'svg-check' }, i, ' ' + d.f.name); })); };
      ms.onchange = fillChecks; fillChecks();
      syncCard = card('Igualar geometría con un maestro', 'Copia el viewBox, el tamaño y las rutas (d / points) del SVG maestro a los demás, capa por capa, y conserva los colores de cada uno. Todos deben tener la misma cantidad de capas.', t('label', { class: 'ie-row' }, t('span', { class: 'ie-l', text: 'Maestro' }), ms), checks,
        t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn primary', text: 'Sincronizar', onclick: async () => {
          const master = docs[+ms.value], sec = [...checks.querySelectorAll('input:checked')].map(i => docs[+i.dataset.i]); if (!sec.length) { say('warn', 'Marca al menos un SVG para sincronizar.'); return; }
          try { const rep = await syncGeometry(c, master, sec); c.status(); say(rep.some(r => /sincronizado/.test(r[1])) ? 'ok' : 'warn', 'Resultado con «' + master.f.name + '» como maestro:', t('ul', { class: 'svg-optlog' }, rep.map(([d, x]) => t('li', { text: d.f.name + ': ' + x })))); } catch (e) { say('err', e.message || String(e)); }
        } })));
    } else syncCard = card('Igualar geometría con un maestro', 'Abre dos o más SVG a la vez (márcalos en la bandeja y elige «Ver y editar SVG») para copiar la geometría de uno a los demás.');

    c.body.replaceChildren(t('div', { class: 'tpanel svg-var' }, compareCard(c, say), fit, cc, inv, syncCard, out));
  }


  /* ================= LIENZO: quitar espacio sobrante y fijar el tamaño final ================= */
  /* mide el contenido visible (sin tocar el SVG real) y devuelve su caja en unidades del dibujo */
  function canvasInfo(c) {
    const r = c.parse(c.cur.text); if (r.err) throw new Error('Corrige primero el error de sintaxis.');
    const m = measure(c, r.doc), it = c.intrinsic(m.root);
    return { b: m.b, hasBg: !!m.bg, vb: m.vb, w: it.w, h: it.h };
  }
  /* o = { mode: 'trim', margin (en % del lado mayor del contenido) } | { mode: 'size', W, H, margin (px) } ; o.bg = ajustar también el fondo */
  function canvasApply(c, o, text) {
    const info = canvasInfo(c), b = info.b, bw = b.x2 - b.x, bh = b.y2 - b.y;
    if (!(bw > 0 && bh > 0)) throw new Error('El dibujo no tiene tamaño medible.');
    const r = c.parse(text || c.cur.text), doc = r.doc, root = doc.documentElement;
    const first = [...root.children].find(e => e.namespaceURI === SVGNS && !SKIP.has(e.localName));
    const bg = info.hasBg ? first : null;
    let box, W, H;
    if (o.mode === 'trim') {
      const mg = Math.max(0, o.margin || 0) / 100 * Math.max(bw, bh);
      box = [b.x - mg, b.y - mg, bw + 2 * mg, bh + 2 * mg];
      W = info.w * box[2] / info.vb[2]; H = info.h * box[3] / info.vb[3];
    } else {
      W = Math.round(o.W); H = Math.round(o.H); const mg = Math.max(0, o.margin || 0);
      if (!(W > 0 && H > 0)) throw new Error('Pon un ancho y un alto válidos.');
      if (W - 2 * mg <= 0 || H - 2 * mg <= 0) throw new Error('El margen es demasiado grande para ese tamaño.');
      const sc = Math.min((W - 2 * mg) / bw, (H - 2 * mg) / bh), vw = W / sc, vh = H / sc, cx = (b.x + b.x2) / 2, cy = (b.y + b.y2) / 2;
      box = [cx - vw / 2, cy - vh / 2, vw, vh];
    }
    root.setAttribute('viewBox', box.map(f4).join(' '));
    root.setAttribute('width', String(+W.toFixed(2))); root.setAttribute('height', String(+H.toFixed(2)));
    root.removeAttribute('x'); root.removeAttribute('y');
    let note = '';
    if (bg && o.bg !== false) {
      if (bg.localName === 'rect') { bg.setAttribute('x', f4(box[0])); bg.setAttribute('y', f4(box[1])); bg.setAttribute('width', f4(box[2])); bg.setAttribute('height', f4(box[3])); bg.removeAttribute('transform'); note = 'El fondo se ajustó al nuevo lienzo. '; }
      else note = 'Hay un fondo que no es un rectángulo: no lo pude ajustar. ';
    }
    return { txt: c.format(doc, true, c.cur.text), note, box, W, H, content: [bw, bh] };
  }

  function drawCanvas(c) {
    const t = c.t, cur = c.cur, p = c.parsed();
    if (p.err) { c.body.replaceChildren(c.errorBox(p)); return; }
    let info; try { info = canvasInfo(c); } catch (e) { c.body.replaceChildren(t('p', { class: 'alert err', text: e.message || String(e) })); return; }
    const b = info.b, bw = b.x2 - b.x, bh = b.y2 - b.y, vb = info.vb, num = (v, d = 2) => String(+(+v).toFixed(d));
    const free = [b.x - vb[0], b.y - vb[1], vb[0] + vb[2] - b.x2, vb[1] + vb[3] - b.y2].map(v => Math.round(v / (vb[2] || 1) * 1000) / 10);
    const out = t('div', { 'aria-live': 'polite' }), say = (k, x) => out.replaceChildren(t('p', { class: 'alert ' + k, text: x }));
    const run = fn => { try { fn(); } catch (e) { say('err', e.message || String(e)); } };
    const card = (title, desc, ...kids) => t('section', { class: 'svg-vcard' }, t('h3', { text: title }), t('p', { class: 'md-info', text: desc }), ...kids);
    const nin = (lbl, val, min, max, step, id) => { const i = t('input', { type: 'number', min, max, step, value: val, id, 'aria-label': lbl }); return [t('label', { class: 'svg-nxy', htmlFor: id }, lbl + ' ', i), i]; };
    const thumb = (txt, label) => { const img = t('img', { alt: label, class: 'cv-img', src: URL.createObjectURL(new Blob([txt], { type: 'image/svg+xml' })) }); img.addEventListener('load', () => URL.revokeObjectURL(img.src)); return t('figure', { class: 'cv-fig' }, t('div', { class: 'cv-box bg-checker' }, img), t('figcaption', { text: label })); };
    const prev = t('div', { class: 'cv-prev' });
    const showPrev = fn => { try { const r = fn(); prev.replaceChildren(thumb(c.cur.text, 'Ahora'), thumb(r.txt, 'Después: ' + num(r.W) + ' × ' + num(r.H) + ' px')); out.replaceChildren(); return r; } catch (e) { prev.replaceChildren(); say('err', e.message || String(e)); return null; } };

    /* 1) quitar el espacio sobrante */
    const [mgL, mg] = nin('Margen (% del dibujo)', 0, 0, 50, 1, 'cv-mg'), bgK = t('input', { type: 'checkbox', id: 'cv-bgk', checked: true });
    const trimOpts = () => ({ mode: 'trim', margin: +mg.value || 0, bg: bgK.checked });
    const trimCard = card('Quitar el espacio sobrante', 'Mide lo que realmente se ve y ajusta el lienzo (viewBox) a eso. Úsalo después de borrar letras o piezas. El dibujo no se mueve ni se deforma, y mantiene la misma escala en pantalla.',
      t('p', { class: 'md-info', text: 'Espacio libre ahora: izquierda ' + free[0] + ' %, arriba ' + free[1] + ' %, derecha ' + free[2] + ' %, abajo ' + free[3] + ' % (del ancho del lienzo).' }),
      t('div', { class: 'svg-nxy-row' }, mgL), t('label', { class: 'svg-check', htmlFor: 'cv-bgk' }, bgK, ' Ajustar también el fondo, si hay uno'),
      t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn', text: 'Ver cómo quedaría', onclick: () => showPrev(() => canvasApply(c, trimOpts())) }),
        t('button', { type: 'button', class: 'btn primary', text: 'Recortar al contenido', onclick: () => run(() => { const r = canvasApply(c, trimOpts()); c.setText(r.txt); c.redraw(); c.flash('ok', r.note + 'Lienzo ajustado al contenido: ' + num(r.W) + ' × ' + num(r.H) + '. Puedes deshacerlo.'); }) })));

    /* 2) tamaño final en píxeles */
    const [wL, wI] = nin('Ancho (px)', Math.max(16, Math.round(info.w)) || 256, 1, 8192, 1, 'cv-w'), [hL, hI] = nin('Alto (px)', Math.max(16, Math.round(info.h)) || 256, 1, 8192, 1, 'cv-h'), [mL, mI] = nin('Margen (px)', 0, 0, 2048, 1, 'cv-m');
    const ratio = t('select', { 'aria-label': 'Proporción' }, [['draw', 'Alto automático (la proporción del dibujo)'], ['sq', 'Cuadrado (alto = ancho)'], ['free', 'Ancho y alto libres']].map(([k, l]) => new Option(l, k)));
    const bg2 = t('input', { type: 'checkbox', id: 'cv-bg2', checked: true });
    const sync = () => {
      const m = +mI.value || 0, W = +wI.value || 0;
      if (ratio.value === 'sq') hI.value = W; else if (ratio.value === 'draw') hI.value = Math.max(1, Math.round((W - 2 * m) * bh / bw + 2 * m));
      hI.disabled = ratio.value !== 'free';
    };
    const sizeOpts = () => ({ mode: 'size', W: +wI.value, H: +hI.value, margin: +mI.value || 0, bg: bg2.checked });
    const upd = () => { sync(); showPrev(() => canvasApply(c, sizeOpts())); };
    [wI, mI].forEach(i => i.addEventListener('input', upd)); hI.addEventListener('input', () => showPrev(() => canvasApply(c, sizeOpts()))); ratio.onchange = upd;
    const presets = t('div', { class: 'btns cv-pre' }, ...[16, 24, 32, 48, 64, 128, 256, 512].map(n => t('button', { type: 'button', class: 'btn', text: n + ' px', onclick: () => { wI.value = n; upd(); } })));
    const sizeCard = card('Tamaño final en píxeles', 'Escribe cuánto quieres que mida el SVG. Se escala el dibujo hasta llenar ese tamaño sin deformarlo y se centra, con el margen que pongas. Sirve para dejar todos los logos de la misma medida.',
      t('label', { class: 'ie-row' }, t('span', { class: 'ie-l', text: 'Proporción' }), ratio), t('div', { class: 'svg-nxy-row' }, wL, hL, mL), presets,
      t('label', { class: 'svg-check', htmlFor: 'cv-bg2' }, bg2, ' Ajustar también el fondo, si hay uno'),
      t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn primary', text: 'Aplicar este tamaño', onclick: () => run(() => { sync(); const r = canvasApply(c, sizeOpts()); c.setText(r.txt); c.redraw(); c.flash('ok', r.note + 'Listo: ' + num(r.W) + ' × ' + num(r.H) + ' px, centrado. Puedes deshacerlo.'); }) })));
    sync();
    c.body.replaceChildren(t('div', { class: 'tpanel svg-panel svg-vtab' },
      t('p', { class: 'md-info', text: 'Lienzo actual: viewBox ' + vb.map(v => num(v)).join(' ') + ' · ' + num(info.w) + ' × ' + num(info.h) + ' px · el dibujo ocupa ' + num(bw) + ' × ' + num(bh) + ' unidades' + (info.hasBg ? ' (tiene un fondo)' : '') + '.' }), trimCard, sizeCard, prev, out));
  }
  window.__svgCanvasTrim = c => { const r = canvasApply(c, { mode: 'trim', margin: 0 }); c.setText(r.txt); c.redraw(); return r; };
  /* lo usa el visor: caja del dibujo real (sin espacio vacío ni fondo) y recorte del lienzo con margen (en % del lado mayor) */
  const contentBox = c => { const i = canvasInfo(c); return { b: i.b, hasBg: i.hasBg, vb: i.vb }; };
  const trimCanvas = (c, margin) => { const r = canvasApply(c, { mode: 'trim', margin: margin || 0 }); c.setText(r.txt); c.redraw(); return r; };
  window.__svgTabs = { nodes: drawNodes, opt: drawOpt, var: drawVar, canvas: drawCanvas, contentBox, trimCanvas };
})();
