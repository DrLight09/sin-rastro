/* Acción: editar una imagen — recortar en formas, quitar el fondo y convertirla en SVG.
   Todo ocurre en un <canvas> de esta página; nada se sube. Las imágenes que salen de aquí no llevan EXIF ni otros metadatos. */
(() => {
  'use strict';
  const t = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'style') e.style.cssText = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e) { try { e[k] = v; } catch (_) { e.setAttribute(k, v); } } else e.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  };
  const MAXPX = 6000 * 6000, kb = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  const toBlob = (c, type, q) => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('el navegador no pudo crear la imagen')), type, q));
  const save = (blob, name) => { const u = URL.createObjectURL(blob), a = t('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); };
  const baseName = n => n.replace(/\.[^.]+$/, '');

  /* ---------- formas (en una caja 0..1) ---------- */
  const poly = pts => { const p = new Path2D(); pts.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath(); return p; };
  const regular = (n, rot = -Math.PI / 2) => poly(Array.from({ length: n }, (_, i) => [.5 + .5 * Math.cos(rot + i * 2 * Math.PI / n), .5 + .5 * Math.sin(rot + i * 2 * Math.PI / n)]));
  const star = n => poly(Array.from({ length: n * 2 }, (_, i) => { const r = i % 2 ? .22 : .5, a = -Math.PI / 2 + i * Math.PI / n; return [.5 + r * Math.cos(a), .5 + r * Math.sin(a)]; }));
  const SHAPES = {
    circle: { label: 'Círculo', ratio: 1, path: () => { const p = new Path2D(); p.arc(.5, .5, .5, 0, Math.PI * 2); return p; } },
    ellipse: { label: 'Óvalo', ratio: 0, path: () => { const p = new Path2D(); p.ellipse(.5, .5, .5, .5, 0, 0, Math.PI * 2); return p; } },
    square: { label: 'Cuadrado', ratio: 1, path: () => { const p = new Path2D(); p.rect(0, 0, 1, 1); return p; } },
    rect: { label: 'Rectángulo', ratio: 0, path: () => { const p = new Path2D(); p.rect(0, 0, 1, 1); return p; } },
    rounded: { label: 'Esquinas redondeadas', ratio: 0, radius: true, path: (w, h, r) => { const p = new Path2D(), rr = Math.min(r, .5) * Math.min(w, h); p.roundRect(0, 0, w, h, rr); p.__abs = true; return p; } },
    squircle: { label: 'Squircle (iOS)', ratio: 1, path: () => { const p = new Path2D(), n = 5; for (let i = 0; i <= 120; i++) { const a = i / 120 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), x = .5 + .5 * Math.sign(c) * Math.abs(c) ** (2 / n), y = .5 + .5 * Math.sign(s) * Math.abs(s) ** (2 / n); i ? p.lineTo(x, y) : p.moveTo(x, y); } p.closePath(); return p; } },
    triangle: { label: 'Triángulo', ratio: 0, path: () => poly([[.5, 0], [1, 1], [0, 1]]) },
    diamond: { label: 'Rombo', ratio: 0, path: () => poly([[.5, 0], [1, .5], [.5, 1], [0, .5]]) },
    pentagon: { label: 'Pentágono', ratio: 1, path: () => regular(5) },
    hexagon: { label: 'Hexágono', ratio: 1, path: () => regular(6, 0) },
    octagon: { label: 'Octágono', ratio: 1, path: () => regular(8, Math.PI / 8) },
    star: { label: 'Estrella', ratio: 1, path: () => star(5) },
    star8: { label: 'Estrella de 8 puntas', ratio: 1, path: () => star(8) },
    heart: { label: 'Corazón', ratio: 1, path: () => { const p = new Path2D(); p.moveTo(.5, .95); p.bezierCurveTo(-.15, .55, .05, .02, .3, .05); p.bezierCurveTo(.42, .06, .5, .16, .5, .25); p.bezierCurveTo(.5, .16, .58, .06, .7, .05); p.bezierCurveTo(.95, .02, 1.15, .55, .5, .95); p.closePath(); return p; } },
    shield: { label: 'Escudo', ratio: 0, path: () => { const p = new Path2D(); p.moveTo(.5, 0); p.lineTo(1, .12); p.lineTo(1, .5); p.bezierCurveTo(1, .78, .75, .93, .5, 1); p.bezierCurveTo(.25, .93, 0, .78, 0, .5); p.lineTo(0, .12); p.closePath(); return p; } },
    bubble: { label: 'Globo de texto', ratio: 0, path: () => { const p = new Path2D(); p.roundRect(0, 0, 1, .8, .12); p.moveTo(.2, .78); p.lineTo(.18, 1); p.lineTo(.42, .78); return p; } },
  };

  /* ---------- acción ---------- */
  Visor.actions.register({
    id: 'imgedit', order: 17, auto: false,
    label: 'Editar imagen', desc: 'Recortar en formas, quitar el fondo o convertirla en SVG.',
    title: 'Editar imagen',
    lede: 'Recorta una imagen con la forma que quieras, quítale el fondo o conviértela en un dibujo vectorial SVG. Todo en tu navegador; lo que sale no lleva metadatos.',
    accepts: es => es.length === 1 && Visor.is(es[0], 'image'),
    async render(host, files) {
      const file = files[0];
      let work = null, undoStack = [], tab = 'crop', name = baseName(file.name);
      const msg = t('div', { 'aria-live': 'polite' }), body = t('div', { class: 'svg-body' });
      const flash = (k, x) => msg.replaceChildren(x ? t('p', { class: 'alert ' + k, text: x }) : '');
      const tabs = [['crop', 'Recortar en forma'], ['bg', 'Quitar fondo'], ['vec', 'Convertir a SVG']];
      const tog = t('div', { class: 'btns md-tog' }, tabs.map(([id, l]) => t('button', { type: 'button', class: 'btn', 'data-m': id, text: l, onclick: () => setTab(id) })));
      const bUndo = t('button', { type: 'button', class: 'btn', text: 'Deshacer', disabled: true, onclick: () => { if (!undoStack.length) return; work = undoStack.pop(); bUndo.disabled = !undoStack.length; flash('ok', 'Volví a la imagen anterior.'); setTab(tab); } });
      const bOrig = t('button', { type: 'button', class: 'btn', text: 'Imagen original', onclick: () => { loadFile().then(() => { undoStack = []; bUndo.disabled = true; flash('ok', 'Volví a la imagen original.'); setTab(tab); }); } });
      const info = t('p', { class: 'md-info' });
      host.append(t('div', { class: 'md-bar' }, tog, t('div', { class: 'btns md-acts' }, bUndo, bOrig)), info, msg, body);

      async function loadFile() {
        if (file.size > 80 * 2 ** 20) throw new Error('es demasiado grande (más de 80 MB).');
        let bm; try { bm = await createImageBitmap(file); } catch (e) { throw new Error('este navegador no puede abrir esa imagen' + (/hei[cf]/i.test(file.name) ? ' (HEIC casi nunca se abre; conviértela a JPG o PNG).' : '.')); }
        let w = bm.width, h = bm.height; const k = Math.min(1, Math.sqrt(MAXPX / (w * h)));
        const c = mk(w * k, h * k); c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); bm.close && bm.close(); work = c;
        if (k < 1) flash('warn', 'La imagen era enorme: la reduje a ' + c.width + ' × ' + c.height + ' px para poder trabajarla.');
      }
      const commit = c => { undoStack.push(work); if (undoStack.length > 8) undoStack.shift(); work = c; bUndo.disabled = false; };
      function head() { info.textContent = file.name + ' · imagen de trabajo ' + work.width + ' × ' + work.height + ' px' + (undoStack.length ? ' · editada' : ''); }
      function setTab(id) { tab = id; tog.querySelectorAll('.btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.m === id))); head(); ({ crop: drawCrop, bg: drawBg, vec: drawVec })[id](); }
      const row = (label, ctrl, out) => t('label', { class: 'ie-row' }, t('span', { class: 'ie-l', text: label }), ctrl, out || null);
      const range = (min, max, step, val, on) => { const r = t('input', { type: 'range', min, max, step, value: val }); r.addEventListener('input', () => on(+r.value)); return r; };
      const sel = (opts, val, on) => { const s = t('select', {}, opts.map(([v, l]) => new Option(l, v))); s.value = val; s.addEventListener('change', () => on(s.value)); return s; };
      const checker = () => t('div', { class: 'svg-stage bg-checker ie-stage' });
      const useBtn = (get, label) => t('button', { type: 'button', class: 'btn', text: label || 'Usar este resultado para seguir editando', onclick: async () => { try { commit(await get()); flash('ok', 'Listo: ahora trabajas con ese resultado en cualquiera de las pestañas.'); setTab(tab); } catch (e) { flash('err', e.message); } } });

      /* ===== Recortar en forma ===== */
      function drawCrop() {
        const st = { shape: 'circle', ratio: 'auto', radius: .22, zoom: 1, ox: 0, oy: 0, fmt: 'png', bg: '#ffffff', out: 1024, border: 0, bcol: '#ffffff' };
        const cv = t('canvas', { class: 'ie-cv', 'aria-label': 'Vista previa del recorte. Arrastra para mover la imagen.' }), stage = checker(); stage.append(cv);
        const view = () => { const S = SHAPES[st.shape]; let r = S.ratio ? 1 : st.ratio === 'auto' ? (work.width / work.height) : +st.ratio; if (st.ratio === 'auto' && !S.ratio) r = Math.min(2.2, Math.max(.45, work.width / work.height)); return r; };
        /* área de recorte: la caja de la forma, de tamaño W×H en píxeles de salida */
        function geom(W) { const r = view(), H = W / r; return { W, H }; }
        function paint(c, W, preview) {
          const { W: w, H: h } = geom(W); c.width = Math.round(w); c.height = Math.round(h);
          const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.clearRect(0, 0, c.width, c.height);
          const S = SHAPES[st.shape], pad = st.border ? st.border * w / 100 : 0;
          x.save();
          if (S.radius) x.clip(S.path(c.width, c.height, st.radius)); else { x.scale(c.width, c.height); x.clip(S.path()); x.setTransform(1, 0, 0, 1, 0, 0); }
          if (st.fmt === 'jpg') { x.fillStyle = st.bg; x.fillRect(0, 0, c.width, c.height); }
          const cover = Math.max(c.width / work.width, c.height / work.height), sc = cover * st.zoom, iw = work.width * sc, ih = work.height * sc;
          const mx = Math.max(0, (iw - c.width) / 2), my = Math.max(0, (ih - c.height) / 2);
          st.ox = Math.max(-1, Math.min(1, st.ox)); st.oy = Math.max(-1, Math.min(1, st.oy));
          x.drawImage(work, (c.width - iw) / 2 + st.ox * mx, (c.height - ih) / 2 + st.oy * my, iw, ih); x.restore();
          if (pad) { x.save(); x.lineWidth = pad * 2; x.strokeStyle = st.bcol; if (S.radius) x.stroke(S.path(c.width, c.height, st.radius)); else { x.scale(c.width, c.height); x.lineWidth = pad * 2 / Math.max(c.width, c.height); x.stroke(S.path()); } x.restore(); }
        }
        const redraw = () => { const mw = Math.min(520, (stage.clientWidth || 520) - 32); paint(cv, 800); cv.style.width = Math.min(mw, 520) + 'px'; cv.style.height = 'auto'; cv.style.aspectRatio = cv.width + '/' + cv.height; };
        let drag = null;
        cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, ox: st.ox, oy: st.oy }; });
        cv.addEventListener('pointermove', e => { if (!drag) return; const rc = cv.getBoundingClientRect(), cover = Math.max(cv.width / work.width, cv.height / work.height) * st.zoom, mx = Math.max(1e-6, (work.width * cover - cv.width) / 2), my = Math.max(1e-6, (work.height * cover - cv.height) / 2), k = cv.width / rc.width; st.ox = drag.ox + (e.clientX - drag.x) * k / mx; st.oy = drag.oy + (e.clientY - drag.y) * k / my; redraw(); });
        cv.addEventListener('pointerup', () => { drag = null; }); cv.addEventListener('pointercancel', () => { drag = null; });
        cv.addEventListener('wheel', e => { e.preventDefault(); st.zoom = Math.min(8, Math.max(1, st.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))); zr.value = st.zoom; redraw(); }, { passive: false });
        cv.addEventListener('keydown', e => { const d = { ArrowLeft: [-.05, 0], ArrowRight: [.05, 0], ArrowUp: [0, -.05], ArrowDown: [0, .05] }[e.key]; if (d) { e.preventDefault(); st.ox += d[0]; st.oy += d[1]; redraw(); } }); cv.tabIndex = 0;
        const shapeSel = sel(Object.entries(SHAPES).map(([k, s]) => [k, s.label]), st.shape, v => { st.shape = v; st.ox = st.oy = 0; sync(); });
        const ratioSel = sel([['auto', 'Como la imagen'], ['1', '1:1 (cuadrado)'], ['1.3333', '4:3'], ['0.75', '3:4'], ['1.7778', '16:9'], ['0.5625', '9:16'], ['1.5', '3:2']], st.ratio, v => { st.ratio = v; sync(); });
        const rr = range(0, .5, .01, st.radius, v => { st.radius = v; redraw(); }), zr = range(1, 8, .01, 1, v => { st.zoom = v; redraw(); });
        const brd = range(0, 10, .5, 0, v => { st.border = v; redraw(); }), bc = t('input', { type: 'color', value: st.bcol, 'aria-label': 'Color del borde', oninput: () => { st.bcol = bc.value; redraw(); } });
        const fmtSel = sel([['png', 'PNG (fondo transparente)'], ['webp', 'WebP (transparente, más liviano)'], ['jpg', 'JPG (con fondo de color)']], 'png', v => { st.fmt = v; bgc.hidden = v !== 'jpg'; redraw(); });
        const bgc = t('input', { type: 'color', value: st.bg, hidden: true, 'aria-label': 'Color de fondo del JPG', oninput: () => { st.bg = bgc.value; redraw(); } });
        const outSel = sel([['512', '512 px'], ['1024', '1024 px'], ['2048', '2048 px'], ['0', 'Tamaño original']], '1024', v => { st.out = +v; });
        const rrRow = row('Redondeo', rr);
        function sync() { const S = SHAPES[st.shape]; ratioSel.disabled = !!S.ratio; rrRow.hidden = !S.radius; redraw(); }
        const exp = async () => {
          const W = st.out || Math.max(work.width, Math.round(work.height * view())), c = mk(10, 10); paint(c, Math.min(W, 6000));
          const type = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg' }[st.fmt]; return { c, blob: await toBlob(c, type, .93), ext: st.fmt };
        };
        const bDown = t('button', { type: 'button', class: 'btn primary', text: 'Descargar recorte', onclick: async () => { try { const r = await exp(); save(r.blob, name + '-' + st.shape + '.' + r.ext); flash('ok', 'Descargado (' + r.c.width + ' × ' + r.c.height + ' px, ' + kb(r.blob.size) + ').'); } catch (e) { flash('err', 'No pude exportarlo: ' + e.message); } } });
        body.replaceChildren(t('div', { class: 'tpanel ie-grid' }, t('div', { class: 'ie-ctl' },
          t('p', { class: 'md-info', text: 'Elige la forma. Arrastra la imagen dentro de ella (o usa las flechas) y acércala con la rueda o el control.' }),
          row('Forma', shapeSel), row('Proporción', ratioSel), rrRow, row('Acercar', zr), row('Borde', t('span', { class: 'ie-inl' }, brd, bc)),
          row('Formato', t('span', { class: 'ie-inl' }, fmtSel, bgc)), row('Tamaño', outSel), t('div', { class: 'btns', style: 'margin-top:12px' }, bDown, useBtn(async () => (await exp()).c, 'Usar para seguir editando'))), stage));
        sync(); if (typeof ResizeObserver === 'function') new ResizeObserver(() => redraw()).observe(stage);
      }

      /* ===== Quitar fondo ===== */
      function drawBg() {
        const W = work.width, H = work.height, src = work.getContext('2d').getImageData(0, 0, W, H), D = src.data, N = W * H;
        const st = { tol: 28, soft: 1, mode: 'edges', color: null, tool: 'pick', brush: 24, defringe: true, shown: 'cut' };
        let alpha = new Uint8ClampedArray(N), auto = true;
        const stage = checker(), cv = t('canvas', { class: 'ie-cv' }); stage.append(cv); cv.width = W; cv.height = H;
        const lab = (r, g, b) => { // sRGB → Lab aproximado (distancia perceptual)
          const f = v => { v /= 255; return v > .04045 ? ((v + .055) / 1.055) ** 2.4 : v / 12.92; }, R = f(r), G = f(g), B = f(b);
          const X = (R * .4124 + G * .3576 + B * .1805) / .95047, Y = R * .2126 + G * .7152 + B * .0722, Z = (R * .0193 + G * .1192 + B * .9505) / 1.08883, g2 = v => v > .008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116;
          return [116 * g2(Y) - 16, 500 * (g2(X) - g2(Y)), 200 * (g2(Y) - g2(Z))];
        };
        const L = new Float32Array(N * 3); for (let i = 0; i < N; i++) { const l = lab(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]); L[i * 3] = l[0]; L[i * 3 + 1] = l[1]; L[i * 3 + 2] = l[2]; }
        const hasAlpha = (() => { for (let i = 3; i < D.length; i += 4) if (D[i] < 250) return true; return false; })();
        function guessColor() {                                                     // color de fondo = el más común en el borde
          const bins = new Map(); const add = i => { const k = (D[i * 4] >> 4) << 8 | (D[i * 4 + 1] >> 4) << 4 | (D[i * 4 + 2] >> 4); const o = bins.get(k) || [0, 0, 0, 0]; o[0]++; o[1] += D[i * 4]; o[2] += D[i * 4 + 1]; o[3] += D[i * 4 + 2]; bins.set(k, o); };
          for (let x = 0; x < W; x++) { add(x); add((H - 1) * W + x); } for (let y = 0; y < H; y++) { add(y * W); add(y * W + W - 1); }
          const best = [...bins.values()].sort((a, b) => b[0] - a[0])[0]; return [Math.round(best[1] / best[0]), Math.round(best[2] / best[0]), Math.round(best[3] / best[0])];
        }
        function compute() {
          const c = st.color || (st.color = guessColor()), lc = lab(c[0], c[1], c[2]), tol = st.tol, bg = new Uint8Array(N);
          const close = i => { if (D[i * 4 + 3] < 8) return true; const a = L[i * 3] - lc[0], b = L[i * 3 + 1] - lc[1], d = L[i * 3 + 2] - lc[2]; return Math.sqrt(a * a + b * b + d * d) <= tol; };
          if (st.mode === 'all') { for (let i = 0; i < N; i++) bg[i] = close(i) ? 1 : 0; }
          else {                                                                  // relleno desde los bordes: solo el fondo conectado
            const stack = new Int32Array(N); let sp = 0; const push = i => { if (!bg[i] && close(i)) { bg[i] = 1; stack[sp++] = i; } };
            for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); } for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
            while (sp) { const i = stack[--sp], x = i % W; if (x > 0) push(i - 1); if (x < W - 1) push(i + 1); if (i >= W) push(i - W); if (i < N - W) push(i + W); }
          }
          const a = new Float32Array(N); for (let i = 0; i < N; i++) a[i] = bg[i] ? 0 : 255;
          const r = st.soft;                                                       // suavizado del borde (desenfoque de caja doble)
          let m = a; if (r > 0) { m = blur(a, r); m = blur(m, r); }
          for (let i = 0; i < N; i++) alpha[i] = Math.min(255, m[i] * (D[i * 4 + 3] / 255));
          // lo que ya era transparente sigue siéndolo; lo que el usuario pintó a mano se aplica encima
          for (const [i, v] of manual) alpha[i] = v;
        }
        const manual = new Map();
        function blur(a, r) { const o = new Float32Array(N), t2 = new Float32Array(N); const k = 2 * r + 1;
          for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * W + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { t2[y * W + x] = s / k; s += a[y * W + Math.min(W - 1, x + r + 1)] - a[y * W + Math.max(0, x - r)]; } }
          for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t2[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { o[y * W + x] = s / k; s += t2[Math.min(H - 1, y + r + 1) * W + x] - t2[Math.max(0, y - r) * W + x]; } }
          return o; }
        function result() {
          const c = mk(W, H), x = c.getContext('2d'), out = x.createImageData(W, H), O = out.data, bc = st.color;
          for (let i = 0; i < N; i++) {
            let r = D[i * 4], g = D[i * 4 + 1], b = D[i * 4 + 2]; const a = alpha[i];
            if (st.defringe && a > 0 && a < 255 && bc) { const k = a / 255; r = Math.max(0, Math.min(255, (r - bc[0] * (1 - k)) / k)); g = Math.max(0, Math.min(255, (g - bc[1] * (1 - k)) / k)); b = Math.max(0, Math.min(255, (b - bc[2] * (1 - k)) / k)); }
            O[i * 4] = r; O[i * 4 + 1] = g; O[i * 4 + 2] = b; O[i * 4 + 3] = a;
          }
          x.putImageData(out, 0, 0); return c;
        }
        let tmr = 0;
        function show() {
          const x = cv.getContext('2d'); x.clearRect(0, 0, W, H);
          if (st.shown === 'orig') x.putImageData(src, 0, 0); else x.drawImage(result(), 0, 0);
          cv.style.width = Math.min(W, 560) + 'px'; cv.style.height = 'auto'; cv.style.aspectRatio = W + '/' + H;
        }
        const recompute = () => { clearTimeout(tmr); tmr = setTimeout(() => { compute(); show(); }, 40); };
        /* herramientas: cuentagotas, borrar, restaurar */
        const pos = e => { const r = cv.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) * W / r.width), Math.floor((e.clientY - r.top) * H / r.height)]; };
        let painting = false;
        const stroke = e => {
          const [cx, cy] = pos(e), rad = Math.max(1, Math.round(st.brush * W / Math.min(560, W) / 2)), restore = st.tool === 'keep';
          for (let y = Math.max(0, cy - rad); y <= Math.min(H - 1, cy + rad); y++) for (let x = Math.max(0, cx - rad); x <= Math.min(W - 1, cx + rad); x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= rad * rad) { const i = y * W + x, v = restore ? D[i * 4 + 3] : 0; alpha[i] = v; manual.set(i, v); }
          show();
        };
        cv.addEventListener('pointerdown', e => {
          const [x, y] = pos(e);
          if (st.tool === 'pick') { const i = y * W + x; st.color = [D[i * 4], D[i * 4 + 1], D[i * 4 + 2]]; manual.clear(); sw.style.background = `rgb(${st.color})`; compute(); show(); return; }
          cv.setPointerCapture(e.pointerId); painting = true; stroke(e);
        });
        cv.addEventListener('pointermove', e => { if (painting) stroke(e); }); cv.addEventListener('pointerup', () => { painting = false; });
        const sw = t('span', { class: 'ie-sw', title: 'Color de fondo que se está quitando' });
        const toolSel = sel([['pick', 'Elegir color de fondo (toca el fondo)'], ['erase', 'Borrar con pincel'], ['keep', 'Restaurar con pincel']], 'pick', v => { st.tool = v; cv.style.cursor = v === 'pick' ? 'crosshair' : 'cell'; });
        cv.style.cursor = 'crosshair'; cv.style.touchAction = 'none';
        const tolR = range(1, 90, 1, st.tol, v => { st.tol = v; recompute(); }), softR = range(0, 6, 1, st.soft, v => { st.soft = v; recompute(); }), brR = range(4, 80, 1, st.brush, v => { st.brush = v; });
        const modeSel = sel([['edges', 'Solo el fondo conectado a los bordes'], ['all', 'Todo lo que tenga ese color']], 'edges', v => { st.mode = v; manual.clear(); recompute(); });
        const df = t('input', { type: 'checkbox', checked: true, id: 'ie-df', onchange: () => { st.defringe = df.checked; show(); } });
        const cmp = t('button', { type: 'button', class: 'btn', text: 'Mantén pulsado para ver el original' });
        const on = () => { st.shown = 'orig'; show(); }, off = () => { st.shown = 'cut'; show(); };
        ['pointerdown'].forEach(ev => cmp.addEventListener(ev, on)); ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => cmp.addEventListener(ev, off));
        const bDown = t('button', { type: 'button', class: 'btn primary', text: 'Descargar PNG sin fondo', onclick: async () => { try { const b = await toBlob(result(), 'image/png'); save(b, name + '-sin-fondo.png'); flash('ok', 'Descargado (' + kb(b.size) + ').'); } catch (e) { flash('err', e.message); } } });
        compute(); sw.style.background = `rgb(${st.color})`; show();
        body.replaceChildren(t('div', { class: 'tpanel ie-grid' }, t('div', { class: 'ie-ctl' },
          t('p', { class: 'md-info', text: hasAlpha ? 'Esta imagen ya tiene zonas transparentes. Aquí se quita además el color de fondo que elijas.' : 'Detecto el color del fondo en los bordes y lo quito. Si falla, toca el fondo en la imagen. Funciona mejor con fondos lisos (estudio, pantalla, papel); no distingue objetos en fotos con fondos complicados.' }),
          row('Herramienta', toolSel), row('Color quitado', sw), row('Tolerancia', tolR), row('Suavizar borde', softR), row('Tamaño del pincel', brR), row('Qué quitar', modeSel),
          t('label', { class: 'svg-check', htmlFor: 'ie-df' }, df, ' Quitar el halo del color de fondo en los bordes'),
          t('div', { class: 'btns', style: 'margin-top:12px' }, bDown, cmp, useBtn(async () => { const r = result(); return r; }, 'Usar para seguir editando'))), stage));
      }

      /* ===== Convertir a SVG ===== */
      function drawVec() {
        const st = { mode: 'color', colors: 12, detail: 1.2, smooth: true, blur: 1, thr: 128, maxSide: 600, bgOff: true, inv: false };
        const stage = checker(), holder = t('div', { class: 'ie-svgprev' }); stage.append(holder);
        const stats = t('p', { class: 'md-info' }); let svgText = '', tmr = 0, busy = 0;
        function build() {
          const k = Math.min(1, st.maxSide / Math.max(work.width, work.height)), w = Math.max(1, Math.round(work.width * k)), h = Math.max(1, Math.round(work.height * k));
          const c = mk(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(work, 0, 0, w, h);
          if (st.blur) { const t2 = mk(w, h), y = t2.getContext('2d'); y.filter = 'blur(' + st.blur * .6 + 'px)'; y.drawImage(c, 0, 0); x.clearRect(0, 0, w, h); x.drawImage(t2, 0, 0); }
          const D = x.getImageData(0, 0, w, h).data, N = w * h, idx = new Int16Array(N).fill(-1);
          let pal = [];
          if (st.mode === 'bw') {
            const g = new Float32Array(N); for (let i = 0; i < N; i++) g[i] = .299 * D[i * 4] + .587 * D[i * 4 + 1] + .114 * D[i * 4 + 2];
            for (let i = 0; i < N; i++) if (D[i * 4 + 3] >= 128) idx[i] = ((g[i] < st.thr) !== st.inv) ? 0 : 1;
            pal = [[0, 0, 0], [255, 255, 255]];
          } else {
            const px = []; for (let i = 0; i < N; i += 1) if (D[i * 4 + 3] >= 128) px.push(i);
            const step = Math.max(1, Math.floor(px.length / 250000)), sample = []; for (let i = 0; i < px.length; i += step) { const p = px[i]; sample.push([D[p * 4], D[p * 4 + 1], D[p * 4 + 2]]); }
            pal = medianCut(sample, st.colors);
            for (const p of px) { let b = 0, bd = 1e9; const r = D[p * 4], g = D[p * 4 + 1], bl = D[p * 4 + 2]; for (let j = 0; j < pal.length; j++) { const d = (r - pal[j][0]) ** 2 + (g - pal[j][1]) ** 2 + (bl - pal[j][2]) ** 2; if (d < bd) { bd = d; b = j; } } idx[p] = b; }
          }
          // el color más grande va de fondo; el resto se apila encima (sin huecos entre capas)
          const area = new Array(pal.length).fill(0); for (let i = 0; i < N; i++) if (idx[i] >= 0) area[idx[i]]++;
          const order = pal.map((_, i) => i).filter(i => area[i]).sort((a, b) => area[b] - area[a]);
          const hex = c3 => '#' + c3.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
          const layers = []; let first = true;
          const rank = new Int16Array(pal.length).fill(-1); order.forEach((p, r) => { rank[p] = r; });
          for (let r = 0; r < order.length; r++) {
            const mask = new Uint8Array(N); let any = false; for (let i = 0; i < N; i++) if (idx[i] >= 0 && rank[idx[i]] >= r) { mask[i] = 1; any = true; }
            if (!any) continue;
            let d = tracePath(mask, w, h, st.detail, st.smooth);
            if (!d) continue;
            if (st.mode === 'bw' && st.bgOff && order[r] === 1) continue;                  // blanco = transparente
            layers.push('<path fill="' + hex(pal[order[r]]) + '" fill-rule="evenodd" d="' + d + '"/>'); first = false;
          }
          return { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">\n' + layers.join('\n') + '\n</svg>\n', w, h, n: layers.length };
        }
        async function run() {
          const my = ++busy; stats.textContent = 'Convirtiendo…'; await new Promise(r => setTimeout(r, 30)); if (my !== busy) return;
          try {
            const r = build(); if (my !== busy) return; svgText = r.svg;
            const img = t('img', { alt: 'Vista previa del SVG', src: URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' })), style: 'max-width:100%;height:auto;display:block' }); img.onload = () => URL.revokeObjectURL(img.src);
            holder.replaceChildren(img); stats.textContent = r.n + ' capas · ' + r.w + ' × ' + r.h + ' · ' + kb(svgText.length) + (svgText.length > 3e6 ? ' (pesado: baja el detalle o los colores)' : '');
          } catch (e) { console.error(e); stats.textContent = 'No pude convertirla: ' + e.message; }
        }
        const again = () => { clearTimeout(tmr); tmr = setTimeout(run, 250); };
        const modeSel = sel([['color', 'En colores (ilustración, logo)'], ['bw', 'Blanco y negro (firma, plano, sello)']], 'color', v => { st.mode = v; cols.hidden = v !== 'color'; thr.hidden = bwRow.hidden = v !== 'bw'; again(); });
        const cr = range(2, 32, 1, st.colors, v => { st.colors = v; again(); }), dr = range(.3, 4, .1, st.detail, v => { st.detail = v; again(); }), br = range(0, 4, 1, st.blur, v => { st.blur = v; again(); }), tr = range(10, 245, 1, st.thr, v => { st.thr = v; again(); });
        const sm = t('input', { type: 'checkbox', checked: true, id: 'ie-sm', onchange: () => { st.smooth = sm.checked; again(); } });
        const inv = t('input', { type: 'checkbox', id: 'ie-inv', onchange: () => { st.inv = inv.checked; again(); } }), bgo = t('input', { type: 'checkbox', checked: true, id: 'ie-bgo', onchange: () => { st.bgOff = bgo.checked; again(); } });
        const sz = sel([['300', 'Rápido (300 px)'], ['600', 'Normal (600 px)'], ['1000', 'Fino (1000 px)'], ['1600', 'Muy fino (1600 px)']], '600', v => { st.maxSide = +v; again(); });
        const cols = row('Colores', cr), thr = row('Umbral', tr), bwRow = t('div', { class: 'ie-bw' }, t('label', { class: 'svg-check', htmlFor: 'ie-inv' }, inv, ' Invertir (lo claro pasa a negro)'), t('label', { class: 'svg-check', htmlFor: 'ie-bgo' }, bgo, ' Dejar el blanco transparente'));
        thr.hidden = bwRow.hidden = true;
        const bDown = t('button', { type: 'button', class: 'btn primary', text: 'Descargar SVG', onclick: () => { if (svgText) { save(new Blob([svgText], { type: 'image/svg+xml' }), name + '.svg'); flash('ok', 'SVG descargado.'); } } });
        const bOpen = t('button', { type: 'button', class: 'btn', text: 'Abrirlo en el editor SVG', onclick: () => { if (!svgText) return; Visor.shell.ingest([new File([svgText], name + '.svg', { type: 'image/svg+xml' })]); } });
        body.replaceChildren(t('div', { class: 'tpanel ie-grid' }, t('div', { class: 'ie-ctl' },
          t('p', { class: 'md-info', text: 'Sigue los contornos de colores de la imagen y los dibuja como figuras vectoriales. Sirve para logos, íconos e ilustraciones; una foto se vuelve una versión «pintada».' }),
          row('Tipo', modeSel), cols, thr, bwRow, row('Detalle de formas', dr), row('Quitar ruido', br), row('Resolución de análisis', sz),
          t('label', { class: 'svg-check', htmlFor: 'ie-sm' }, sm, ' Curvas suaves (si no, esquinas rectas)'), stats,
          t('div', { class: 'btns', style: 'margin-top:12px' }, bDown, bOpen)), stage));
        run();
      }
      try { await loadFile(); setTab('crop'); } catch (e) { body.replaceChildren(t('p', { class: 'alert err', text: 'No pude abrir «' + file.name + '»: ' + e.message })); }
    },
  });

  /* ---------- vectorización: cuantización y contornos ---------- */
  /* paleta por popularidad con distancia mínima: no mezcla colores distintos aunque ocupen poco (un logo pequeño dentro de un fondo grande) */
  function medianCut(px, n) {
    if (!px.length) return [[0, 0, 0]];
    const bins = new Map();
    for (const p of px) { const k = (p[0] >> 3) << 10 | (p[1] >> 3) << 5 | (p[2] >> 3), o = bins.get(k); if (o) { o[0]++; o[1] += p[0]; o[2] += p[1]; o[3] += p[2]; } else bins.set(k, [1, p[0], p[1], p[2]]); }
    const cols = [...bins.values()].map(o => ({ n: o[0], c: [o[1] / o[0], o[2] / o[0], o[3] / o[0]] })).sort((a, b) => b.n - a.n);
    let pal = [];
    for (let D = 90; D >= 10; D -= 8) {
      pal = [];
      for (const q of cols) { if (pal.length >= n) break; if (pal.every(c => (c[0] - q.c[0]) ** 2 + (c[1] - q.c[1]) ** 2 + (c[2] - q.c[2]) ** 2 >= D * D)) pal.push(q.c); }
      if (pal.length >= n) break;
    }
    for (let it = 0; it < 3; it++) {                                                            // afinar: media de lo que cae en cada color
      const acc = pal.map(() => [0, 0, 0, 0]);
      for (const q of cols) { let bi = 0, bd = 1e9; pal.forEach((c, j) => { const d = (c[0] - q.c[0]) ** 2 + (c[1] - q.c[1]) ** 2 + (c[2] - q.c[2]) ** 2; if (d < bd) { bd = d; bi = j; } }); const a = acc[bi]; a[0] += q.n; a[1] += q.c[0] * q.n; a[2] += q.c[1] * q.n; a[3] += q.c[2] * q.n; }
      pal = pal.map((c, j) => acc[j][0] ? [acc[j][1] / acc[j][0], acc[j][2] / acc[j][0], acc[j][3] / acc[j][0]] : c);
    }
    return pal;
  }
  /* contornos de una máscara binaria: aristas entre píxeles → lazos cerrados → simplificar → trazo SVG */
  function tracePath(mask, w, h, tol, smooth) {
    const out = new Map(), W1 = w + 1, add = (a, b) => { const l = out.get(a); l ? l.push(b) : out.set(a, [b]); };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      const v = (xx, yy) => yy * W1 + xx;
      if (y === 0 || !mask[(y - 1) * w + x]) add(v(x, y), v(x + 1, y));
      if (x === w - 1 || !mask[y * w + x + 1]) add(v(x + 1, y), v(x + 1, y + 1));
      if (y === h - 1 || !mask[(y + 1) * w + x]) add(v(x + 1, y + 1), v(x, y + 1));
      if (x === 0 || !mask[y * w + x - 1]) add(v(x, y + 1), v(x, y));
    }
    const loops = [];
    for (const [start, list] of out) {
      while (list.length) {
        const pts = [start]; let prev = start, cur = list.pop();
        while (cur !== start) {
          pts.push(cur); const nx = out.get(cur); if (!nx || !nx.length) break;
          let k = nx.length - 1;
          if (nx.length > 1) { const dx = (cur % W1) - (prev % W1), dy = Math.floor(cur / W1) - Math.floor(prev / W1); k = nx.findIndex(n => { const ex = (n % W1) - (cur % W1), ey = Math.floor(n / W1) - Math.floor(cur / W1); return dx * ey - dy * ex > 0; }); if (k < 0) k = nx.length - 1; }
          const nn = nx.splice(k, 1)[0]; prev = cur; cur = nn;
        }
        if (pts.length > 3) loops.push(pts.map(p => [p % W1, Math.floor(p / W1)]));
      }
    }
    let d = '';
    for (const lp of loops) {
      const area = Math.abs(lp.reduce((s, p, i) => { const q = lp[(i + 1) % lp.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
      if (area < Math.max(2, tol * 2)) continue;                                               // motas
      let s = dp(lp, tol, true); if (s.length < 3) continue;
      const f = v => Math.round(v * 10) / 10;
      if (!smooth) d += 'M' + s.map(p => f(p[0]) + ' ' + f(p[1])).join('L') + 'Z';
      else {
        const n = s.length, R = 2 + tol * 2, pt = (p, q) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, k = Math.min(.5, R / L); return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]; };
        for (let i = 0; i < n; i++) { const p = s[i], a1 = pt(p, s[(i + n - 1) % n]), b1 = pt(p, s[(i + 1) % n]); d += (i ? 'L' : 'M') + f(a1[0]) + ' ' + f(a1[1]) + 'Q' + f(p[0]) + ' ' + f(p[1]) + ' ' + f(b1[0]) + ' ' + f(b1[1]); }
        d += 'Z';
      }
    }
    return d;
  }
  function dp(pts, eps, closed) {                                                               // Douglas-Peucker para lazos cerrados
    if (pts.length < 8) return pts;
    let far = 0, fd = -1; for (let i = 1; i < pts.length; i++) { const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
    const a = pts.slice(0, far + 1), b = pts.slice(far).concat([pts[0]]);
    return dpOpen(a, eps).slice(0, -1).concat(dpOpen(b, eps).slice(0, -1));
  }
  function dpOpen(pts, eps) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]];
    while (st.length) {
      const [s, e] = st.pop(); let md = 0, mi = -1; const [x1, y1] = pts[s], [x2, y2] = pts[e], dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1e-9;
      for (let i = s + 1; i < e; i++) { const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + x2 * y1 - y2 * x1) / L; if (d > md) { md = d; mi = i; } }
      if (md > eps && mi > 0) { keep[mi] = 1; st.push([s, mi], [mi, e]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
})();
