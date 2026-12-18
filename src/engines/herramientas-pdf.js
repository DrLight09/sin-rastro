
(function () {
'use strict';
const { PDFDocument: PD, StandardFonts, rgb, degrees } = PDFLib;
const q = (s, r = document) => r.querySelector(s);
const el = (t, p, ...k) => {
  const e = document.createElement(t);
  for (const [a, v] of Object.entries(p || {})) {
    if (v == null || v === false) continue;
    if (a === 'class') e.className = v; else if (a === 'text') e.textContent = v;
    else if (a.startsWith('on')) e.addEventListener(a.slice(2), v);
    else if (a in e) e[a] = v; else e.setAttribute(a, v);
  }
  for (const c of k.flat()) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(String(c))); }
  return e;
};
const sz = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
const body = document.body, tbody = q('#tbody'), tmsg = q('#tmsg'), h1 = q('header h1'), lede = q('header .lede');
const ORIG = [h1.textContent, lede.textContent, document.title];

function setMode(t) {
  body.classList.toggle('mode-tools', t);
  q('#m-meta').setAttribute('aria-pressed', String(!t)); q('#m-tools').setAttribute('aria-pressed', String(t));
  h1.textContent = t ? 'Herramientas PDF' : ORIG[0];
  lede.textContent = t ? 'Une, ordena, rota, divide, sella, numera y firma tus PDF sin subirlos a ningún sitio.' : ORIG[1];
  document.title = t ? 'Herramientas PDF — sin conexión' : ORIG[2];
}
q('#m-meta').onclick = () => setMode(false);
q('#m-tools').onclick = () => setMode(true);

/* que soltar un archivo en este modo no abra el visor de metadatos */
['dragenter', 'dragover', 'dragleave', 'drop'].forEach(t => addEventListener(t, e => {
  if (!body.classList.contains('mode-tools')) return;
  e.preventDefault();
  if (!(e.target.closest && e.target.closest('.tdrop'))) { e.stopImmediatePropagation(); if (t === 'drop' && e.dataTransfer) window.__tools.add([...e.dataTransfer.files]); }
}, true));

let lastUrl = null;
function msg(kind, text, url) {
  tmsg.replaceChildren(); if (!text) return;
  const p = el('p', { class: 'alert ' + kind }, text);
  if (url) p.append(' ', el('button', { type: 'button', class: 'linkbtn', onclick: () => window.open(url, '_blank') }, 'Abrir para revisar'));
  tmsg.append(p);
}
function out(bytes, name) {
  if (lastUrl) URL.revokeObjectURL(lastUrl);
  const ext = name.split('.').pop().toLowerCase(), zip = ext === 'zip' || ext === 'txt';
  const MIME = { zip: 'application/zip', png: 'image/png', jpg: 'image/jpeg', txt: 'text/plain;charset=utf-8' };
  const url = lastUrl = URL.createObjectURL(new Blob([bytes], { type: MIME[ext] || 'application/pdf' }));
  const a = el('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  msg('ok', 'Listo: descargué «' + name + '» (' + sz(bytes.length) + '). El original no se tocó.', zip ? null : url);
}
const guard = (btn, fn) => async () => {
  btn.disabled = true; msg('', '');
  try { await fn(); } catch (e) { console.error(e); msg('err', e.message || 'Algo salió mal.'); }
  btn.disabled = false;
};
const rd = async f => new Uint8Array(await f.arrayBuffer());
const base = n => n.replace(/\.[^.]+$/, '');
const isPdf = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

function askPw(name) {
  return new Promise(res => {
    const dlg = el('dialog', { class: 'pwdlg', 'aria-label': 'Contraseña del PDF' });
    const inp = el('input', { type: 'password', id: 'pwdlg-in', autocomplete: 'new-password', required: true });
    const form = el('form', { method: 'dialog' }, el('p', null, '«' + name + '» tiene contraseña. Escríbela (solo se usa aquí, no se guarda).'),
      el('div', { class: 'field' }, el('label', { htmlFor: 'pwdlg-in', text: 'Contraseña' }), inp),
      el('div', { class: 'btns', style: 'margin-top:14px' }, el('button', { type: 'submit', class: 'btn primary', text: 'Abrir' }), el('button', { type: 'button', class: 'btn', text: 'Cancelar', onclick: () => dlg.close() })));
    let val = null;
    form.addEventListener('submit', () => { val = inp.value; });
    dlg.addEventListener('close', () => { dlg.remove(); res(val); });
    dlg.append(form); document.body.append(dlg); dlg.showModal(); inp.focus();
  });
}
async function loadPDF(bytes, name) {
  try { return await PD.load(bytes, { updateMetadata: false }); }
  catch (e) {
    if (!/encrypt/i.test((e.name || '') + (e.message || ''))) throw new Error('No pude abrir «' + name + '»; puede estar dañado.');
    const pw = await askPw(name);
    if (pw == null) throw new Error('Cancelado.');
    try { return await PD.load(bytes, { updateMetadata: false, password: pw }); }
    catch (e2) { throw new Error('Contraseña incorrecta o tipo de cifrado no admitido en «' + name + '».'); }
  }
}
/* SVG → bitmap: createImageBitmap no decodifica SVG en Chrome («The source image could not be decoded»), así que se dibuja con <img> */
async function svgBitmap(f) {
  let txt = await f.text(), w = 0, h = 0;
  try {
    const r = new DOMParser().parseFromString(txt, 'image/svg+xml').documentElement, vb = (r.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const num = a => { const m = /^\s*([\d.]+)\s*(px)?\s*$/.exec(r.getAttribute(a) || ''); return m ? +m[1] : 0; };
    w = num('width'); h = num('height');
    if ((!w || !h) && vb.length === 4 && vb[2] > 0 && vb[3] > 0) { const ar = vb[2] / vb[3]; if (w) h = w / ar; else if (h) w = h * ar; else { w = Math.max(vb[2], 1); h = w / ar; if (w < 512) { w = 1024; h = w / ar; } } }
    if (r.localName === 'svg' && !r.getAttribute('xmlns')) txt = txt.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  } catch (_) { /* se usa el tamaño por defecto */ }
  w = Math.round(w || 1024); h = Math.round(h || 1024);
  const k = Math.min(1, 4096 / Math.max(w, h)); w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
  const url = URL.createObjectURL(new Blob([txt], { type: 'image/svg+xml' })), im = new Image();
  try { await new Promise((ok, no) => { im.onload = ok; im.onerror = () => no(new Error('No pude dibujar «' + f.name + '»: el SVG tiene algo que el navegador no puede mostrar.')); im.src = url; }); }
  finally { URL.revokeObjectURL(url); }
  const c = el('canvas', { width: w, height: h }); c.getContext('2d').drawImage(im, 0, 0, w, h); return c;
}
async function toPng(f) {
  const isSvg = f.type === 'image/svg+xml' || /\.svg$/i.test(f.name);
  let c;
  if (isSvg) c = await svgBitmap(f);
  else { let bm; try { bm = await createImageBitmap(f); } catch (e) { throw new Error('Este navegador no puede abrir «' + f.name + '».'); } c = el('canvas', { width: bm.width, height: bm.height }); c.getContext('2d').drawImage(bm, 0, 0); }
  return new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer());
}
function parseRange(s, n) {
  s = (s || '').trim(); if (!s) return [...Array(n).keys()];
  const res = [];
  for (const part of s.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d*)-(\d*)$/.exec(part) || /^(\d+)$/.exec(part);
    if (!m) throw new Error('Rango no válido: «' + part + '». Ejemplo: 1-3, 5, 8-');
    const a = m.length === 2 ? +m[1] : (m[1] ? +m[1] : 1), b = m.length === 2 ? +m[1] : (m[2] ? +m[2] : n);
    if (a < 1 || b > n || a > b) throw new Error('El rango «' + part + '» no existe: el PDF tiene ' + n + ' páginas.');
    for (let i = a; i <= b; i++) res.push(i - 1);
  }
  return res;
}
function picker(o, onFiles) {
  const inp = el('input', { type: 'file', hidden: true, multiple: !!o.multi, accept: o.accept });
  const b = el('button', { type: 'button', class: 'drop tdrop' + (o.compact ? ' compact' : ''), style: o.compact ? 'padding:12px 16px' : null },
    el('span', { class: 'drop-title', text: o.title }), o.compact ? null : el('span', { class: 'drop-sub' }, 'o ', el('u', { text: 'elígelo desde tu equipo' })), o.compact ? null : el('span', { class: 'drop-types', text: o.types }));
  const go = fs => { fs = [...fs]; if (fs.length) onFiles(o.multi ? fs : [fs[0]]); };
  b.onclick = () => inp.click(); inp.onchange = () => { go(inp.files); inp.value = ''; };
  ['dragenter', 'dragover'].forEach(t => b.addEventListener(t, e => { e.preventDefault(); e.stopPropagation(); b.classList.add('over'); }));
  b.addEventListener('dragleave', e => { e.stopPropagation(); b.classList.remove('over'); });
  b.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); b.classList.remove('over'); go(e.dataTransfer.files); });
  return el('div', null, b, inp);
}
let uid = 0;
const fld = (label, ctrl, wide) => { ctrl.id = 'tf' + (++uid); return el('div', { class: 'field' + (wide ? ' wide' : '') }, el('label', { htmlFor: ctrl.id, text: label }), ctrl); };
const sel = (opts, val) => { const s = el('select'); opts.forEach(([v, t]) => s.append(el('option', { value: v, text: t, selected: v === val }))); return s; };
const num = (v, min, max, step) => el('input', { type: 'number', value: v, min, max, step: step || 1 });
const POS = [['tl', 'Arriba a la izquierda'], ['tc', 'Arriba al centro'], ['tr', 'Arriba a la derecha'], ['ml', 'Centro izquierda'], ['mc', 'Centro'], ['mr', 'Centro derecha'], ['bl', 'Abajo a la izquierda'], ['bc', 'Abajo al centro'], ['br', 'Abajo a la derecha']];
const hex = c => rgb(parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255);

