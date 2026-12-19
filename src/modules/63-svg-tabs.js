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
    let sel = null, segs = null, selSeg = -1, readErr = '', cl = null, drag = null, lastTap = { i: -1, t: 0 };
    const O = { merge: 1.5, collinear: true, snap: false, smooth: false, tol: 1, scope: 'sel', dragSnap: false };
    const load = el => { sel = el; segs = null; selSeg = -1; readErr = ''; if (!el) return; try { segs = readSegs(el); } catch (e) { readErr = e.message; } };
    load(shapes()[Math.min(cur.nsel || 0, shapes().length - 1)]);

    const v = c.viewer({ onLayout: place, ref: true });
    const ovl = document.createElementNS(SVGNS, 'svg'); ovl.setAttribute('class', 'svg-nodes-ovl'); v.inner.append(ovl);
    const picker = t('select', { 'aria-label': 'Trazado a editar', class: 'svg-npick' }), insp = t('div', { class: 'svg-ninsp' }), cleanBox = t('div', { class: 'svg-nclean' }), jagBox = t('div');
    const hint = t('p', { class: 'md-info', text: 'Toca un trazado para elegirlo. Arrastra sus nodos para moverlos; doble clic (o Supr) borra el nodo; toca un «+» en medio de un tramo para agregar ahí un nodo (y arrástralo al instante).' });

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

    function place() {
      ovl.replaceChildren(); if (!cl || !sel || !segs) return;
      const el = cl.map.get(sel), m = el && el.getScreenCTM(); if (!m) return;
      const b = v.inner.getBoundingClientRect(), P = (x, y) => [m.a * x + m.c * y + m.e - b.left, m.b * x + m.d * y + m.f - b.top];
      const ns = nodeSegs(); if (ns.length > 3000) { ovl.append(Object.assign(document.createElementNS(SVGNS, 'text'), { textContent: 'Demasiados nodos para dibujarlos (' + ns.length + '): usa la limpieza.' })); return; }
      const mk = (tag, at) => { const e = document.createElementNS(SVGNS, tag); for (const k in at) e.setAttribute(k, at[k]); ovl.append(e); return e; };
      let prev = null;
      segs.forEach((s, i) => {
        if (s.c === 'Z') return;
        const e = g.endOf(s), showCtl = i === selSeg || i === selSeg + 1;
        if (showCtl && prev) {
          if (s.c === 'C') { const a = P(s.p[0], s.p[1]), z = P(s.p[2], s.p[3]), pe = P(prev[0], prev[1]), ee = P(e[0], e[1]); mk('line', { x1: pe[0], y1: pe[1], x2: a[0], y2: a[1], class: 'ctl-l' }); mk('line', { x1: ee[0], y1: ee[1], x2: z[0], y2: z[1], class: 'ctl-l' }); ctl(a, i, 0); ctl(z, i, 2); }
          if (s.c === 'Q') { const a = P(s.p[0], s.p[1]), pe = P(prev[0], prev[1]), ee = P(e[0], e[1]); mk('line', { x1: pe[0], y1: pe[1], x2: a[0], y2: a[1], class: 'ctl-l' }); mk('line', { x1: ee[0], y1: ee[1], x2: a[0], y2: a[1], class: 'ctl-l' }); ctl(a, i, 0); }
        }
        prev = e;
      });
      function ctl(pt, i, k) { const h = mk('rect', { x: pt[0] - 4, y: pt[1] - 4, width: 8, height: 8, class: 'ctl-h', transform: 'rotate(45 ' + pt[0] + ' ' + pt[1] + ')' }); h.addEventListener('pointerdown', ev => startDrag(ev, i, 'c', k)); }
      if (ns.length <= 600) {                                           // «+» en la mitad de cada tramo: tocarlo agrega un nodo justo ahí
        let pe = null;
        segs.forEach((s, k) => {
          if (s.c === 'M') { pe = g.endOf(s); return; }
          let mp = null;
          if (s.c === 'Z') { let j = k; while (j > 0 && segs[j].c !== 'M') j--; if (pe) mp = mid(pe, g.endOf(segs[j])); }
          else if (pe) {
            const e = g.endOf(s);
            if (s.c === 'L') mp = mid(pe, e);
            else if (s.c === 'C') { const q = (a, b, c2, d) => (a + 3 * b + 3 * c2 + d) / 8; mp = [q(pe[0], s.p[0], s.p[2], s.p[4]), q(pe[1], s.p[1], s.p[3], s.p[5])]; }
            else if (s.c === 'Q') { const q = (a, b, d) => (a + 2 * b + d) / 4; mp = [q(pe[0], s.p[0], s.p[2]), q(pe[1], s.p[1], s.p[3])]; }
          }
          if (s.c !== 'Z') pe = g.endOf(s);
          if (!mp || s.c === 'A') return;
          const pt = P(mp[0], mp[1]), gp = document.createElementNS(SVGNS, 'g'); gp.setAttribute('class', 'mid-h'); ovl.append(gp);
          const ci = document.createElementNS(SVGNS, 'circle'); ci.setAttribute('cx', pt[0]); ci.setAttribute('cy', pt[1]); ci.setAttribute('r', 7); gp.append(ci);
          const pl = document.createElementNS(SVGNS, 'path'); pl.setAttribute('d', 'M' + (pt[0] - 3.5) + ' ' + pt[1] + 'h7M' + pt[0] + ' ' + (pt[1] - 3.5) + 'v7'); gp.append(pl);
          const title = document.createElementNS(SVGNS, 'title'); title.textContent = 'Agregar un nodo aquí'; gp.append(title);
          gp.addEventListener('pointerdown', ev => { if (ev.button && ev.button !== 0) return; ev.stopPropagation(); ev.preventDefault(); if (splitSeg(k, true)) startDrag(ev, k, 'n'); });
        });
      }
      segs.forEach((s, i) => {
        if (s.c === 'Z') return; const e = g.endOf(s), pt = P(e[0], e[1]);
        const h = mk('circle', { cx: pt[0], cy: pt[1], r: i === selSeg ? 6.5 : 5, class: 'nd-h' + (i === selSeg ? ' on' : '') + (s.c === 'M' ? ' first' : '') });
        h.addEventListener('pointerdown', ev => {
          const now = Date.now();                                                        // doble toque/clic = borrar (place() rehace los círculos, así que no sirve el evento dblclick)
          if (lastTap.i === i && now - lastTap.t < 380) { ev.preventDefault(); ev.stopPropagation(); lastTap = { i: -1, t: 0 }; delSeg(i); return; }
          lastTap = { i, t: now }; startDrag(ev, i, 'n');
        });
      });
    }

    /* ---- arrastrar ---- */
    function startDrag(ev, i, kind, k) {
      if (ev.button && ev.button !== 0) return;
      ev.stopPropagation(); ev.preventDefault();
      const base = clone(segs), p0 = toLocal(ev.clientX, ev.clientY); if (!p0) return;
      const pos = kind === 'n' ? g.endOf(base[i]) : [base[i].p[k], base[i].p[k + 1]], off = [pos[0] - p0[0], pos[1] - p0[1]];
      selSeg = i; drag = { moved: false }; inspector();
      const subOf = idx => { let a = idx; while (a > 0 && base[a].c !== 'M') a--; let b = idx; while (b + 1 < base.length && base[b + 1].c !== 'M') b++; return [a, b]; };
      const mv = e2 => {
        const q = toLocal(e2.clientX, e2.clientY); if (!q) return;
        let nx = q[0] + off[0], ny = q[1] + off[1]; if (O.dragSnap) { nx = Math.round(nx); ny = Math.round(ny); }
        if (!drag.moved && Math.hypot(e2.clientX - ev.clientX, e2.clientY - ev.clientY) < 3) return;
        drag.moved = true; segs = clone(base);
        if (kind === 'c') { segs[i].p[k] = nx; segs[i].p[k + 1] = ny; }
        else {
          const dx = nx - pos[0], dy = ny - pos[1], [a, b] = subOf(i), todo = [i];
          const orig = g.endOf(base[i]); const first = a, last = b;                         // un nodo que coincide con el inicio del subtrazado se mueve junto
          if (i === first && base[last].c !== 'Z') { const e = g.endOf(base[last]); if (last !== first && Math.hypot(e[0] - orig[0], e[1] - orig[1]) < 1e-9) todo.push(last); }
          if (i === last && last !== first) { const e = g.endOf(base[first]); if (Math.hypot(e[0] - orig[0], e[1] - orig[1]) < 1e-9) todo.push(first); }
          if (base[last].c === 'Z' && i === last - 1 && last - 1 !== first) { const e = g.endOf(base[first]); if (Math.hypot(e[0] - orig[0], e[1] - orig[1]) < 1e-9) todo.push(first); }
          for (const j of new Set(todo)) {
            const s = segs[j], n = s.p.length; s.p[n - 2] += dx; s.p[n - 1] += dy;
            if (s.c === 'C') { s.p[2] += dx; s.p[3] += dy; }
            const nx2 = segs[j + 1]; if (nx2 && nx2.c === 'C') { nx2.p[0] += dx; nx2.p[1] += dy; }
          }
        }
        const el = cl.map.get(sel); if (el) writeSegs(el, segs, 3);
        place();
      };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); if (drag && drag.moved) { writeSegs(sel, segs); commit(false); } drag = null; place(); inspector(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
      place();
    }

    /* ---- guardar cambios en el SVG ---- */
    function commit(repaint) {
      c.setText(c.ser(doc, cur.text), { doc });
      if (repaint) { paint(); }
      c.status(); fillPicker();
    }
    function delSeg(i) {
      const s = segs[i]; if (!s || s.c === 'Z') return;
      const total = nodeSegs().length;
      if (sel.localName === 'polygon' && total <= 3) { c.flash('warn', 'Un polígono necesita al menos 3 nodos.'); return; }
      if (total <= 2 && sel.localName !== 'path') { c.flash('warn', 'Quedarían menos de 2 nodos.'); return; }
      if (s.c === 'M') { const nx = segs[i + 1]; if (nx && nx.c !== 'Z' && nx.c !== 'M') segs.splice(i, 2, { c: 'M', p: g.endOf(nx) }); else segs.splice(i, 1); }
      else segs.splice(i, 1);
      segs = segs.filter((q, idx, a) => !(q.c === 'M' && (!a[idx + 1] || a[idx + 1].c === 'M' || a[idx + 1].c === 'Z')) && !(q.c === 'Z' && a[idx - 1] && a[idx - 1].c === 'Z'));
      if (!segs.length) { c.flash('warn', 'Borraste todos los nodos; usa «Deshacer» para recuperarlos.'); }
      writeSegs(sel, segs); selSeg = Math.min(i, segs.length - 1); if (segs[selSeg] && segs[selSeg].c === 'Z') selSeg--; commit(true); place(); inspector();
    }
    /* parte el tramo segs[k] (el que llega al nodo k, o el cierre Z) en dos; el nodo nuevo queda en el índice k */
    function splitSeg(k, silent) {
      const s0 = segs[k]; if (!s0 || s0.c === 'M') return false;
      let j = k; while (j > 0 && segs[j].c !== 'M') j--;
      const a = g.endOf(segs[k - 1]);
      if (s0.c === 'Z') segs.splice(k, 0, { c: 'L', p: mid(a, g.endOf(segs[j])) });
      else if (s0.c === 'L') segs.splice(k, 0, { c: 'L', p: mid(a, s0.p) });
      else if (s0.c === 'C') {
        const p1 = [s0.p[0], s0.p[1]], p2 = [s0.p[2], s0.p[3]], p3 = [s0.p[4], s0.p[5]], a1 = mid(a, p1), b1 = mid(p1, p2), c1 = mid(p2, p3), a2 = mid(a1, b1), b2 = mid(b1, c1), m = mid(a2, b2);
        segs.splice(k, 1, { c: 'C', p: [...a1, ...a2, ...m] }, { c: 'C', p: [...b2, ...c1, ...p3] });
      } else if (s0.c === 'Q') {
        const p1 = [s0.p[0], s0.p[1]], p2 = [s0.p[2], s0.p[3]], a1 = mid(a, p1), b1 = mid(p1, p2), m = mid(a1, b1);
        segs.splice(k, 1, { c: 'Q', p: [...a1, ...m] }, { c: 'Q', p: [...b1, ...p2] });
      } else { if (!silent) c.flash('warn', 'No sé partir un arco (A) en dos; conviértelo primero.'); return false; }
      writeSegs(sel, segs); selSeg = k; commit(true); place(); inspector(); return true;
    }
    /* «antes» = en el tramo que llega al nodo elegido; «después» = en el tramo que sale de él */
    function insertNear(after) {
      const i = selSeg, s0 = segs[i]; if (!s0 || s0.c === 'Z') { c.flash('warn', 'Elige primero un nodo.'); return; }
      if (after) {
        const nx = segs[i + 1]; if (!nx || nx.c === 'M') { c.flash('warn', 'Ese nodo es el final del trazado: no hay tramo después.'); return; }
        splitSeg(i + 1);
      } else if (s0.c === 'M') {
        let z = i + 1; while (z < segs.length && segs[z].c !== 'M' && segs[z].c !== 'Z') z++;
        if (segs[z] && segs[z].c === 'Z') splitSeg(z); else c.flash('warn', 'Ese nodo es el inicio del trazado: no hay tramo antes.');
      } else splitSeg(i);
    }
    const insertAfter = () => insertNear(true);

    /* ---- panel derecho ---- */
    function inspector() {
      const kids = [];
      if (readErr) kids.push(t('p', { class: 'alert err', text: 'No pude leer este trazado: ' + readErr }));
      else if (segs) {
        const ns = nodeSegs(), idx = ns.findIndex(([, i]) => i === selSeg);
        kids.push(t('p', { class: 'md-info', text: ns.length + ' nodos' + (idx >= 0 ? ' · nodo ' + (idx + 1) + ' seleccionado' : ' · ningún nodo seleccionado') }));
        if (idx >= 0) {
          const e = g.endOf(segs[selSeg]), setXY = (k, val) => { if (!isFinite(val)) return; const s = segs[selSeg], n = s.p.length, d = val - s.p[n - 2 + k]; s.p[n - 2 + k] = val; if (s.c === 'C') s.p[2 + k] += d; const nx = segs[selSeg + 1]; if (nx && nx.c === 'C') nx.p[k] += d; writeSegs(sel, segs); commit(true); place(); };
          const mkIn = (lbl, k) => { const i = t('input', { type: 'number', step: '0.1', value: String(+e[k].toFixed(3)), 'aria-label': lbl }); i.addEventListener('change', () => setXY(k, parseFloat(i.value))); return t('label', { class: 'svg-nxy' }, lbl + ' ', i); };
          kids.push(t('div', { class: 'svg-nxy-row' }, mkIn('X', 0), mkIn('Y', 1)));
          kids.push(t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn', text: 'Borrar nodo', onclick: () => delSeg(selSeg) }), t('button', { type: 'button', class: 'btn', text: 'Insertar antes', title: 'Agrega un nodo en el tramo que llega a este nodo', onclick: () => insertNear(false) }), t('button', { type: 'button', class: 'btn', text: 'Insertar después', title: 'Agrega un nodo en el tramo que sale de este nodo', onclick: () => insertNear(true) })));
        }
        const dsn = t('input', { type: 'checkbox', id: 'nd-snap', checked: O.dragSnap, onchange: () => { O.dragSnap = dsn.checked; } });
        kids.push(t('label', { class: 'svg-check', htmlFor: 'nd-snap' }, dsn, ' Al arrastrar, pegar a números enteros'));
      }
      insp.replaceChildren(...kids);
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
    const pick2 = t('select', { 'aria-label': 'Trazado a editar', class: 'svg-npick' }), hudInfo = t('span', { class: 'svg-hudinfo' });
    const step = d => { const all = shapes(), i = all.indexOf(sel); if (!all.length) return; choose(all[(i + d + all.length) % all.length]); pick2.value = picker.value; };
    pick2.onchange = () => { picker.value = pick2.value; choose(shapes()[+pick2.value]); };
    const hudSnap = t('input', { type: 'checkbox', 'aria-label': 'Pegar a enteros', onchange: () => { O.dragSnap = hudSnap.checked; } }), hudOp = t('input', { type: 'range', min: 0, max: 1, step: .01, 'aria-label': 'Opacidad de la referencia', hidden: !cur.ref });
    if (cur.ref) { hudOp.value = cur.ref.opacity; hudOp.oninput = () => { cur.ref.opacity = +hudOp.value; v.layout(); }; }
    const hud = t('div', { class: 'svg-fshud' },
      t('button', { type: 'button', class: 'btn', text: '◀', title: 'Trazado anterior', 'aria-label': 'Trazado anterior', onclick: () => step(-1) }), pick2, t('button', { type: 'button', class: 'btn', text: '▶', title: 'Trazado siguiente', 'aria-label': 'Trazado siguiente', onclick: () => step(1) }), hudInfo,
      t('button', { type: 'button', class: 'btn', text: 'Borrar nodo', onclick: () => delSeg(selSeg) }), t('button', { type: 'button', class: 'btn', text: 'Insertar antes', onclick: () => insertNear(false) }), t('button', { type: 'button', class: 'btn', text: 'Insertar después', onclick: () => insertNear(true) }), t('button', { type: 'button', class: 'btn', text: 'Deshacer', onclick: () => c.undo() }),
      t('label', { class: 'svg-check' }, hudSnap, ' Enteros'), cur.ref ? t('label', { class: 'svg-check' }, 'Ref. ', hudOp) : null,
      t('button', { type: 'button', class: 'btn primary', text: 'Salir', onclick: () => setFs(false) }));
    const syncHud = () => { pick2.replaceChildren(...[...picker.options].map(o => new Option(o.text, o.value))); pick2.value = picker.value; const n = segs ? nodeSegs().length : 0; hudInfo.textContent = n + ' nodos'; hudSnap.checked = O.dragSnap; };
    const _insp = inspector; inspector = function () { _insp(); syncHud(); };
    const _fp = fillPicker; fillPicker = function () { _fp(); syncHud(); };
    const side = t('div', { class: 'svg-nside' }, fsBtn, picker, jagBox, insp, cleanBox, hint);
    c.body.replaceChildren(t('div', { class: 'tpanel svg-nodes' }, t('div', { class: 'svg-nmain' }, v.el, hud), side));
    fillPicker(); paint(); inspector(); cleanUi(); jag();
    const kd = e => {
      if (!document.body.contains(side)) { document.removeEventListener('keydown', kd); return; }
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName)) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selSeg >= 0) { e.preventDefault(); delSeg(selSeg); }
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
    else if (o.keepBg) note = 'No encontré un fondo que ajustar (el SVG queda transparente). ';
    return { txt: c.format(doc, true, c.cur.text), note, scale: s };
  }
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
    const m = measure(c, doc); if (!m.bg) throw new Error('No encontré un fondo (un primer elemento que cubra todo el dibujo); no hay dos colores que intercambiar.');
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
    const cust = t('div', { class: 'svg-nxy-row', hidden: true }, t('label', { class: 'svg-nxy' }, 'Caja ', box), t('label', { class: 'svg-nxy' }, 'Símbolo ', sym)); mode.onchange = () => { cust.hidden = mode.value !== 'custom'; };
    const fit = card('Centrar y escalar en una caja estándar', 'Mide el dibujo y lo escala sin deformarlo, centrado en un lienzo cuadrado (viewBox y tamaño incluidos). Si hay un fondo que cubre todo, en «Logo» se rehace del tamaño de la caja.', t('label', { class: 'ie-row' }, t('span', { class: 'ie-l', text: 'Tipo' }), mode), cust,
      t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn primary', text: 'Encajar en la caja', onclick: () => run(() => {
        const o = mode.value === 'iso' ? { box: 180, sym: 180, keepBg: false } : mode.value === 'logo' ? { box: 400, sym: 180, keepBg: true } : { box: +box.value, sym: Math.min(+sym.value, +box.value), keepBg: true };
        if (!(o.box > 0 && o.sym > 0)) throw new Error('Pon medidas válidas.');
        const r = fitBox(c, o); c.setText(r.txt); c.redraw(); c.flash('ok', r.note + 'Listo: ' + o.box + ' × ' + o.box + ', símbolo de ' + o.sym + ' (escala ' + f4(r.scale) + '). Puedes deshacerlo.');
      }) })));

    /* 2) currentColor */
    const cols = colorsOf(p.doc), colSel = t('select', { 'aria-label': 'Color a convertir' }, (cols.length ? cols.map(([k, n]) => new Option(k + ' (' + n + ')', k)) : [new Option('Sin color declarado (negro por defecto)', '__default')]));
    const cc = card('Color adaptable (currentColor)', 'En íconos sin fondo, deja que el color lo ponga el CSS de tu página (propiedad color). Elige qué color pasa a currentColor.', t('label', { class: 'ie-row' }, t('span', { class: 'ie-l', text: 'Color' }), colSel),
      t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn', text: 'Usar currentColor', onclick: () => run(() => { const r = toCurrentColor(c, colSel.value); if (!r.n) throw new Error('No cambié nada.'); c.setText(r.txt); c.redraw(); c.flash('ok', 'Listo: ' + r.n + ' relleno(s) ahora usan currentColor.'); }) })));

    /* 3) variante invertida */
    const inv = card('Generar variante invertida', 'Duplica el logo e intercambia el color del fondo y el del símbolo. El original no cambia.',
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
  window.__svgTabs = { nodes: drawNodes, opt: drawOpt, var: drawVar, canvas: drawCanvas };
})();
