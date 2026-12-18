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
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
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

  /* ---------- trabajador de mejora (se serializa a un Worker) ---------- */
  /* ---------- «Mejorar calidad»: el trabajo pesado va en un Worker (la página no se congela) ----------
     Esta función se serializa entera al Worker, así que NO puede usar nada de afuera. */
  function enhanceWorker() {
    const boxes = (sigma, n) => { const wi = Math.sqrt(12 * sigma * sigma / n + 1); let wl = Math.floor(wi); if (wl % 2 === 0) wl--; const wu = wl + 2, m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4)); return Array.from({ length: n }, (_, i) => ((i < m ? wl : wu) - 1) / 2); };
    function boxH(s, d, w, h, r) { const k = 1 / (2 * r + 1); for (let y = 0; y < h; y++) { const o = y * w; let a = 0; for (let x = -r; x <= r; x++) a += s[o + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { d[o + x] = a * k; a += s[o + Math.min(w - 1, x + r + 1)] - s[o + Math.max(0, x - r)]; } } }
    function boxV(s, d, w, h, r) { const k = 1 / (2 * r + 1); for (let x = 0; x < w; x++) { let a = 0; for (let y = -r; y <= r; y++) a += s[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { d[y * w + x] = a * k; a += s[Math.min(h - 1, y + r + 1) * w + x] - s[Math.max(0, y - r) * w + x]; } } }
    function blur(src, w, h, sigma) { let a = Float32Array.from(src), b = new Float32Array(src.length); for (const r of boxes(sigma, 3)) { boxH(a, b, w, h, r); boxV(b, a, w, h, r); } return a; }
    function unsharp(D, w, h, sigma, amount, thr) {                                   // solo en la luminosidad: no crea halos de color
      const N = w * h, Y = new Float32Array(N); for (let i = 0; i < N; i++) Y[i] = .299 * D[i * 4] + .587 * D[i * 4 + 1] + .114 * D[i * 4 + 2];
      const B = blur(Y, w, h, sigma);
      for (let i = 0; i < N; i++) { const d = Y[i] - B[i]; if (d < thr && d > -thr) continue; const a = d * amount; D[i * 4] += a; D[i * 4 + 1] += a; D[i * 4 + 2] += a; }
    }
    function denoise(D, w, h, amt, chr) {
      const N = w * h, Y = new Float32Array(N), Cb = new Float32Array(N), Cr = new Float32Array(N);
      for (let i = 0; i < N; i++) { const r = D[i * 4], g = D[i * 4 + 1], b = D[i * 4 + 2]; Y[i] = .299 * r + .587 * g + .114 * b; Cb[i] = -.168736 * r - .331264 * g + .5 * b; Cr[i] = .5 * r - .418688 * g - .081312 * b; }
      let oy = Y, ob = Cb, or = Cr;
      if (amt > 0) {                                                                // filtro bilateral: alisa el ruido sin borrar los bordes
        const R = amt > .55 ? 3 : 2, sig = 3 + amt * 26, lut = new Float32Array(256); for (let k = 0; k < 256; k++) lut[k] = Math.exp(-k * k / (2 * sig * sig));
        const sw = []; for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) sw.push([dx, dy, Math.exp(-(dx * dx + dy * dy) / (2 * (R * .7) * (R * .7)))]);
        oy = new Float32Array(N); ob = new Float32Array(N); or = new Float32Array(N);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const i = y * w + x, p = Y[i]; let sy = 0, sb = 0, sr = 0, ws = 0;
          for (let k = 0; k < sw.length; k++) { const xx = x + sw[k][0], yy = y + sw[k][1]; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const j = yy * w + xx, d = Y[j] - p, wt = sw[k][2] * lut[(d < 0 ? -d : d) | 0]; sy += wt * Y[j]; sb += wt * Cb[j]; sr += wt * Cr[j]; ws += wt; }
          oy[i] = sy / ws; ob[i] = sb / ws; or[i] = sr / ws;
        }
      }
      if (chr > 0) {                                                                // ruido de color: se limpia a media resolución, guiado por la luz
        const w2 = (w + 1) >> 1, h2 = (h + 1) >> 1, N2 = w2 * h2, Yh = new Float32Array(N2), Bh = new Float32Array(N2), Rh = new Float32Array(N2);
        for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { let a = 0, b = 0, c = 0, n = 0; for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const xx = Math.min(w - 1, x * 2 + dx), yy = Math.min(h - 1, y * 2 + dy), j = yy * w + xx; a += oy[j]; b += ob[j]; c += or[j]; n++; } const i = y * w2 + x; Yh[i] = a / n; Bh[i] = b / n; Rh[i] = c / n; }
        const R = 2 + Math.ceil(chr * 3), sig = 10 + chr * 28, lut = new Float32Array(256); for (let k = 0; k < 256; k++) lut[k] = Math.exp(-k * k / (2 * sig * sig));
        const sw = []; for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) sw.push([dx, dy, Math.exp(-(dx * dx + dy * dy) / (2 * (R * .6) * (R * .6)))]);
        const Bo = new Float32Array(N2), Ro = new Float32Array(N2);
        for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
          const i = y * w2 + x, p = Yh[i]; let sb = 0, sr = 0, ws = 0;
          for (let k = 0; k < sw.length; k++) { const xx = x + sw[k][0], yy = y + sw[k][1]; if (xx < 0 || yy < 0 || xx >= w2 || yy >= h2) continue; const j = yy * w2 + xx, d = Yh[j] - p, wt = sw[k][2] * lut[(d < 0 ? -d : d) | 0]; sb += wt * Bh[j]; sr += wt * Rh[j]; ws += wt; }
          Bo[i] = sb / ws; Ro[i] = sr / ws;
        }
        ob = new Float32Array(N); or = new Float32Array(N);
        for (let y = 0; y < h; y++) { const fy = Math.max(0, Math.min(h2 - 1, (y + .5) / 2 - .5)), y0 = Math.floor(fy), y1 = Math.min(h2 - 1, y0 + 1), ty = fy - y0;
          for (let x = 0; x < w; x++) { const fx = Math.max(0, Math.min(w2 - 1, (x + .5) / 2 - .5)), x0 = Math.floor(fx), x1 = Math.min(w2 - 1, x0 + 1), tx = fx - x0;
            const a = y0 * w2, b = y1 * w2, i = y * w + x;
            ob[i] = (Bo[a + x0] * (1 - tx) + Bo[a + x1] * tx) * (1 - ty) + (Bo[b + x0] * (1 - tx) + Bo[b + x1] * tx) * ty;
            or[i] = (Ro[a + x0] * (1 - tx) + Ro[a + x1] * tx) * (1 - ty) + (Ro[b + x0] * (1 - tx) + Ro[b + x1] * tx) * ty; } }
      }
      for (let i = 0; i < N; i++) { const y = oy[i], b = ob[i], r = or[i]; D[i * 4] = y + 1.402 * r; D[i * 4 + 1] = y - .344136 * b - .714136 * r; D[i * 4 + 2] = y + 1.772 * b; }
    }
    function adjust(D, N, o) {
      let gR = 1, gG = 1, gB = 1, lo = 0, k = 1;
      if (o.awb) {                                                                   // balance de blancos: promedio gris, sin tomar los extremos
        let sr = 0, sg = 0, sb = 0, n = 0; for (let i = 0; i < N; i += 3) { const r = D[i * 4], g = D[i * 4 + 1], b = D[i * 4 + 2], y = .299 * r + .587 * g + .114 * b; if (y < 12 || y > 243) continue; sr += r; sg += g; sb += b; n++; }
        if (n > 100) { const m = (sr + sg + sb) / 3, f = v => Math.min(1.25, Math.max(.8, 1 + (m / v - 1) * .6)); gR = f(sr); gG = f(sg); gB = f(sb); }
      }
      if (o.aco) {                                                                   // auto contraste: estira la luminosidad entre sus percentiles 0,4 % y 99,6 %
        const hist = new Uint32Array(256); let n = 0; for (let i = 0; i < N; i += 2) { hist[Math.max(0, Math.min(255, (.299 * D[i * 4] * gR + .587 * D[i * 4 + 1] * gG + .114 * D[i * 4 + 2] * gB) | 0))]++; n++; }
        let a = 0, l = 0, hi = 255; for (let v = 0; v < 256; v++) { a += hist[v]; if (a >= n * .004) { l = v; break; } } a = 0; for (let v = 255; v >= 0; v--) { a += hist[v]; if (a >= n * .004) { hi = v; break; } }
        if (hi - l > 30) { lo = l; k = Math.min(2.5, 255 / (hi - l)); k = 1 + (k - 1) * .9; }
      }
      const ev = Math.pow(2, o.ev), tmp = o.temp, con = 1 + o.con, sh = o.sh, hl = o.hl, sat = o.sat, vib = o.vib;
      const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      for (let i = 0; i < N; i++) {
        let r = D[i * 4] * gR, g = D[i * 4 + 1] * gG, b = D[i * 4 + 2] * gB;
        if (k !== 1 || lo) { r = (r - lo) * k; g = (g - lo) * k; b = (b - lo) * k; }
        if (ev !== 1) { r *= ev; g *= ev; b *= ev; }
        if (tmp) { r *= 1 + tmp * .25; b *= 1 - tmp * .25; }
        if (sh || hl) { const yn = Math.max(0, Math.min(1, (.299 * r + .587 * g + .114 * b) / 255)), dl = (sh * .3 * (1 - ss(0, .55, yn)) - hl * .3 * ss(.45, 1, yn)) * 255; r += dl; g += dl; b += dl; }
        if (con !== 1) { r = 128 + (r - 128) * con; g = 128 + (g - 128) * con; b = 128 + (b - 128) * con; }
        if (sat || vib) { const y = .299 * r + .587 * g + .114 * b, mx = Math.max(r, g, b), mn = Math.min(r, g, b), s0 = (mx - mn) / (mx + 1), f = 1 + sat + vib * (1 - Math.min(1, s0 * 1.4)); r = y + (r - y) * f; g = y + (g - y) * f; b = y + (b - y) * f; }
        D[i * 4] = r; D[i * 4 + 1] = g; D[i * 4 + 2] = b;
      }
    }
    const L3 = x => { if (x === 0) return 1; if (x <= -3 || x >= 3) return 0; const p = Math.PI * x; return 3 * Math.sin(p) * Math.sin(p / 3) / (p * p); };
    function taps(nIn, nOut) {
      const s = nOut / nIn, idx = new Int32Array(nOut * 6), wt = new Float32Array(nOut * 6);
      for (let i = 0; i < nOut; i++) { const c = (i + .5) / s - .5, st = Math.floor(c) - 2; let sum = 0; for (let k = 0; k < 6; k++) { const w = L3(c - (st + k)); wt[i * 6 + k] = w; sum += w; idx[i * 6 + k] = Math.min(nIn - 1, Math.max(0, st + k)); } for (let k = 0; k < 6; k++) wt[i * 6 + k] /= sum; }
      return { idx, wt };
    }
    function resize(D, w, h, nw, nh) {                                              // Lanczos 3: el ampliado más fiel que hay sin IA
      let alpha = false; for (let i = 3; i < D.length; i += 4) if (D[i] < 255) { alpha = true; break; }
      if (alpha) for (let i = 0; i < D.length; i += 4) { const a = D[i + 3] / 255; D[i] *= a; D[i + 1] *= a; D[i + 2] *= a; }
      const X = taps(w, nw), Yt = taps(h, nh), tmp = new Uint8ClampedArray(nw * h * 4), out = new Uint8ClampedArray(nw * nh * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < nw; x++) { let r = 0, g = 0, b = 0, a = 0; for (let k = 0; k < 6; k++) { const wgt = X.wt[x * 6 + k], j = (y * w + X.idx[x * 6 + k]) * 4; r += D[j] * wgt; g += D[j + 1] * wgt; b += D[j + 2] * wgt; a += D[j + 3] * wgt; } const o = (y * nw + x) * 4; tmp[o] = r; tmp[o + 1] = g; tmp[o + 2] = b; tmp[o + 3] = a; }
      const row = nw * 4, acc = new Float32Array(row);
      for (let y = 0; y < nh; y++) {
        acc.fill(0);
        for (let k = 0; k < 6; k++) { const wgt = Yt.wt[y * 6 + k], src = Yt.idx[y * 6 + k] * row; for (let i = 0; i < row; i++) acc[i] += tmp[src + i] * wgt; }
        const base = y * row; for (let i = 0; i < row; i++) out[base + i] = acc[i];
      }
      if (alpha) for (let i = 0; i < out.length; i += 4) { const a = out[i + 3]; if (a > 0 && a < 255) { const f = 255 / a; out[i] *= f; out[i + 1] *= f; out[i + 2] *= f; } }
      return out;
    }
    self.onmessage = e => {
      const { id, buf, w, h, o } = e.data, N = w * h; let D = new Uint8ClampedArray(buf), W = w, H = h;
      const say = t => self.postMessage({ id, prog: t });
      try {
        if (o.dn > 0 || o.dc > 0) { say('Quitando ruido…'); denoise(D, w, h, o.dn, o.dc); }
        if (o.awb || o.aco || o.ev || o.temp || o.con || o.sh || o.hl || o.sat || o.vib) { say('Ajustando luz y color…'); adjust(D, N, o); }
        if (o.clarity) { say('Dando claridad…'); unsharp(D, w, h, Math.max(6, Math.min(w, h) / 70), o.clarity * .9, 0); }
        if (o.scale > 1) { say('Ampliando…'); W = Math.round(w * o.scale); H = Math.round(h * o.scale); D = resize(D, w, h, W, H); }
        if (o.amt > 0) { say('Afinando detalles…'); unsharp(D, W, H, o.rad, o.amt, o.thr); }
        self.postMessage({ id, buf: D.buffer, w: W, h: H }, [D.buffer]);
      } catch (err) { self.postMessage({ id, err: String(err && err.message || err) }); }
    };
  }

  /* ---------- acción ---------- */
  Visor.actions.register({
    id: 'imgedit', order: 17, auto: false,
    label: 'Editar imagen', desc: 'Mejorar la calidad, recortar en formas, quitar el fondo o convertirla en SVG.',
    title: 'Editar imagen',
    lede: 'Mejora la calidad de una foto, recórtala con la forma que quieras, quítale el fondo o conviértela en un dibujo vectorial SVG. Todo en tu navegador; lo que sale no lleva metadatos.',
    accepts: es => es.length === 1 && Visor.is(es[0], 'image'),
    async render(host, files) {
      const file = files[0];
      let onLeave = null, work = null, undoStack = [], tab = 'enh', name = baseName(file.name);
      const msg = t('div', { 'aria-live': 'polite' }), body = t('div', { class: 'svg-body' });
      const flash = (k, x) => msg.replaceChildren(x ? t('p', { class: 'alert ' + k, text: x }) : '');
      const tabs = [['enh', 'Mejorar calidad'], ['crop', 'Recortar en forma'], ['bg', 'Quitar fondo'], ['vec', 'Convertir a SVG']];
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
      function setTab(id) { if (onLeave) { try { onLeave(); } catch (_) {} onLeave = null; } tab = id; tog.querySelectorAll('.btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.m === id))); head(); ({ enh: drawEnhance, crop: drawCrop, bg: drawBg, vec: drawVec })[id](); }
      const row = (label, ctrl, out) => t('label', { class: 'ie-row' }, t('span', { class: 'ie-l', text: label }), ctrl, out || null);
      const range = (min, max, step, val, on) => { const r = t('input', { type: 'range', min, max, step, value: val }); r.addEventListener('input', () => on(+r.value)); return r; };
      const sel = (opts, val, on) => { const s = t('select', {}, opts.map(([v, l]) => new Option(l, v))); s.value = val; s.addEventListener('change', () => on(s.value)); return s; };
      const checker = () => t('div', { class: 'svg-stage bg-checker ie-stage' });
      const useBtn = (get, label) => t('button', { type: 'button', class: 'btn', text: label || 'Usar este resultado para seguir editando', onclick: async () => { try { commit(await get()); flash('ok', 'Listo: ahora trabajas con ese resultado en cualquiera de las pestañas.'); setTab(tab); } catch (e) { flash('err', e.message); } } });

      /* ===== guardar: metadatos y fecha del original ===== */
      const sv = { meta: 'strip', zip: !!(Visor.prefs && Visor.prefs.get('zipDate')) };
      function saveOpts() {
        const note = t('p', { class: 'md-info', hidden: sv.meta !== 'keep', text: 'Se copian al resultado la fecha y hora de la foto, la cámara y la ubicación GPS del original (si las tenía). Las galerías ordenan por esa fecha, así que la imagen queda en la misma posición. Ojo: la ubicación también viaja.' });
        const ms = sel([['strip', 'Quitar todos los metadatos (más privado)'], ['keep', 'Conservar los del original (fecha, cámara, GPS)']], sv.meta, v => { sv.meta = v; note.hidden = v !== 'keep'; });
        const zc = t('input', { type: 'checkbox', id: 'ie-zip', checked: sv.zip, onchange: () => { sv.zip = zc.checked; } });
        return t('div', { class: 'ie-save' }, row('Metadatos al guardar', ms), note,
          t('label', { class: 'svg-check', htmlFor: 'ie-zip' }, zc, ' Entregarlo en un .zip que conserva la fecha original del archivo'),
          t('p', { class: 'md-info', text: 'El navegador no puede cambiar la fecha de un archivo descargado; dentro de un .zip sí la conserva, y al extraerlo el archivo vuelve a tener su fecha.' }));
      }
      async function exportCanvas(c, fmt, q, suffix) {
        const mime = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg' }[fmt];
        if (fmt === 'jpg') { const f = mk(c.width, c.height), x = f.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, f.width, f.height); x.drawImage(c, 0, 0); c = f; }
        let blob = await toBlob(c, mime, q), warn = '';
        if (sv.meta === 'keep') { try { blob = await Visor.meta.carry(blob, mime, file, { w: c.width, h: c.height }); } catch (e) { warn = ' (no pude copiar los metadatos: ' + e.message + ')'; } }
        const how = await Visor.save(blob, name + suffix + '.' + fmt, { src: file, zip: sv.zip });
        return { blob, text: 'Descargado' + (how === 'zip' ? ' en .zip con la fecha original' : '') + ' (' + c.width + ' × ' + c.height + ' px, ' + kb(blob.size) + ')' + (sv.meta === 'keep' && !warn ? ' con los metadatos del original' : '') + '.' + warn };
      }

      /* ===== Mejorar calidad ===== */
      function drawEnhance() {
        const W = work.width, H = work.height, PW = Math.min(W, 900), PH = Math.min(H, 600);
        const DEF = { dn: 0, dc: 0, awb: false, aco: false, ev: 0, con: 0, sh: 0, hl: 0, sat: 0, vib: 0, temp: 0, clarity: 0, amt: 0, rad: 1, thr: 0, scale: 1 };
        const o = { ...DEF };
        const PRE = {
          auto: { dn: .25, dc: .45, awb: true, aco: true, vib: .25, clarity: .15, amt: .6, rad: 1 },
          dark: { dn: .5, dc: .6, aco: true, ev: .5, sh: .6, hl: .15, vib: .2, amt: .5, rad: 1 },
          soft: { dn: .35, dc: .5, awb: true, aco: true, clarity: .3, amt: 1.3, rad: 1.4, thr: 2, vib: .2 },
          doc: { aco: true, awb: true, con: .3, sh: .45, sat: -.6, amt: 1.1, rad: 1.1, thr: 1 },
          vivid: { dn: .15, dc: .3, aco: true, vib: .5, sat: .12, con: .12, clarity: .25, amt: .7, rad: 1 },
        };
        let rx = Math.floor((W - PW) / 2), ry = Math.floor((H - PH) / 2);
        const cvA = t('canvas', { class: 'ie-cvA', width: PW, height: PH }), cvB = t('canvas', { class: 'ie-cvB', width: PW, height: PH });
        const cmp = t('div', { class: 'ie-cmp' }, cvA, cvB, t('div', { class: 'ie-cmpline' }));
        const stage = t('div', { class: 'svg-stage bg-checker ie-stage' }, cmp);
        const status = t('p', { class: 'md-info', 'aria-live': 'polite' });
        let pct = 50; const applyCmp = () => { cvB.style.clipPath = 'inset(0 ' + (100 - pct) + '% 0 0)'; cmp.querySelector('.ie-cmpline').style.left = pct + '%'; };
        const cmpR = range(0, 100, 1, pct, v => { pct = v; applyCmp(); });
        /* ---- Worker ---- */
        const url = URL.createObjectURL(new Blob(['(' + enhanceWorker.toString() + ')()'], { type: 'text/javascript' }));
        let wk = null, busy = false, queued = false, token = 0, full = null;
        const getW = () => { if (!wk) { wk = new Worker(url); wk.onmessage = onmsg; wk.onerror = e => { busy = false; status.textContent = 'Error al procesar: ' + (e.message || 'desconocido'); }; } return wk; };
        function onmsg(e) {
          const m = e.data;
          if (full && m.id === full.id) {
            if (m.prog) { full.say(m.prog); return; }
            const f = full; full = null; if (m.err) f.rej(new Error(m.err)); else { const c = mk(m.w, m.h); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(m.buf), m.w, m.h), 0, 0); f.res(c); } return;
          }
          if (m.id !== token) return;
          if (m.prog) { status.textContent = m.prog; return; }
          busy = false;
          if (m.err) { status.textContent = 'Error: ' + m.err; return; }
          cvA.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(m.buf), m.w, m.h), 0, 0); status.textContent = 'Vista previa al 100 % de una zona de la foto. Mueve el control «Antes / Después» para comparar.';
          if (queued) preview();
        }
        function drawOrig() { cvB.getContext('2d').drawImage(work, rx, ry, PW, PH, 0, 0, PW, PH); }
        function preview() {
          if (busy) { queued = true; return; }
          busy = true; queued = false; const id = ++token, img = work.getContext('2d').getImageData(rx, ry, PW, PH);
          getW().postMessage({ id, buf: img.data.buffer, w: PW, h: PH, o: { ...o, scale: 1 } }, [img.data.buffer]); status.textContent = 'Procesando…';
        }
        let tm = 0; const later = () => { clearTimeout(tm); tm = setTimeout(preview, 160); };
        function runFull(say) {
          return new Promise((res, rej) => {
            if (full) { rej(new Error('ya se está procesando')); return; }
            const id = ++token + 100000, img = work.getContext('2d').getImageData(0, 0, W, H); full = { id, res, rej, say };
            const fw = new Worker(url); fw.onmessage = e => { onmsg(e); if (e.data.buf || e.data.err) fw.terminate(); }; fw.onerror = e => { full = null; fw.terminate(); rej(new Error(e.message || 'falló el proceso')); };
            fw.postMessage({ id, buf: img.data.buffer, w: W, h: H, o }, [img.data.buffer]);
          });
        }
        /* ---- controles ---- */
        const ctl = {}; const outs = {};
        const slider = (key, label, min, max, step, fmtv) => {
          const out = t('output', { class: 'ie-out', text: fmtv(o[key]) }), r = range(min, max, step, o[key], v => { o[key] = v; out.textContent = fmtv(v); later(); });
          ctl[key] = r; outs[key] = [out, fmtv]; return row(label, t('span', { class: 'ie-inl' }, r, out));
        };
        const pc = v => Math.round(v * 100) + ' %', sg = v => (v > 0 ? '+' : '') + Math.round(v * 100);
        const check = (key, label) => { const id = 'ie-' + key, c = t('input', { type: 'checkbox', id, checked: o[key], onchange: () => { o[key] = c.checked; later(); } }); ctl[key] = c; return t('label', { class: 'svg-check', htmlFor: id }, c, ' ' + label); };
        const sync = () => { for (const k in ctl) { const c = ctl[k]; if (c.type === 'checkbox') c.checked = !!o[k]; else c.value = o[k]; if (outs[k]) outs[k][0].textContent = outs[k][1](o[k]); } if (scaleSel) scaleSel.value = String(o.scale); sizeNote(); };
        const preset = k => { Object.assign(o, DEF, PRE[k] || {}, { scale: o.scale }); sync(); preview(); };
        const scaleSel = sel([1, 2, 3, 4].map(s => [String(s), s === 1 ? 'Sin ampliar (' + W + ' × ' + H + ')' : s + '× (' + W * s + ' × ' + H * s + ' px)' + (W * s * H * s > 64e6 || W * s > 16384 || H * s > 16384 ? ' — demasiado grande' : '')]), '1', v => { o.scale = +v; sizeNote(); });
        [...scaleSel.options].forEach(op => { if (op.text.includes('demasiado')) op.disabled = true; });
        const sizeNoteEl = t('p', { class: 'md-info' }); const sizeNote = () => { sizeNoteEl.textContent = o.scale > 1 ? 'Al descargar, la foto se amplía a ' + Math.round(W * o.scale) + ' × ' + Math.round(H * o.scale) + ' px con el método Lanczos (la vista previa no la amplía). Es un ampliado fiel, no inventa detalles nuevos.' : ''; };
        const grp = (title, open, ...kids) => t('details', { class: 'ie-grp', open }, t('summary', { text: title }), kids);
        const presets = t('div', { class: 'btns ie-presets' }, [['auto', 'Automático'], ['dark', 'Foto oscura'], ['soft', 'Borrosa o vieja'], ['doc', 'Documento'], ['vivid', 'Más vida']].map(([k, l]) => t('button', { type: 'button', class: 'btn', text: l, onclick: () => preset(k) })), t('button', { type: 'button', class: 'btn', text: 'Restablecer', onclick: () => preset('') }));
        const fmtSel = sel([['jpg', 'JPG (liviano, para fotos)'], ['png', 'PNG (sin pérdida)'], ['webp', 'WebP']], 'jpg', v => { fmt = v; }); let fmt = 'jpg';
        const qR = range(60, 100, 1, 93, v => { q = v / 100; }); let q = .93;
        const exportMsg = t('p', { class: 'md-info', 'aria-live': 'polite' });
        const go = async (use) => {
          bGo.disabled = bUse.disabled = true; exportMsg.textContent = 'Procesando la foto completa…';
          try {
            const c = await runFull(tx => { exportMsg.textContent = tx; });
            if (use) { commit(c); flash('ok', 'Listo: ahora trabajas con la foto mejorada (' + c.width + ' × ' + c.height + ' px).'); setTab('enh'); return; }
            const r = await exportCanvas(c, fmt, q, '-mejorada'); exportMsg.textContent = ''; flash('ok', r.text);
          } catch (e) { exportMsg.textContent = ''; flash('err', 'No pude mejorarla: ' + e.message); }
          bGo.disabled = bUse.disabled = false;
        };
        const bGo = t('button', { type: 'button', class: 'btn primary', text: 'Descargar foto mejorada', onclick: () => go(false) }), bUse = t('button', { type: 'button', class: 'btn', text: 'Usar para seguir editando', onclick: () => go(true) });
        /* mini mapa para elegir la zona de la vista previa */
        const big = W > PW || H > PH, tk = Math.min(1, 180 / W), ov = t('canvas', { class: 'ie-ov', width: Math.round(W * tk), height: Math.round(H * tk), hidden: !big, title: 'Toca para elegir la zona de la vista previa' });
        const drawOv = () => { const x = ov.getContext('2d'); x.drawImage(work, 0, 0, ov.width, ov.height); x.strokeStyle = '#ff3b30'; x.lineWidth = 2; x.strokeRect(rx * tk, ry * tk, PW * tk, PH * tk); };
        ov.addEventListener('pointerdown', e => { const r = ov.getBoundingClientRect(); rx = Math.max(0, Math.min(W - PW, Math.round((e.clientX - r.left) / r.width * W - PW / 2))); ry = Math.max(0, Math.min(H - PH, Math.round((e.clientY - r.top) / r.height * H - PH / 2))); drawOv(); drawOrig(); preview(); });
        drawOrig(); applyCmp(); sizeNote();
        const ctrlCol = t('div', { class: 'ie-ctl' },
          t('p', { class: 'md-info', text: 'Todo se calcula en tu equipo. Empieza con «Automático» y afina. La vista previa muestra una zona al 100 % para que veas el ruido y la nitidez reales.' }),
          presets,
          grp('Ampliar', false, row('Tamaño final', scaleSel), sizeNoteEl),
          grp('Ruido', true, slider('dn', 'Ruido de luz (granulado)', 0, 1, .05, pc), slider('dc', 'Ruido de color (manchas)', 0, 1, .05, pc)),
          grp('Nitidez y detalle', true, slider('amt', 'Nitidez', 0, 3, .05, v => Math.round(v * 100) + ' %'), slider('rad', 'Radio', .5, 4, .1, v => v.toFixed(1) + ' px'), slider('thr', 'Proteger zonas lisas', 0, 20, 1, v => String(v)), slider('clarity', 'Claridad (contraste local)', -.5, 1, .05, sg)),
          grp('Luz', false, check('aco', 'Auto contraste'), slider('ev', 'Exposición', -2, 2, .1, v => (v > 0 ? '+' : '') + v.toFixed(1) + ' EV'), slider('sh', 'Sombras (aclarar)', -1, 1, .05, sg), slider('hl', 'Luces (recuperar)', -1, 1, .05, sg), slider('con', 'Contraste', -.5, .5, .05, sg)),
          grp('Color', false, check('awb', 'Balance de blancos automático'), slider('temp', 'Temperatura (frío ↔ cálido)', -1, 1, .05, sg), slider('vib', 'Viveza (protege los tonos de piel)', 0, 1, .05, pc), slider('sat', 'Saturación', -1, 1, .05, sg)),
          grp('Guardar', true, row('Formato', fmtSel), row('Calidad JPG / WebP', qR), saveOpts(), t('div', { class: 'btns', style: 'margin-top:10px' }, bGo, bUse), exportMsg));
        body.replaceChildren(t('div', { class: 'tpanel ie-grid' }, ctrlCol, t('div', { class: 'ie-prevcol' }, stage, t('label', { class: 'ie-cmpr' }, t('span', { text: 'Antes' }), cmpR, t('span', { text: 'Después' })), ov, status)));
        drawOv(); preset('auto');
        onLeave = () => { clearTimeout(tm); if (wk) wk.terminate(); wk = null; URL.revokeObjectURL(url); };
      }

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
        const bDown = t('button', { type: 'button', class: 'btn primary', text: 'Descargar recorte', onclick: async () => { try { const r = await exp(); flash('ok', (await exportCanvas(r.c, st.fmt, .93, '-' + st.shape)).text); } catch (e) { flash('err', 'No pude exportarlo: ' + e.message); } } });
        body.replaceChildren(t('div', { class: 'tpanel ie-grid' }, t('div', { class: 'ie-ctl' },
          t('p', { class: 'md-info', text: 'Elige la forma. Arrastra la imagen dentro de ella (o usa las flechas) y acércala con la rueda o el control.' }),
          row('Forma', shapeSel), row('Proporción', ratioSel), rrRow, row('Acercar', zr), row('Borde', t('span', { class: 'ie-inl' }, brd, bc)),
          row('Formato', t('span', { class: 'ie-inl' }, fmtSel, bgc)), row('Tamaño', outSel), saveOpts(), t('div', { class: 'btns', style: 'margin-top:12px' }, bDown, useBtn(async () => (await exp()).c, 'Usar para seguir editando'))), stage));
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
        const bDown = t('button', { type: 'button', class: 'btn primary', text: 'Descargar PNG sin fondo', onclick: async () => { try { flash('ok', (await exportCanvas(result(), 'png', 1, '-sin-fondo')).text); } catch (e) { flash('err', e.message); } } });
        compute(); sw.style.background = `rgb(${st.color})`; show();
        body.replaceChildren(t('div', { class: 'tpanel ie-grid' }, t('div', { class: 'ie-ctl' },
          t('p', { class: 'md-info', text: hasAlpha ? 'Esta imagen ya tiene zonas transparentes. Aquí se quita además el color de fondo que elijas.' : 'Detecto el color del fondo en los bordes y lo quito. Si falla, toca el fondo en la imagen. Funciona mejor con fondos lisos (estudio, pantalla, papel); no distingue objetos en fotos con fondos complicados.' }),
          row('Herramienta', toolSel), row('Color quitado', sw), row('Tolerancia', tolR), row('Suavizar borde', softR), row('Tamaño del pincel', brR), row('Qué quitar', modeSel),
          t('label', { class: 'svg-check', htmlFor: 'ie-df' }, df, ' Quitar el halo del color de fondo en los bordes'),
          saveOpts(), t('div', { class: 'btns', style: 'margin-top:12px' }, bDown, cmp, useBtn(async () => { const r = result(); return r; }, 'Usar para seguir editando'))), stage));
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
        const bDown = t('button', { type: 'button', class: 'btn primary', text: 'Descargar SVG', onclick: () => { if (svgText) { Visor.save(new Blob([svgText], { type: 'image/svg+xml' }), name + '.svg', { src: file }).then(h => flash('ok', 'SVG descargado' + (h === 'zip' ? ' en .zip con la fecha original' : '') + '.')); } } });
        const bOpen = t('button', { type: 'button', class: 'btn', text: 'Abrirlo en el editor SVG', onclick: () => { if (!svgText) return; Visor.shell.ingest([new File([svgText], name + '.svg', { type: 'image/svg+xml' })], { from: file.name }); } });
        body.replaceChildren(t('div', { class: 'tpanel ie-grid' }, t('div', { class: 'ie-ctl' },
          t('p', { class: 'md-info', text: 'Sigue los contornos de colores de la imagen y los dibuja como figuras vectoriales. Sirve para logos, íconos e ilustraciones; una foto se vuelve una versión «pintada».' }),
          row('Tipo', modeSel), cols, thr, bwRow, row('Detalle de formas', dr), row('Quitar ruido', br), row('Resolución de análisis', sz),
          t('label', { class: 'svg-check', htmlFor: 'ie-sm' }, sm, ' Curvas suaves (si no, esquinas rectas)'), stats,
          t('div', { class: 'btns', style: 'margin-top:12px' }, bDown, bOpen)), stage));
        run();
      }
      try { await loadFile(); setTab('enh'); } catch (e) { body.replaceChildren(t('p', { class: 'alert err', text: 'No pude abrir «' + file.name + '»: ' + e.message })); }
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