/* geometría: trabajamos en coordenadas "como se ve la página" y lo pasamos a las internas (por si el PDF ya viene girado) */
function view(pg) {
  const { width: w, height: h } = pg.getSize(), r = ((pg.getRotation().angle % 360) + 360) % 360, sw = r % 180;
  return { w, h, r, W: sw ? h : w, H: sw ? w : h };
}
const toUser = (v, dx, dy) => v.r === 90 ? [v.w - dy, dx] : v.r === 180 ? [v.w - dx, v.h - dy] : v.r === 270 ? [dy, v.h - dx] : [dx, dy];
function anchor(pos, v, w, h, m) {
  return [pos[1] === 'l' ? m : pos[1] === 'r' ? v.W - m - w : (v.W - w) / 2, pos[0] === 't' ? v.H - m - h : pos[0] === 'b' ? m : (v.H - h) / 2];
}
function stampText(pg, text, font, size, color, opacity, ang, pos, m) {
  const v = view(pg), tw = font.widthOfTextAtSize(text, size), [bx, by] = anchor(pos, v, tw, size, m);
  const cx = bx + tw / 2, cy = by + size / 2, a = ang * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const [x, y] = toUser(v, cx - (tw / 2) * c + size * 0.35 * s, cy - (tw / 2) * s - size * 0.35 * c);
  pg.drawText(text, { x, y, size, font, color, opacity, rotate: degrees(ang + v.r) });
}
function stampImage(pg, img, w, h, pos, m) {
  const v = view(pg), [bx, by] = anchor(pos, v, w, h, m), [x, y] = toUser(v, bx, by);
  pg.drawImage(img, { x, y, width: w, height: h, rotate: degrees(v.r) });
}

/* ---------- Unir PDF e imágenes ---------- */
function toolJoin(box) {
  let items = [];
  const list = el('ul', { class: 'flist' }), size = sel([['orig', 'Igual que la imagen'], ['a4', 'A4 (con margen)']], 'a4');
  const btn = el('button', { type: 'button', class: 'btn primary', disabled: true }, 'Unir y descargar');
  const draw = () => {
    list.replaceChildren(...items.map((it, k) => el('li', { class: 'frow' },
      el('span', { class: 'nm' }, it.name, el('small', { text: (it.type === 'pdf' ? it.pages + (it.pages === 1 ? ' página' : ' páginas') : 'Imagen') + ' · ' + sz(it.bytes.length) })),
      el('button', { type: 'button', class: 'mini', title: 'Subir', disabled: !k, onclick: () => { [items[k - 1], items[k]] = [items[k], items[k - 1]]; draw(); } }, '↑'),
      el('button', { type: 'button', class: 'mini', title: 'Bajar', disabled: k === items.length - 1, onclick: () => { [items[k + 1], items[k]] = [items[k], items[k + 1]]; draw(); } }, '↓'),
      el('button', { type: 'button', class: 'mini', title: 'Quitar', onclick: () => { items.splice(k, 1); draw(); } }, '✕'))));
    btn.disabled = !items.length;
  };
  const add = async fs => {
    for (const f of fs) {
      try {
        const bytes = await rd(f);
        if (isPdf(f)) { const d = await loadPDF(bytes, f.name); items.push({ name: f.name, bytes, type: 'pdf', doc: d, pages: d.getPageCount() }); }
        else if (/^image\//.test(f.type)) items.push({ name: f.name, type: f.type === 'image/jpeg' ? 'jpg' : 'png', bytes: /^image\/(jpeg|png)$/.test(f.type) ? bytes : await toPng(f) });
        else throw new Error('«' + f.name + '» no es un PDF ni una imagen.');
      } catch (e) { msg('err', e.message); }
    }
    draw();
  };
  btn.onclick = guard(btn, async () => {
    const o = await PD.create();
    for (const it of items) {
      if (it.type === 'pdf') (await o.copyPages(it.doc, it.doc.getPageIndices())).forEach(p => o.addPage(p));
      else {
        const im = it.type === 'jpg' ? await o.embedJpg(it.bytes) : await o.embedPng(it.bytes);
        let pw = im.width, ph = im.height, w = pw, h = ph;
        if (size.value === 'a4') { const L = pw > ph, m = 24; pw = L ? 841.89 : 595.28; ph = L ? 595.28 : 841.89; const s = Math.min((pw - 2 * m) / im.width, (ph - 2 * m) / im.height); w = im.width * s; h = im.height * s; }
        o.addPage([pw, ph]).drawImage(im, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
      }
    }
    out(await o.save(), items.length === 1 ? base(items[0].name) + '.pdf' : 'unido.pdf');
  });
  box.append(el('h2', { text: 'Unir PDF e imágenes' }), el('p', { class: 'help', text: 'Suma varios PDF, JPG, PNG, WebP o GIF en un solo PDF. Con una sola imagen, la convierte a PDF. Ordénalos con las flechas.' }),
    (box._load = add, ''),
    list, el('div', { class: 'grid' }, fld('Tamaño de página de las imágenes', size)), el('div', { class: 'trow' }, btn));
}

/* ---------- Organizar y dividir ---------- */
function toolOrg(box) {
  let doc = null, name = '', pages = [];
  const grid = el('div', { class: 'pgrid' }), ctl = el('div', { hidden: true }), range = el('input', { type: 'text', placeholder: 'Ej.: 1-3, 5, 8-' });
  const draw = () => {
    grid.replaceChildren(...pages.map((p, k) => {
      const a = (((p.r + p.d) % 360) + 360) % 360, sw = a % 180, W = sw ? p.h : p.w, Hh = sw ? p.w : p.h, s = 70 / Math.max(W, Hh);
      const mb = (t, ti, fn, dis) => el('button', { type: 'button', class: 'mini', title: ti, disabled: dis, onclick: fn }, t);
      return el('div', { class: 'pcard' + (p.del ? ' off' : '') },
        el('div', { class: 'pbox' }, el('i', { style: 'width:' + W * s + 'px;height:' + Hh * s + 'px' }, el('b', { style: 'transform:rotate(' + p.d + 'deg)', text: 'F' }))),
        'Pág. ' + (k + 1),
        el('div', { class: 'row' },
          mb('←', 'Mover antes', () => { [pages[k - 1], pages[k]] = [pages[k], pages[k - 1]]; draw(); }, !k),
          mb('→', 'Mover después', () => { [pages[k + 1], pages[k]] = [pages[k], pages[k + 1]]; draw(); }, k === pages.length - 1),
          mb('↺', 'Girar a la izquierda', () => { p.d = (p.d + 270) % 360; draw(); }),
          mb('↻', 'Girar a la derecha', () => { p.d = (p.d + 90) % 360; draw(); }),
          mb(p.del ? '↩' : '✕', p.del ? 'Restaurar' : 'Eliminar', () => { p.del = !p.del; draw(); })));
    }));
  };
  const live = () => pages.filter(p => !p.del);
  const build = async list => {
    const o = await PD.create();
    (await o.copyPages(doc, list.map(p => p.i))).forEach((pg, k) => { pg.setRotation(degrees((((list[k].r + list[k].d) % 360) + 360) % 360)); o.addPage(pg); });
    return o.save();
  };
  const need = () => { if (!live().length) throw new Error('No queda ninguna página.'); };
  const b1 = el('button', { type: 'button', class: 'btn primary' }, 'Descargar PDF organizado');
  const b2 = el('button', { type: 'button', class: 'btn' }, 'Extraer estas páginas a un PDF');
  const b3 = el('button', { type: 'button', class: 'btn' }, 'Dividir: un PDF por rango (ZIP)');
  const b4 = el('button', { type: 'button', class: 'btn' }, 'Dividir: un PDF por página (ZIP)');
  b1.onclick = guard(b1, async () => { need(); out(await build(live()), base(name) + '-editado.pdf'); });
  b2.onclick = guard(b2, async () => { need(); const c = live(), ix = parseRange(range.value, c.length); out(await build(ix.map(i => c[i])), base(name) + '-extraido.pdf'); });
  b3.onclick = guard(b3, async () => {
    need(); const c = live(), parts = range.value.split(/[,;]+/).map(s => s.trim()).filter(Boolean);
    if (!parts.length) throw new Error('Escribe los rangos separados por comas, por ejemplo 1-3, 4-6, 7-. Cada uno será un PDF.');
    const z = new JSZip(); let n = 0;
    for (const part of parts) z.file(base(name) + '-parte-' + String(++n).padStart(2, '0') + ' (' + part + ').pdf', await build(parseRange(part, c.length).map(i => c[i])));
    out(await z.generateAsync({ type: 'uint8array' }), base(name) + '-partes.zip');
  });
  b4.onclick = guard(b4, async () => {
    need(); const z = new JSZip(), c = live();
    for (let k = 0; k < c.length; k++) z.file(base(name) + '-pag-' + String(k + 1).padStart(3, '0') + '.pdf', await build([c[k]]));
    out(await z.generateAsync({ type: 'uint8array' }), base(name) + '-paginas.zip');
  });
  const open = async fs => {
    try {
      const f = fs[0]; doc = await loadPDF(await rd(f), f.name); name = f.name;
      pages = doc.getPages().map((p, i) => { const { width, height } = p.getSize(); return { i, w: width, h: height, r: p.getRotation().angle, d: 0, del: false }; });
      ctl.hidden = false; draw(); msg('', '');
    } catch (e) { msg('err', e.message); }
  };
  ctl.append(
    el('div', { class: 'trow' },
      el('button', { type: 'button', class: 'btn', onclick: () => { pages.forEach(p => p.d = (p.d + 90) % 360); draw(); } }, 'Girar todas ↻'),
      el('button', { type: 'button', class: 'btn', onclick: () => { pages.reverse(); draw(); } }, 'Invertir orden')),
    grid,
    el('div', { class: 'grid' }, fld('Páginas a extraer o rangos a dividir (según el orden actual, sin las eliminadas)', range, true)),
    el('div', { class: 'trow' }, b1, b2, b3, b4));
  box.append(el('h2', { text: 'Organizar y dividir' }),
    el('p', { class: 'help', text: 'Reordena, gira o elimina páginas, extrae las que quieras o divide el PDF en varios. La «F» te muestra hacia dónde queda la parte de arriba de cada página.' }),
    (box._load = open, ''), ctl);
}

/* ---------- Texto: marca de agua / numeración ---------- */
function toolText(box, mode) {
  const W = mode === 'mark';
  let bytes = null, name = '', total = 0;
  const text = el('input', { type: 'text', value: W ? 'CONFIDENCIAL' : 'Página {n} de {t}' });
  const size = num(W ? 56 : 11, 6, 300), op = num(W ? 25 : 100, 5, 100), col = el('input', { type: 'color', value: W ? '#888888' : '#000000' });
  const ang = num(W ? 45 : 0, -180, 180), pos = sel(POS, W ? 'mc' : 'bc'), pg = el('input', { type: 'text', placeholder: 'Todas (ej.: 1-3, 5)' }), start = num(1, 0, 9999), mar = num(W ? 24 : 28, 0, 200);
  const btn = el('button', { type: 'button', class: 'btn primary', disabled: true }, 'Aplicar y descargar');
  btn.onclick = guard(btn, async () => {
    if (!text.value.trim()) throw new Error('Escribe el texto.');
    const d = await PD.load(bytes, { updateMetadata: false }), font = await d.embedFont(W ? StandardFonts.HelveticaBold : StandardFonts.Helvetica), ps = d.getPages();
    for (const i of parseRange(pg.value, ps.length)) {
      const t = text.value.replace(/\{n\}/g, i + +start.value).replace(/\{t\}/g, ps.length);
      try { stampText(ps[i], t, font, +size.value, hex(col.value), op.value / 100, +ang.value, pos.value, +mar.value); }
      catch (e) { throw new Error('El texto tiene caracteres que esta fuente no admite (usa letras latinas, números y signos comunes).'); }
    }
    out(await d.save(), base(name) + (W ? '-marcado.pdf' : '-numerado.pdf'));
  });
  const open = async fs => {
    try { const f = fs[0], b = await rd(f), d = await loadPDF(b, f.name); bytes = await d.save(); name = f.name; total = d.getPageCount(); btn.disabled = false; msg('ok', '«' + f.name + '» listo: ' + total + (total === 1 ? ' página.' : ' páginas.')); }
    catch (e) { msg('err', e.message); }
  };
  box.append(el('h2', { text: W ? 'Marca de agua o texto' : 'Numerar páginas' }),
    el('p', { class: 'help', text: W ? 'Estampa un texto (CONFIDENCIAL, BORRADOR, tu nombre…) en las páginas que elijas. Puedes usar {n} para el número de página y {t} para el total.' : 'Añade «Página 1 de 10» (o el formato que prefieras) en cada página. {n} es el número y {t} el total.' }),
    (box._load = open, ''),
    el('div', { class: 'grid' }, fld('Texto', text, true), fld('Posición', pos), fld('Tamaño de letra', size), fld('Color', col), fld('Opacidad (%)', op), fld('Giro (grados)', ang),
      fld('Margen al borde', mar), fld('Páginas', pg), W ? null : fld('Empezar a contar desde', start)),
    el('div', { class: 'trow' }, btn));
}

/* ---------- Firma o sello ---------- */
function toolSign(box) {
  let bytes = null, name = '', img = null, drawn = false;
  const cv = el('canvas', { width: 560, height: 200, class: 'sig', 'aria-label': 'Espacio para dibujar tu firma' }), g = cv.getContext('2d');
  g.lineWidth = 3.5; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#111';
  let dn = false; const pt = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
  cv.onpointerdown = e => { dn = drawn = true; cv.setPointerCapture(e.pointerId); const [x, y] = pt(e); g.beginPath(); g.moveTo(x, y); g.lineTo(x + .1, y + .1); g.stroke(); };
  cv.onpointermove = e => { if (!dn) return; const [x, y] = pt(e); g.lineTo(x, y); g.stroke(); };
  cv.onpointerup = cv.onpointercancel = () => { dn = false; };
  const clear = () => { g.clearRect(0, 0, cv.width, cv.height); drawn = false; };
  const pg = el('input', { type: 'text', placeholder: 'Última página (ej.: 1, 3-4)' }), pos = sel(POS, 'br'), wd = num(150, 20, 600), mar = num(36, 0, 200);
  const btn = el('button', { type: 'button', class: 'btn primary', disabled: true }, 'Colocar y descargar');
  async function sigPng() {
    const d = g.getImageData(0, 0, cv.width, cv.height).data; let x0 = cv.width, y0 = cv.height, x1 = 0, y1 = 0;
    for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) if (d[(y * cv.width + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, c = el('canvas', { width: w + 8, height: h + 8 });
    c.getContext('2d').drawImage(cv, x0, y0, w, h, 4, 4, w, h);
    return new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer());
  }
  btn.onclick = guard(btn, async () => {
    if (!img && !drawn) throw new Error('Dibuja tu firma o elige una imagen.');
    const d = await PD.load(bytes, { updateMetadata: false }), ps = d.getPages();
    const im = img ? (img.type === 'jpg' ? await d.embedJpg(img.bytes) : await d.embedPng(img.bytes)) : await d.embedPng(await sigPng());
    const w = +wd.value, h = w * im.height / im.width, idx = pg.value.trim() ? parseRange(pg.value, ps.length) : [ps.length - 1];
    idx.forEach(i => stampImage(ps[i], im, w, h, pos.value, +mar.value));
    out(await d.save(), base(name) + '-firmado.pdf');
  });
  const openPdf = async fs => {
    try { const f = fs[0], d = await loadPDF(await rd(f), f.name); bytes = await d.save(); name = f.name; btn.disabled = false; msg('ok', '«' + f.name + '» listo: ' + d.getPageCount() + ' páginas.'); }
    catch (e) { msg('err', e.message); }
  };
  const openImg = async fs => {
    try { const f = fs[0]; img = { type: f.type === 'image/jpeg' ? 'jpg' : 'png', bytes: /^image\/(jpeg|png)$/.test(f.type) ? await rd(f) : await toPng(f) }; msg('ok', 'Usaré la imagen «' + f.name + '» en lugar de la firma dibujada.'); }
    catch (e) { msg('err', 'No pude leer esa imagen.'); }
  };
  box.append(el('h2', { text: 'Firma o sello' }),
    el('p', { class: 'help', text: 'Dibuja tu firma (con el dedo, el mouse o un lápiz) o usa una imagen de tu firma o sello, y colócala en las páginas que elijas. No es una firma digital con certificado: es una firma visual.' }),
    (box._load = openPdf, ''),
    el('p', { class: 'help', style: 'margin-top:16px', text: 'Dibuja tu firma aquí:' }), cv,
    el('div', { class: 'trow' }, el('button', { type: 'button', class: 'btn', onclick: () => { clear(); img = null; msg('', ''); } }, 'Borrar firma'),
      el('label', { class: 'btn', style: 'display:inline-flex;align-items:center;cursor:pointer' }, 'O usar una imagen…', el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: e => { if (e.target.files[0]) openImg([e.target.files[0]]); e.target.value = ''; } }))),
    el('div', { class: 'grid' }, fld('Páginas', pg), fld('Posición', pos), fld('Ancho de la firma (puntos)', wd), fld('Margen al borde', mar)),
    el('div', { class: 'trow' }, btn));
}


/* ---------- Editar texto (pdf.js dibuja la página, pdf-lib guarda los cambios) ---------- */
const pdfjsReady = () => globalThis.pdfjsLib ? Promise.resolve(globalThis.pdfjsLib) : new Promise(r => addEventListener('pdfjs-ready', () => r(globalThis.pdfjsLib), { once: true }));
/* cierra un PDF anterior sin romperse si esta versión de pdf.js no trae destroy() */
const killPdf = d => { try { if (!d) return; if (d.loadingTask && d.loadingTask.destroy) d.loadingTask.destroy(); else if (d.destroy) d.destroy(); } catch (e) {} };
async function getPdfjs() {
  const lib = await pdfjsReady();
  if (!lib.GlobalWorkerOptions.workerSrc) lib.GlobalWorkerOptions.workerSrc = 'blob:pdfjs-inline'; /* el worker va incrustado y corre en la página */
  return lib;
}
const FK = { H: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'], T: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'], C: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'] };
const FAM = { H: 'Helvetica,Arial,sans-serif', T: '"Times New Roman",Times,serif', C: '"Courier New",monospace' };
const fontKey = b => FK[b.fam][(b.bold ? 1 : 0) + (b.ital ? 2 : 0)];
const boxRect = b => [b.x - 2, b.yN - b.size * 0.28, b.x + b.w + 2, b.y0 + b.size * 0.95];

/* agrupa los trozos de texto de pdf.js en líneas y luego en párrafos */
function findBlocks(tc, page) {
  const its = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const t = it.transform, size = Math.hypot(t[0], t[1]);
    if (!size || t[0] <= 0 || Math.abs(t[1]) > 0.05 * Math.abs(t[0])) continue;
    its.push({ s: it.str, x: t[4], y: t[5], w: it.width, size, fn: it.fontName, ff: (tc.styles[it.fontName] || {}).fontFamily || '' });
  }
  its.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of its) { const L = lines.find(l => Math.abs(l.y - it.y) < it.size * 0.3); if (L) L.its.push(it); else lines.push({ y: it.y, its: [it] }); }
  const segs = [];
  for (const L of lines) {
    L.its.sort((a, b) => a.x - b.x); let cur = null;
    for (const it of L.its) {
      const gap = cur ? it.x - (cur.x + cur.w) : 0;
      if (cur && gap < it.size * 0.9 && gap > -it.size) {
        cur.s += (gap > it.size * 0.15 && !/\s$/.test(cur.s) && !/^\s/.test(it.s) ? ' ' : '') + it.s; cur.w = it.x + it.w - cur.x;
      } else { cur = { s: it.s, x: it.x, y: L.y, w: it.w, size: it.size, fn: it.fn, ff: it.ff }; segs.push(cur); }
    }
  }
  const blocks = [];
  for (const sg of segs) {
    const b = blocks.find(b => {
      const last = b.lines[b.lines.length - 1], dy = last.y - sg.y;
      return dy > sg.size * 0.8 && dy < sg.size * 1.9 && Math.abs(sg.size - b.size) < 0.6 && sg.fn === b.fn &&
        (Math.abs(sg.x - b.x) < sg.size * 0.6 || (b.lines.length === 1 && Math.abs(sg.x - b.x) < sg.size * 3));
    });
    if (b) b.lines.push(sg); else blocks.push({ lines: [sg], x: sg.x, size: sg.size, fn: sg.fn, ff: sg.ff });
  }
  for (const b of blocks) {
    b.x = Math.min(...b.lines.map(l => l.x)); b.w = Math.max(...b.lines.map(l => l.x + l.w)) - b.x;
    b.y0 = b.lines[0].y; b.yN = b.lines[b.lines.length - 1].y; b.text = b.lines.map(l => l.s).join(' ');
    let nm = ''; try { if (page.commonObjs.has(b.fn)) nm = page.commonObjs.get(b.fn).name || ''; } catch (e) {}
    b.fam = /courier|mono|consol|menlo/i.test(nm) || b.ff === 'monospace' ? 'C' : b.ff === 'serif' || /times|georgia|garamond|cambria|minion|palatino/i.test(nm) ? 'T' : 'H';
    b.bold = /bold|black|heavy|demi/i.test(nm); b.ital = /italic|oblique/i.test(nm);
  }
  return blocks;
}
function wrapText(text, font, size, maxW) {
  const res = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/ +/)) { const t = line ? line + ' ' + word : word; if (line && font.widthOfTextAtSize(t, size) > maxW) { res.push(line); line = word; } else line = t; }
    res.push(line);
  }
  return res;
}

function toolEdit(box) {
  /* Todo el PDF en una sola vista con scroll; las páginas se dibujan solo cuando están cerca (ligero aunque tenga cientos). */
  let pdf = null, plain = null, name = '', zoom = 1, addMode = false, pages = [], lastW = 0;
  const view = el('div', { class: 'tview' }), wrapEl = el('div', { class: 'tedit-wrap', hidden: true }), mctx = el('canvas').getContext('2d');
  const info = el('span', { class: 'help' }), count = el('span', { class: 'help' }), zl = el('span', { class: 'zl', text: '100%' });
  const bt = (t, title, fn, cls) => el('button', { type: 'button', class: 'btn' + (cls ? ' ' + cls : ''), title, onclick: fn }, t);
  const addBtn = bt('Añadir texto nuevo', 'Añadir texto nuevo', () => setAdd(!addMode)), fsBtn = bt('Pantalla completa', 'Abrir el PDF a pantalla completa', () => setFull(!wrapEl.classList.contains('full')));
  const dlBtn = el('button', { type: 'button', class: 'btn primary', disabled: true }, 'Descargar PDF editado');
  const bar = el('div', { class: 'tbar2' }, bt('−', 'Alejar', () => setZoom(zoom / 1.25), 'zb'), zl, bt('+', 'Acercar', () => setZoom(zoom * 1.25), 'zb'), bt('Ajustar', 'Ajustar al ancho', () => setZoom(1)), addBtn, fsBtn, info, count, dlBtn);
  wrapEl.append(bar, view);

  const rectVp = (P, r) => { const t = P.vp.transform, f = (x, y) => [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]]; return [...f(r[0], r[1]), ...f(r[2], r[3])]; };
  const ptPdf = (P, X, Y) => { const t = P.vp.transform, dt = t[0] * t[3] - t[1] * t[2]; return [(t[3] * (X - t[4]) - t[2] * (Y - t[5])) / dt, (t[0] * (Y - t[5]) - t[1] * (X - t[4])) / dt]; };
  const lineRect = (b, l) => [l.x - 2, l.y - b.size * 0.28, l.x + l.w + 2, l.y + b.size * 0.95];
  const edited = () => pages.flatMap(P => P.blocks || []).filter(b => b.edit);
  const updCount = () => { const n = edited().length; count.textContent = n ? n + (n === 1 ? ' cambio' : ' cambios') : 'Sin cambios todavía'; dlBtn.disabled = !n; };
  const dprFor = vp => { const d = devicePixelRatio || 1; return vp.width * vp.height * d * d > 16e6 ? Math.sqrt(16e6 / (vp.width * vp.height)) : d; };
  const place = (P, r) => { const [x1, y1, x2, y2] = rectVp(P, r); return 'left:' + Math.min(x1, x2) + 'px;top:' + Math.min(y1, y2) + 'px;width:' + Math.abs(x2 - x1) + 'px;height:' + Math.abs(y2 - y1) + 'px;'; };

  function sample(P, b) {
    const d = P.canvas.width / P.vp.width, [x1, y1, x2, y2] = rectVp(P, boxRect(b)), ctx = P.ctx;
    const L = Math.max(0, Math.floor(Math.min(x1, x2) * d)), T = Math.max(0, Math.floor(Math.min(y1, y2) * d));
    const Wd = Math.min(P.canvas.width - L, Math.ceil(Math.abs(x2 - x1) * d)), Ht = Math.min(P.canvas.height - T, Math.ceil(Math.abs(y2 - y1) * d));
    const px = ctx.getImageData(Math.max(0, L - 2), Math.max(0, T - 2), 1, 1).data, bg = [px[0], px[1], px[2]];
    if (Wd < 1 || Ht < 1) return { bg, fg: [0, 0, 0] };
    const data = ctx.getImageData(L, T, Wd, Ht).data, lum = (r, g, bl) => r * .3 + g * .59 + bl * .11, bl0 = lum(...bg);
    let best = -1, fg = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) { const dd = Math.abs(lum(data[i], data[i + 1], data[i + 2]) - bl0); if (dd > best) { best = dd; fg = [data[i], data[i + 1], data[i + 2]]; } }
    return { bg, fg: best < 40 ? [0, 0, 0] : fg };
  }

  /* Texto sin editar: un recuadro POR LÍNEA (no uno por párrafo), así el hueco al lado de una línea corta queda libre.
     Texto editado o añadido: un recuadro con botones para quitarlo (✕) y, si es nuevo, moverlo (✥). */
  function drawLayer(P) {
    P.layer.replaceChildren(); P.divs.clear();
    for (const b of P.blocks) {
      const ds = [];
      if (b.edit || b.added) {
        const E = b.edit || { text: '', fg: [0, 0, 0], bg: null };
        const st = place(P, boxRect(b)) + 'color:rgb(' + E.fg + ');font-size:' + b.size * P.scale + 'px;font-family:' + FAM[b.fam] + ';font-weight:' + (b.bold ? 700 : 400) + ';font-style:' + (b.ital ? 'italic' : 'normal') + ';' + (E.bg ? 'background:rgb(' + E.bg + ');' : '');
        const d = el('div', { class: 'ptxt ed', style: st, tabIndex: 0, title: 'Clic para editar', onclick: e => { e.stopPropagation(); startEdit(P, b); }, onkeydown: e => { if (e.key === 'Enter') startEdit(P, b); } }, el('span', { text: E.text }));
        const x = el('button', { type: 'button', class: 'ptool px', title: b.added ? 'Eliminar este texto' : 'Deshacer este cambio', 'aria-label': b.added ? 'Eliminar este texto' : 'Deshacer este cambio', onclick: e => { e.stopPropagation(); if (b.added) P.blocks.splice(P.blocks.indexOf(b), 1); else delete b.edit; drawLayer(P); updCount(); } }, '✕');
        if (b.edit) d.append(x);
        if (b.added && b.edit) {
          const m = el('button', { type: 'button', class: 'ptool pm', title: 'Arrastra para mover', 'aria-label': 'Mover este texto' }, '✥');
          m.onclick = e => e.stopPropagation();
          m.onpointerdown = e => {
            e.preventDefault(); e.stopPropagation(); m.setPointerCapture(e.pointerId);
            const sx = e.clientX, sy = e.clientY, l0 = parseFloat(d.style.left), t0 = parseFloat(d.style.top);
            m.onpointermove = ev => { d.style.left = l0 + ev.clientX - sx + 'px'; d.style.top = t0 + ev.clientY - sy + 'px'; };
            m.onpointerup = m.onpointercancel = ev => {
              m.onpointermove = m.onpointerup = m.onpointercancel = null;
              const [ax, ay] = ptPdf(P, 0, 0), [bx, by] = ptPdf(P, ev.clientX - sx, ev.clientY - sy);
              b.x += bx - ax; b.y0 += by - ay; b.yN += by - ay; drawLayer(P);
            };
          };
          d.append(m);
        }
        ds.push(d);
      } else for (const l of b.lines) ds.push(el('div', { class: 'ptxt', style: place(P, lineRect(b, l)), tabIndex: 0, title: 'Clic para editar este texto', onclick: e => { e.stopPropagation(); startEdit(P, b); }, onkeydown: e => { if (e.key === 'Enter') startEdit(P, b); } }));
      P.divs.set(b, ds); ds.forEach(d => P.layer.append(d));
    }
  }
  function startEdit(P, b) {
    const ds = P.divs.get(b); if (!ds || !ds.length) return;
    const r = place(P, boxRect(b)), [x1, y1, x2, y2] = rectVp(P, boxRect(b));
    const ta = el('textarea', { class: 'tedit', value: b.edit ? b.edit.text : b.text, 'aria-label': 'Texto' });
    ta.style.cssText = r.replace(/width:[^;]+;height:[^;]+;/, '') + 'width:' + Math.max(Math.abs(x2 - x1) + 24, 200) + 'px;height:' + Math.max(Math.abs(y2 - y1) + 8, 36) + 'px;font-size:' + Math.max(12, b.size * P.scale) + 'px;font-family:' + FAM[b.fam];
    ds[0].replaceWith(ta); ds.slice(1).forEach(d => d.remove()); ta.focus(); ta.select();
    let cancel = false;
    ta.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); cancel = true; ta.blur(); } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) ta.blur(); };
    ta.onblur = () => {
      const t = ta.value.replace(/\r/g, ''), bl = P.blocks;
      if (!cancel) {
        if (b.added) {
          if (!t.trim()) bl.splice(bl.indexOf(b), 1);
          else { b.edit = { text: t, fg: [0, 0, 0], bg: null }; mctx.font = b.size + 'px Helvetica, Arial'; b.w = Math.max(40, ...t.split('\n').map(l => mctx.measureText(l).width)); b.yN = b.y0 - b.size * 1.2 * (t.split('\n').length - 1); }
        } else if (t === b.text) delete b.edit; else b.edit = { text: t, ...sample(P, b) };
      } else if (b.added && !b.edit) bl.splice(bl.indexOf(b), 1);
      drawLayer(P); updCount();
    };
  }
  function onLayerClick(P, e) {
    if (!addMode || e.target !== P.layer) return;
    const size = 12, [px, py] = ptPdf(P, e.offsetX, e.offsetY + size * P.scale * 0.8), b = { added: true, x: px, y0: py, yN: py, size, w: 60, lines: [], text: '', fam: 'H', bold: false, ital: false };
    P.blocks.push(b); setAdd(false); drawLayer(P); startEdit(P, b);
  }
  function setAdd(v) { addMode = v; addBtn.setAttribute('aria-pressed', String(v)); view.classList.toggle('adding', v); addBtn.textContent = v ? 'Toca la página donde va el texto… (Esc cancela)' : 'Añadir texto nuevo'; }
  function setFull(v) { wrapEl.classList.toggle('full', v); fsBtn.textContent = v ? 'Salir de pantalla completa' : 'Pantalla completa'; requestAnimationFrame(() => { layoutAll(); }); }
  wrapEl.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (addMode) setAdd(false); else if (wrapEl.classList.contains('full')) setFull(false); });

  /* ---- páginas: tamaño, zoom y dibujo perezoso ---- */
  function makePage(i) {
    const canvas = el('canvas'), layer = el('div', { class: 'tlayer' }), stage = el('div', { class: 'tstage' }, canvas, layer);
    const P = { i, canvas, layer, stage, ctx: canvas.getContext('2d', { willReadFrequently: true }), blocks: null, divs: new Map(), vp: null, scale: 1, ver: 0, rendered: false, busy: false, page: null };
    layer.addEventListener('click', e => onLayerClick(P, e)); return P;
  }
  function layout(P) {
    const v1 = P.page.getViewport({ scale: 1 }), w0 = Math.max(300, Math.min((view.clientWidth || box.clientWidth || 800) - 24, 900));
    P.scale = w0 / v1.width * zoom; P.vp = P.page.getViewport({ scale: P.scale }); P.ver++;
    P.stage.style.width = P.vp.width + 'px'; P.stage.style.height = P.vp.height + 'px';
    if (!P.busy) { P.rendered = false; P.layer.replaceChildren(); }
  }
  function layoutAll(top) { if (!pages.length) return; lastW = view.clientWidth; const r = view.scrollHeight ? (view.scrollTop + view.clientHeight / 2) / view.scrollHeight : 0; pages.forEach(layout); view.scrollTop = top ? 0 : r * view.scrollHeight - view.clientHeight / 2; refresh(); }
  function setZoom(z) { z = Math.min(3, Math.max(0.5, Math.round(z * 100) / 100)); if (z === zoom) return; zoom = z; zl.textContent = Math.round(z * 100) + '%'; layoutAll(); }
  async function render(P) {
    if (P.busy) return; P.busy = true;
    try {
      let v;
      do {
        v = P.ver; const vp = P.vp, d = dprFor(vp);
        P.canvas.width = Math.ceil(vp.width * d); P.canvas.height = Math.ceil(vp.height * d); P.canvas.style.width = vp.width + 'px'; P.canvas.style.height = vp.height + 'px';
        await P.page.render({ canvasContext: P.ctx, viewport: P.page.getViewport({ scale: P.scale * d }) }).promise;
        if (!P.blocks) P.blocks = findBlocks(await P.page.getTextContent(), P.page);
      } while (v !== P.ver);
      P.rendered = true; drawLayer(P);
    } catch (e) { console.error(e); msg('err', 'No pude dibujar la página ' + (P.i + 1) + ': ' + (e.message || e)); }
    P.busy = false;
  }
  function refresh() {
    const vr = view.getBoundingClientRect(), m = 900; let cur = 0, found = false;
    for (const P of pages) {
      const r = P.stage.getBoundingClientRect(), near = r.bottom > vr.top - m && r.top < vr.bottom + m;
      if (near && !P.rendered && !P.busy) render(P);
      else if (!near && P.rendered && !P.busy && !P.layer.querySelector('textarea')) { P.canvas.width = P.canvas.height = 1; P.layer.replaceChildren(); P.rendered = false; }
      if (!found && r.bottom > vr.top + vr.height * 0.3) { cur = P.i; found = true; }
    }
    info.textContent = 'Página ' + (cur + 1) + ' de ' + pages.length;
  }
  let tick = 0; view.addEventListener('scroll', () => { if (!tick) tick = requestAnimationFrame(() => { tick = 0; refresh(); }); }, { passive: true });
  view.addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); } }, { passive: false });
  /* clic derecho (o botón central) mantenido + arrastrar = mover el documento hacia donde quieras */
  let pan = null;
  view.addEventListener('pointerdown', e => {
    if ((e.button !== 2 && e.button !== 1) || e.pointerType !== 'mouse' || e.target.closest('textarea')) return;
    e.preventDefault(); pan = { x: e.clientX, y: e.clientY, l: view.scrollLeft, t: view.scrollTop, moved: false }; view.setPointerCapture(e.pointerId); view.classList.add('panning');
  });
  view.addEventListener('pointermove', e => {
    if (!pan) return; const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) pan.moved = true;
    view.scrollLeft = pan.l - dx; view.scrollTop = pan.t - dy;
  });
  const endPan = () => { if (!pan) return; view.classList.remove('panning'); const m = pan.moved; pan = null; if (m) view._noMenu = Date.now(); };
  view.addEventListener('pointerup', endPan); view.addEventListener('pointercancel', endPan);
  view.addEventListener('contextmenu', e => { if (pan || (view._noMenu && Date.now() - view._noMenu < 400)) e.preventDefault(); });
  if (globalThis.ResizeObserver) new ResizeObserver(() => { if (pages.length && Math.abs(view.clientWidth - lastW) > 4) layoutAll(); }).observe(view);

  dlBtn.onclick = guard(dlBtn, async () => {
    const list = pages.map(P => [P.i, (P.blocks || []).filter(b => b.edit)]).filter(x => x[1].length);
    if (!list.length) throw new Error('Todavía no hay cambios.');
    const d = await PD.load(plain, { updateMetadata: false }), fonts = {}, pgs = d.getPages();
    for (const [p, bs] of list) {
      const pg = pgs[p], pageW = pg.getSize().width;
      for (const b of bs) {
        const key = fontKey(b); const font = fonts[key] || (fonts[key] = await d.embedFont(StandardFonts[key])), size = b.size;
        const bad = [...new Set([...b.edit.text].filter(c => c !== '\n').filter(c => { try { font.widthOfTextAtSize(c, size); return false; } catch (e) { return true; } }))];
        if (bad.length) throw new Error('Estos caracteres no se pueden escribir con las fuentes del PDF: ' + bad.join(' ') + '. Usa letras latinas, números y signos comunes.');
        const single = !b.added && b.lines.length === 1, full = Math.max(...b.edit.text.split('\n').map(l => font.widthOfTextAtSize(l, size)));
        const maxW = b.added ? pageW - b.x - 16 : single ? Math.max(b.w, Math.min(pageW - b.x - 24, full)) : b.w;
        const ls = wrapText(b.edit.text, font, size, maxW), lead = !b.added && b.lines.length > 1 ? (b.y0 - b.yN) / (b.lines.length - 1) : size * 1.2;
        if (!b.added) {
          const wd = Math.max(b.w, ...ls.map(l => font.widthOfTextAtSize(l, size)));
          pg.drawRectangle({ x: b.x - 2, y: b.yN - size * 0.28, width: wd + 4, height: (b.y0 - b.yN) + size * 1.15, color: rgb(...b.edit.bg.map(v => v / 255)), borderWidth: 0 });
        }
        ls.forEach((l, k) => { if (l) pg.drawText(l, { x: b.x, y: b.y0 - k * lead, size, font, color: rgb(...b.edit.fg.map(v => v / 255)) }); });
      }
    }
    out(await d.save(), base(name) + '-texto-editado.pdf');
  });

  const open = async fs => {
    try {
      const f = fs[0], d = await loadPDF(await rd(f), f.name), lib = await getPdfjs();
      plain = await d.save(); name = f.name; killPdf(pdf);
      pdf = await lib.getDocument({ data: plain.slice(), isEvalSupported: false, verbosity: 0 }).promise;
      pages = []; view.replaceChildren(); zoom = 1; zl.textContent = '100%'; setAdd(false); updCount(); msg('', ''); wrapEl.hidden = false;
      for (let i = 1; i <= pdf.numPages; i++) { const P = makePage(i - 1); P.page = await pdf.getPage(i); pages.push(P); view.append(P.stage); }
      layoutAll(true);
    } catch (e) { console.error(e); msg('err', e.message || 'No pude abrir este PDF.'); }
  };
  box.append(el('h2', { text: 'Editar texto' }),
    el('p', { class: 'help', text: 'Todo el PDF está en una sola vista: desplázate, acerca o aleja, o ábrelo a pantalla completa. Haz clic en un texto para cambiarlo (Ctrl+Enter o salir del cuadro lo confirma, Esc cancela; vacío lo quita). Con «Añadir texto nuevo» eliges el sitio en la página; luego puedes moverlo (✥) o eliminarlo (✕). El texto nuevo usa una fuente parecida (Helvetica, Times o Courier), y el texto viejo queda tapado, no eliminado del archivo.' }),
    (box._load = open, ''), wrapEl);
}

/* ---------- Convertir PDF a imágenes o texto ---------- */
function toolConv(box) {
  let pdf = null, name = '', n = 0;
  const dest = sel([['img', 'Imágenes (PNG o JPG)'], ['txt', 'Texto (.txt)']], 'img');
  const fmt = sel([['png', 'PNG (mejor calidad, pesa más)'], ['jpeg', 'JPG (más liviano)']], 'png');
  const dpi = sel([['72', 'Normal (72 ppp)'], ['150', 'Buena (150 ppp)'], ['220', 'Alta (220 ppp)'], ['300', 'Muy alta (300 ppp)']], '150');
  const mode = sel([['sep', 'Una imagen por página (ZIP si son varias)'], ['one', 'Todas las páginas en una sola imagen larga']], 'sep');
  const pg = el('input', { type: 'text', placeholder: 'Todas (ej.: 1-3, 5)' });
  const fFmt = fld('Formato de imagen', fmt), fDpi = fld('Calidad', dpi), fMode = fld('Resultado', mode, true);
  const btn = el('button', { type: 'button', class: 'btn primary', disabled: true }, 'Convertir y descargar');
  const sync = () => [fFmt, fDpi, fMode].forEach(f => f.hidden = dest.value !== 'img');
  dest.onchange = sync;
  const tick = () => new Promise(r => setTimeout(r));
  const blobOf = (c, t) => new Promise(r => c.toBlob(r, t === 'jpeg' ? 'image/jpeg' : 'image/png', 0.92));
  const u8 = async b => new Uint8Array(await b.arrayBuffer());
  async function renderPage(i, dpiV) {
    const page = await pdf.getPage(i + 1), v1 = page.getViewport({ scale: 1 });
    const sc = Math.min(dpiV / 72, 8000 / Math.max(v1.width, v1.height)), v = page.getViewport({ scale: sc });
    const c = el('canvas', { width: Math.ceil(v.width), height: Math.ceil(v.height) }), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, viewport: v }).promise; page.cleanup();
    return c;
  }
  btn.onclick = guard(btn, async () => {
    const ix = parseRange(pg.value, n), b0 = base(name);
    if (dest.value === 'txt') {
      let txt = '';
      for (const [k, i] of ix.entries()) {
        msg('ok', 'Leyendo página ' + (k + 1) + ' de ' + ix.length + '…'); await tick();
        const tc = await (await pdf.getPage(i + 1)).getTextContent();
        txt += (ix.length > 1 ? '\n\n--- Página ' + (i + 1) + ' ---\n\n' : '') + tc.items.map(t => t.str + (t.hasEOL ? '\n' : '')).join('').trim();
      }
      if (!txt.replace(/[-\s\d Página]/g, '')) throw new Error('No encontré texto en este PDF. Si es un escaneo (una foto), conviértelo a imágenes.');
      return out(new TextEncoder().encode(txt.trim() + '\n'), b0 + '.txt');
    }
    const ext = fmt.value === 'jpeg' ? 'jpg' : 'png', s = +dpi.value;
    if (mode.value === 'one' && ix.length > 1) {
      const cs = []; let H = 0, W = 0;
      for (const [k, i] of ix.entries()) {
        msg('ok', 'Convirtiendo página ' + (k + 1) + ' de ' + ix.length + '…'); await tick();
        const c = await renderPage(i, s); cs.push(c); H += c.height; W = Math.max(W, c.width);
        if (H > 30000) throw new Error('La imagen larga quedaría demasiado grande. Baja la calidad o elige menos páginas.');
      }
      const big = el('canvas', { width: W, height: H }), g = big.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      let y = 0; for (const c of cs) { g.drawImage(c, (W - c.width) / 2, y); y += c.height; c.width = c.height = 0; }
      return out(await u8(await blobOf(big, fmt.value)), b0 + '.' + ext);
    }
    const z = new JSZip(); let single = null;
    for (const [k, i] of ix.entries()) {
      msg('ok', 'Convirtiendo página ' + (k + 1) + ' de ' + ix.length + '…'); await tick();
      const c = await renderPage(i, s), bytes = await u8(await blobOf(c, fmt.value)); c.width = c.height = 0;
      single = bytes; z.file(b0 + '-pag-' + String(i + 1).padStart(String(n).length, '0') + '.' + ext, bytes);
    }
    if (ix.length === 1) out(single, b0 + '-pag-' + (ix[0] + 1) + '.' + ext);
    else out(await z.generateAsync({ type: 'uint8array', compression: 'STORE' }), b0 + '-imagenes.zip');
  });
  const open = async fs => {
    try {
      const f = fs[0], d = await loadPDF(await rd(f), f.name), lib = await getPdfjs();
      killPdf(pdf);
      pdf = await lib.getDocument({ data: (await d.save()).slice(), isEvalSupported: false, verbosity: 0 }).promise;
      name = f.name; n = pdf.numPages; btn.disabled = false; msg('ok', '«' + f.name + '» listo: ' + n + (n === 1 ? ' página.' : ' páginas.'));
    } catch (e) { console.error(e); msg('err', e.message || 'No pude abrir este PDF.'); }
  };
  box.append(el('h2', { text: 'Convertir PDF' }),
    el('p', { class: 'help', text: 'Convierte un PDF en imágenes (cada página por separado o todo en una sola imagen larga) o saca su texto a un archivo .txt. Para pasar imágenes a PDF usa «Unir».' }),
    (box._load = open, ''),
    el('div', { class: 'grid' }, fld('Convertir a', dest), fFmt, fDpi, fMode, fld('Páginas', pg)),
    el('div', { class: 'trow' }, btn));
}

/* ---------- menú ---------- */
const TOOLS = [['join', 'Unir', toolJoin], ['org', 'Organizar y dividir', toolOrg], ['sign', 'Firma o sello', toolSign], ['conv', 'Convertir PDF', toolConv], ['num', 'Numerar páginas', b => toolText(b, 'num')], ['mark', 'Marca de agua', b => toolText(b, 'mark')], ['edit', 'Editar texto', toolEdit]];
const tnav = q('#tnav'), tws = q('#tws');
const W = { files: [], cur: 0, tool: 'join' };
const pdfsOf = () => W.files.filter(f => f.type === 'pdf');
const ANY = '.pdf,application/pdf,image/*';
async function addFiles(fs) {
  fs = [...fs]; window.Visor && Visor.workspace.add(fs, { quiet: true });
  for (const f of fs) {
    try {
      const bytes = await rd(f);
      if (isPdf(f)) {
        const d = await loadPDF(bytes, f.name), plain = await d.save();
        W.files.push({ type: 'pdf', name: f.name, pages: d.getPageCount(), size: plain.length, file: new File([plain], f.name, { type: 'application/pdf' }) });
      } else if (/^image\//.test(f.type)) W.files.push({ type: 'img', name: f.name, size: bytes.length, file: f });
      else throw new Error('«' + f.name + '» no es un PDF ni una imagen.');
    } catch (e) { msg('err', e.message); }
  }
  W.cur = Math.min(W.cur, Math.max(0, pdfsOf().length - 1));
  drawWs(); if (W.files.length) openTool(W.tool);
}
function drawWs() {
  const has = W.files.length > 0;
  tws.replaceChildren(); tnav.hidden = tbody.hidden = !has;
  if (!has) {
    tws.append(el('div', { class: 'tpanel' }, el('h2', { text: '1. Sube tu archivo' }),
      el('p', { class: 'help', text: 'Primero sube tu PDF (o tus imágenes). Después eliges qué quieres hacer con él.' }),
      picker({ multi: true, accept: ANY, title: 'Arrastra aquí tu PDF o tus imágenes', types: 'PDF, JPG, PNG, WebP, GIF · Puedes subir varios' }, addFiles)));
    return;
  }
  const pdfs = pdfsOf(), multi = pdfs.length > 1;
  const choose = f => { W.cur = pdfs.indexOf(f); drawWs(); openTool(W.tool); };
  const list = el('ul', { class: 'flist', role: multi ? 'radiogroup' : null, 'aria-label': 'Archivo que usan las herramientas' }, W.files.map((f, k) => {
    const pk = multi && f.type === 'pdf', on = pk && pdfs[W.cur] === f;
    return el('li', { class: 'frow' + (pk ? ' pick' : '') + (on ? ' sel' : ''), role: pk ? 'radio' : null, 'aria-checked': pk ? String(on) : null, tabIndex: pk ? 0 : null,
      title: pk ? (on ? 'Este es el archivo que usan las herramientas' : 'Toca para usar este archivo') : null,
      onclick: pk ? () => { if (!on) choose(f); } : null,
      onkeydown: pk ? e => { if ((e.key === 'Enter' || e.key === ' ') && !on) { e.preventDefault(); choose(f); } } : null },
      el('span', { class: 'nm' }, (pk ? (on ? '◉ ' : '○ ') : '✓ ') + f.name,
        el('small', { text: (f.type === 'pdf' ? f.pages + (f.pages === 1 ? ' página' : ' páginas') : 'Imagen' + (multi ? ' · solo se usa en «Unir»' : '')) + ' · ' + sz(f.size) })),
      on ? el('span', { class: 'tag', text: 'EN USO' }) : null,
      el('button', { type: 'button', class: 'mini', title: 'Quitar este archivo', 'aria-label': 'Quitar ' + f.name, onclick: e => { e.stopPropagation(); W.files.splice(k, 1); W.cur = 0; msg('', ''); drawWs(); if (W.files.length) openTool(W.tool); } }, '✕'));
  }));
  const hint = multi ? el('p', { class: 'help', text: 'Toca un PDF para elegir cuál usan las herramientas. «Unir» junta todos los archivos.' }) : null;
  tws.append(el('div', { class: 'tpanel' }, el('h2', { text: '1. Tus archivos' }), hint, list,
    picker({ multi: true, compact: true, accept: ANY, title: '+ Añadir más archivos' }, addFiles)),
    el('h2', { class: 'tstep', text: '2. Elige qué hacer' }));
}
function openTool(id) {
  W.tool = id; msg('', '');
  [...tnav.children].forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === id)));
  const panel = el('div', { class: 'tpanel' }); tbody.replaceChildren(panel);
  const t = TOOLS.find(t => t[0] === id), pdfs = pdfsOf();
  if (id !== 'join' && !pdfs.length) {
    panel.append(el('h2', { text: t[1] }), el('p', { class: 'help', text: 'Esta herramienta trabaja con PDF y por ahora solo subiste imágenes. Sube un PDF arriba, o usa «Unir» para convertir tus imágenes en un PDF.' }));
    return;
  }
  t[2](panel);
  if (panel._load) panel._load(id === 'join' ? W.files.map(f => f.file) : [pdfs[Math.min(W.cur, pdfs.length - 1)].file]);
}
window.__tools = { add: addFiles, set: async fs => { W.files.length = 0; W.cur = 0; msg('', ''); await addFiles(fs); if (!W.files.length) drawWs(); } };
TOOLS.forEach(([id, label]) => tnav.append(el('button', { type: 'button', class: 'tabbtn', 'data-id': id, 'aria-pressed': 'false', onclick: () => openTool(id) }, label)));
drawWs();
})();
