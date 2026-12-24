/* Acción: ver, editar y limpiar archivos SVG.
   Todo local. El SVG nunca se inserta tal cual en la página: la vista fiel usa <img> con un blob (así no ejecuta scripts ni carga nada externo),
   y el editor de elementos dibuja una copia saneada dentro de un Shadow DOM (sin scripts, eventos ni enlaces externos). */
(() => {
  'use strict';
  Visor.kinds.register({ id: 'svg', label: 'SVG', order: 25, test: f => f.type === 'image/svg+xml' || /^svgz?$/.test(Visor.ext(f.name)) });

  /* ---------- espacios de nombres ---------- */
  const NS = {
    svg: 'http://www.w3.org/2000/svg', xlink: 'http://www.w3.org/1999/xlink', xml: 'http://www.w3.org/XML/1998/namespace', xmlns: 'http://www.w3.org/2000/xmlns/',
    xhtml: 'http://www.w3.org/1999/xhtml', rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#', dc: 'http://purl.org/dc/elements/1.1/', cc: 'http://creativecommons.org/ns#', dct: 'http://purl.org/dc/terms/',
  };
  const STD_NS = new Set([NS.svg, NS.xlink, NS.xml, NS.xmlns, NS.xhtml, 'http://www.w3.org/1998/Math/MathML', 'http://www.w3.org/2001/xml-events']);
  const META_NS = new Set([NS.rdf, NS.dc, NS.cc, NS.dct, 'http://web.resource.org/cc/', 'http://www.w3.org/2000/01/rdf-schema#', 'http://xmlns.com/foaf/0.1/']);
  const foreign = uri => !!uri && !STD_NS.has(uri) && !META_NS.has(uri);
  const PROGRAMS = [[/inkscape|sodipodi/i, 'Inkscape'], [/ns\.adobe\.com/i, 'Adobe Illustrator'], [/bohemiancoding/i, 'Sketch'], [/serif\.com/i, 'Affinity'], [/boxy-svg/i, 'Boxy SVG'],
    [/vectornator|linearity/i, 'Vectornator'], [/corel/i, 'CorelDRAW'], [/gravit/i, 'Gravit Designer']];
  const progOf = uri => (PROGRAMS.find(([r]) => r.test(uri)) || [0, 'otro programa'])[1];
  const PATH_ATTRS = new Set(['docname', 'export-filename', 'absref']);
  const LOCAL_PATH = /^(file:|[a-zA-Z]:[\\/]|\\\\|\/(Users|home|var|mnt|tmp|Volumes|root)\/|~\/)/;
  const EXTERNAL = /^\s*(https?:)?\/\//i;
  const RASTER = /^data:image\/(png|jpe?g|webp|gif);base64,/i;
  const MAX_BYTES = 40 * 2 ** 20;

  const plural = (n, a, b) => n.toLocaleString('es') + ' ' + (n === 1 ? a : b);
  const trunc = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const kb = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  const t = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'style') e.style.cssText = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e) e[k] = v; else e.setAttribute(k, v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  };

  /* ---------- lectura y escritura del archivo ---------- */
  async function readSvg(file) {
    if (file.size > MAX_BYTES) throw new Error('es demasiado grande para abrirlo aquí (más de 40 MB).');
    let b = new Uint8Array(await file.arrayBuffer()), gz = false;
    if (b[0] === 0x1F && b[1] === 0x8B) {                                           // .svgz (comprimido)
      if (typeof DecompressionStream !== 'function') throw new Error('este navegador no puede descomprimir .svgz.');
      gz = true; b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    }
    if (b[0] === 0xFF && b[1] === 0xFE) return { text: new TextDecoder('utf-16le').decode(b.subarray(2)), enc: 'UTF-16', gz };
    if (b[0] === 0xFE && b[1] === 0xFF) return { text: new TextDecoder('utf-16be').decode(b.subarray(2)), enc: 'UTF-16', gz };
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^\uFEFF/, ''), enc: 'UTF-8', gz }; }
    catch (e) { return { text: new TextDecoder('windows-1252').decode(b), enc: 'Windows-1252', gz }; }
  }
  /* se guarda siempre en UTF-8; si la declaración XML decía otra codificación, se corrige para que el archivo no se corrompa */
  const fixDecl = s => s.replace(/^(\s*<\?xml\b[^>]*?\bencoding\s*=\s*)(["'])[^"']*\2/i, '$1"UTF-8"');

  /* ---------- análisis XML ---------- */
  const ERR_ES = [[/Unexpected closing tag: \{[^}]*\}(\S+) != \{[^}]*\}(\S+)/i, 'Se cerró <$1>, pero antes había que cerrar <$2>'], [/Unexpected closing tag: (\S+)/i, 'Etiqueta de cierre inesperada: $1'], [/Opening and ending tag mismatch/i, 'Una etiqueta no se cierra como se abrió'], [/Extra content at the end/i, 'Hay contenido sobrante al final del archivo'],
    [/Premature end of data/i, 'El archivo termina antes de tiempo (falta cerrar una etiqueta)'], [/Specification mandates value for attribute (\S+)/i, 'El atributo «$1» no tiene valor'],
    [/Namespace prefix (\S+) .*not defined/i, 'El prefijo «$1» no está declarado (falta xmlns:$1)'], [/AttValue: " or ' expected/i, 'A un atributo le faltan las comillas'],
    [/Unescaped '<' not allowed in attributes values/i, 'Un «<» dentro de un atributo debe escribirse &lt;'], [/xmlParseEntityRef|EntityRef: expecting ';'/i, 'Hay un «&» suelto: escríbelo como &amp;'],
    [/Entity '(\S+)' not defined/i, 'La entidad «&$1;» no está definida'], [/StartTag: invalid element name/i, 'Nombre de etiqueta no válido'], [/Document is empty/i, 'El archivo está vacío'],
    [/Attribute (\S+) redefined/i, 'El atributo «$1» está repetido']];
  function parse(text) {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const pe = doc.getElementsByTagName('parsererror')[0];
    if (pe) {
      const raw = (pe.textContent || '').trim();
      let m = /error on line (\d+) at column (\d+):\s*([^\n]*)/i.exec(raw), line = 0, col = 0, msg = raw.split('\n')[0];
      if (m) { line = +m[1]; col = +m[2]; msg = m[3]; }
      else if ((m = /(?:Line Number|line) (\d+), Column (\d+)/i.exec(raw))) { line = +m[1]; col = +m[2]; msg = raw.split('\n')[0].replace(/^XML Parsing Error:\s*/i, ''); }
      msg = msg.replace(/\s*Below is a rendering.*$/i, '');
      for (const [rx, es] of ERR_ES) { const m2 = rx.exec(msg); if (m2) { msg = es.replace(/\$(\d)/g, (_, i) => m2[i]); break; } }
      return { doc: null, err: { line, col, msg: msg.trim() } };
    }
    const r = doc.documentElement;
    if (!r || r.localName !== 'svg') return { doc: null, err: { line: 1, col: 1, msg: 'La etiqueta principal no es <svg>.' } };
    if (r.namespaceURI !== NS.svg) return { doc: null, err: { line: 1, col: 1, msg: 'Falta xmlns="http://www.w3.org/2000/svg" en la etiqueta <svg>: sin eso el navegador no lo dibuja.' } };
    return { doc, err: null };
  }
  function ser(doc, orig) {
    const xs = new XMLSerializer(), out = [];
    const m = orig && /^\uFEFF?\s*(<\?xml\b[^>]*\?>)/.exec(orig);
    if (m) out.push(fixDecl(m[1]));
    for (const n of doc.childNodes) out.push(xs.serializeToString(n));
    return out.join('\n') + (orig && /\n\s*$/.test(orig) ? '\n' : '');
  }

  /* ---------- tamaño propio del SVG ---------- */
  function intrinsic(root) {
    const L = a => {
      const m = /^\s*(-?[\d.]+(?:e[+-]?\d+)?)\s*(px|pt|pc|mm|cm|in|em|ex|%)?\s*$/i.exec(root.getAttribute(a) || '');
      if (!m || m[2] === '%') return null;
      const n = parseFloat(m[1]) * { px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, em: 16, ex: 8 }[(m[2] || 'px').toLowerCase()];
      return n > 0 ? n : null;
    };
    let w = L('width'), h = L('height');
    const vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number), hasVb = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0;
    if (hasVb) { if (w && !h) h = w * vb[3] / vb[2]; else if (h && !w) w = h * vb[2] / vb[3]; else if (!w && !h) { w = vb[2]; h = vb[3]; } }
    const guessed = !w || !h;
    return { w: w || 300, h: h || 150, vb: hasVb ? vb : null, guessed };
  }

  /* ---------- imágenes incrustadas: se limpian con los motores de la página ---------- */
  const b64ToBytes = s => { const bin = atob(s.replace(/\s+/g, '')), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  const bytesToB64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const RAST_EXT = { png: 'png', jpeg: 'jpg', jpg: 'jpg', webp: 'webp', gif: 'gif' };
  async function rasterModel(bytes, mime) {
    const ext = RAST_EXT[mime.split('/')[1].toLowerCase()]; if (!ext) return null;
    const { u8, handler, model } = await analyze(new File([bytes], 'i.' + ext, { type: mime }));
    const off = new Set(); for (const x of model.toggles) for (const id of x.disables || []) off.add(id);
    const changes = {}, toggles = {};
    for (const f of model.fields) if (!off.has(f.id) && f.value) changes[f.id] = '';
    for (const x of model.toggles) toggles[x.id] = true;
    return { u8, handler, model, changes, toggles, n: Object.keys(changes).length + Object.keys(toggles).length, gps: model.toggles.some(x => x.id === 'gps' || /GPS/.test(x.detail || '')) };
  }
  async function cleanRaster(bytes, mime) {
    const r = await rasterModel(bytes, mime); if (!r || !r.n) return null;
    const out = await r.handler.write(r.u8, r.model, r.changes, r.toggles, { enabled: false });
    return new Uint8Array(await new Blob([out.bytes]).arrayBuffer());
  }

  /* ---------- qué guarda el SVG ---------- */
  const RDF_LABEL = { title: 'Título', creator: 'Creador', date: 'Fecha', rights: 'Derechos', publisher: 'Editorial', description: 'Descripción', subject: 'Tema', source: 'Fuente', language: 'Idioma',
    format: 'Formato', type: 'Tipo', contributor: 'Colaborador', identifier: 'Identificador', license: 'Licencia', coverage: 'Cobertura', Agent: 'Agente', Work: 'Obra' };
  const rootKid = (root, name) => [...root.children].find(k => k.namespaceURI === NS.svg && k.localName === name);
  const linkAttr = a => a.localName === 'href' && (!a.namespaceURI || a.namespaceURI === NS.xlink);

  function scan(doc) {
    const root = doc.documentElement;
    const S = { title: '', desc: '', meta: [], rdf: [], comments: [], pis: [], foreign: new Map(), data: [], paths: [], scripts: 0, external: [], links: 0, embedded: [], gen: [], elements: 0 };
    const ti = rootKid(root, 'title'), de = rootKid(root, 'desc');
    S.title = ti ? ti.textContent.trim() : ''; S.desc = de ? de.textContent.trim() : '';
    const fo = uri => { let o = S.foreign.get(uri); if (!o) S.foreign.set(uri, o = { els: 0, attrs: 0, name: progOf(uri) }); return o; };
    (function walk(el, skip) {
      S.elements++;
      const isF = foreign(el.namespaceURI), isMeta = el.namespaceURI === NS.svg && el.localName === 'metadata';
      if (isF && !skip) fo(el.namespaceURI).els++;
      if (isMeta && !skip) S.meta.push(el);
      const inner = skip || isF || isMeta;
      for (const a of el.attributes) {
        if (a.namespaceURI === NS.xmlns) continue;
        if (a.namespaceURI && foreign(a.namespaceURI)) {
          if (!skip) fo(a.namespaceURI).attrs++;
          if (PATH_ATTRS.has(a.localName) && a.value) S.paths.push({ el, a, label: a.name, value: a.value });
          if (a.localName === 'version' && /inkscape/i.test(a.namespaceURI)) S.gen.push('Inkscape ' + a.value.split(' ')[0]);
          continue;
        }
        if (inner) continue;
        if (!a.namespaceURI && /^data-/i.test(a.name)) S.data.push(a);
        if (!a.namespaceURI && /^on[a-z]+$/i.test(a.name)) S.scripts++;
        else if (/^\s*javascript:/i.test(a.value)) S.scripts++;
        if (linkAttr(a)) {
          const v = a.value.trim();
          if (LOCAL_PATH.test(v)) S.paths.push({ el, a, label: el.localName + ' ' + a.name, value: v });
          else if (RASTER.test(v)) S.embedded.push({ el, a, mime: /^data:([^;]+)/i.exec(v)[1].toLowerCase(), size: Math.round((v.length - v.indexOf(',') - 1) * 3 / 4) });
          else if (EXTERNAL.test(v)) { if (el.localName === 'a') S.links++; else S.external.push(v); }
        }
        if (/url\(\s*['"]?(https?:)?\/\//i.test(a.value)) S.external.push(trunc(a.value, 80));
      }
      if (!inner) {
        if (el.namespaceURI === NS.svg && el.localName === 'script') S.scripts++;
        if (el.namespaceURI === NS.svg && el.localName === 'style' && /@import|url\(\s*['"]?(https?:)?\/\//i.test(el.textContent)) S.external.push('hoja de estilos con @import o url() externo');
      }
      for (const c of el.children) walk(c, inner);
    })(root, false);
    S.external = [...new Set(S.external)];
    const tw = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_PROCESSING_INSTRUCTION);
    for (let n; (n = tw.nextNode());) (n.nodeType === 8 ? S.comments : S.pis).push(n);
    for (const c of S.comments) { const m = /(?:Generator|Created (?:with|by)|Made with|Exported from|Generated (?:by|with))[:\s]+([^\n]{2,90})/i.exec(c.data); if (m) S.gen.push(m[1].split(/[,]|\s-\s|\.\s/)[0].replace(/[-\s]+$/, '').trim()); }
    for (const [uri, o] of S.foreign) if (!S.gen.some(g => g.toLowerCase().startsWith(o.name.toLowerCase())) && o.name !== 'otro programa') S.gen.push(o.name);
    if (/\b(clip\d+_\d+_\d+|paint\d+_(linear|radial)_\d+_\d+)\b/.test(root.innerHTML || new XMLSerializer().serializeToString(root).slice(0, 200000))) S.gen.push('Figma (indicio: así nombra sus identificadores)');
    S.gen = [...new Set(S.gen.filter(Boolean))];
    for (const m of S.meta) {
      (function f(e) {
        for (const a of e.attributes) if (a.namespaceURI === NS.rdf && a.localName === 'resource' && a.value) S.rdf.push([e.localName === 'license' ? 'Licencia' : RDF_LABEL[e.localName] || e.localName, a.value]);
        if (!e.children.length) { const v = e.textContent.trim(); if (v) S.rdf.push([RDF_LABEL[e.localName] || e.localName, v]); }
        for (const c of e.children) f(c);
      })(m);
    }
    return S;
  }
  const dedupe = rows => { const seen = new Set(); return rows.filter(([a, b]) => { const k = a + '\u0000' + b; return seen.has(k) ? false : seen.add(k); }); };

  /* ---------- limpieza ---------- */
  function rm(node) {
    const p = node.parentNode; if (!p) return;
    const prev = node.previousSibling;
    if (prev && prev.nodeType === 3 && !prev.data.trim()) p.removeChild(prev);
    p.removeChild(node);
  }
  function pruneNs(doc) {
    const used = new Set(), decls = [];
    for (const el of [doc.documentElement, ...doc.documentElement.querySelectorAll('*')]) {
      used.add(el.namespaceURI);
      for (const a of [...el.attributes]) { if (a.namespaceURI === NS.xmlns) decls.push([el, a]); else if (a.namespaceURI) used.add(a.namespaceURI); }
    }
    for (const [el, a] of decls) if (a.name !== 'xmlns' && !used.has(a.value) && !STD_NS.has(a.value)) el.removeAttributeNode(a);
  }
  async function applyClean(doc, o) {
    const root = doc.documentElement, S = scan(doc), done = [];
    const els = () => [root, ...root.querySelectorAll('*')];
    if (o.script) {
      let n = 0;
      for (const el of els()) {
        if (!root.contains(el)) continue;
        if (el.namespaceURI === NS.svg && el.localName === 'script') { rm(el); n++; continue; }
        for (const a of [...el.attributes]) if ((!a.namespaceURI && /^on[a-z]+$/i.test(a.name)) || (/^\s*javascript:/i.test(a.value))) { el.removeAttributeNode(a); n++; }
      }
      if (n) done.push(plural(n, 'script o evento', 'scripts y eventos'));
    }
    if (o.meta && S.meta.length) { S.meta.forEach(rm); done.push('bloque de metadatos'); }
    if (o.comments && S.comments.length) { S.comments.forEach(rm); done.push(plural(S.comments.length, 'comentario', 'comentarios')); }
    if (o.pis && S.pis.length) { S.pis.forEach(rm); done.push(plural(S.pis.length, 'instrucción de proceso', 'instrucciones de proceso')); }
    if (o.editor) {
      let n = 0;
      for (const el of els()) {
        if (!root.contains(el)) continue;
        if (foreign(el.namespaceURI)) { rm(el); n++; continue; }
        for (const a of [...el.attributes]) if (a.namespaceURI && a.namespaceURI !== NS.xmlns && foreign(a.namespaceURI)) { el.removeAttributeNode(a); n++; }
      }
      if (n) done.push('datos de programas de dibujo');
    }
    if (o.paths && S.paths.length) { for (const p of S.paths) if (p.a.ownerElement) p.a.ownerElement.removeAttributeNode(p.a); done.push(plural(S.paths.length, 'ruta del equipo', 'rutas del equipo')); }
    if (o.data && S.data.length) { for (const a of S.data) if (a.ownerElement) a.ownerElement.removeAttributeNode(a); done.push(plural(S.data.length, 'atributo data-*', 'atributos data-*')); }
    if (o.td) { let n = 0; for (const k of ['title', 'desc']) { const e = rootKid(root, k); if (e) { rm(e); n++; } } if (n) done.push('título y descripción'); }
    if (o.embedded && S.embedded.length) {
      let cleaned = 0, gps = 0;
      for (const e of S.embedded) {
        try {
          const v = e.a.value.trim(), i = v.indexOf(','), bytes = b64ToBytes(v.slice(i + 1));
          const out = await cleanRaster(bytes, e.mime);
          if (out) { e.a.value = v.slice(0, i + 1) + bytesToB64(out); cleaned++; }
        } catch (err) { console.error('[SVG] imagen incrustada', err); }
      }
      if (cleaned) done.push(plural(cleaned, 'imagen incrustada limpiada', 'imágenes incrustadas limpiadas'));
    }
    if (o.meta || o.editor) pruneNs(doc);
    return done;
  }

  /* ---------- embellecer y minificar (sin tocar texto significativo) ---------- */
  const TEXTY = new Set(['text', 'tspan', 'textPath', 'tref', 'title', 'desc', 'style', 'script', 'pre', 'foreignObject']);
  const escT = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const escA = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;').replace(/\t/g, '&#9;').replace(/\r/g, '&#13;');
  function reformat(doc, indent) {
    const xs = new XMLSerializer(), IND = indent == null ? '' : indent, nl = indent == null ? '' : '\n';
    const preserved = el => { for (let e = el; e && e.nodeType === 1; e = e.parentNode) { if (e.getAttribute('xml:space') === 'preserve') return true; if (TEXTY.has(e.localName) && e.namespaceURI === NS.svg) return true; } return false; };
    const open = (el, d) => {
      const attrs = [...el.attributes].map(a => a.name + '="' + escA(a.value) + '"');
      const head = '<' + el.tagName + (attrs.length ? ' ' + attrs.join(' ') : '');
      if (indent != null && (head.length + attrs.join(' ').length > 160) && attrs.length > 2) return '<' + el.tagName + '\n' + attrs.map(a => IND.repeat(d + 1) + a).join('\n');
      return head;
    };
    function node(n, d) {
      if (n.nodeType === 3) return escT(n.data);
      if (n.nodeType === 4) return '<![CDATA[' + n.data + ']]>';
      if (n.nodeType === 8) return '<!--' + n.data + '-->';
      if (n.nodeType === 7) return '<?' + n.target + (n.data ? ' ' + n.data : '') + '?>';
      if (n.nodeType !== 1) return '';
      const kids = [...n.childNodes], o = open(n, d), real = kids.filter(k => !(k.nodeType === 3 && !k.data.trim()));
      if (!kids.length) return o + '/>';
      if (preserved(n)) return o + '>' + kids.map(k => node(k, d + 1)).join('') + '</' + n.tagName + '>';
      if (!real.length) return o + '/>';
      if (real.some(k => k.nodeType === 3 || k.nodeType === 4)) return o + '>' + kids.map(k => node(k, d + 1)).join('') + '</' + n.tagName + '>';   // texto mezclado: tal cual
      return o + '>' + nl + real.map(k => IND.repeat(d + 1) + node(k, d + 1)).join(nl) + nl + IND.repeat(d) + '</' + n.tagName + '>';
    }
    return [...doc.childNodes].map(n => n.nodeType === 10 ? xs.serializeToString(n) : node(n, 0)).join(nl || '');
  }

  /* ---------- copia saneada para el editor de elementos ---------- */
  function inlineClone(doc) {
    const map = new Map(), rev = new WeakMap();
    const BAD = new Set(['script', 'foreignObject', 'iframe', 'object', 'embed']);
    const css = s => s.replace(/@import[^;]*;?/gi, '').replace(/url\(\s*(['"]?)(?!#|data:image\/)[^)]*?\1\s*\)/gi, 'url()');
    function cl(n) {
      if (n.nodeType === 3 || n.nodeType === 4) return document.createTextNode(n.data);
      if (n.nodeType !== 1 || n.namespaceURI !== NS.svg || BAD.has(n.localName)) return null;
      if ((n.localName === 'set' || n.localName === 'animate') && /href/i.test(n.getAttribute('attributeName') || '')) return null;
      const e = document.createElementNS(NS.svg, n.localName);
      for (const a of n.attributes) {
        if (a.namespaceURI === NS.xmlns || (a.namespaceURI && a.namespaceURI !== NS.xlink && a.namespaceURI !== NS.xml)) continue;
        const v = a.value;
        if (!a.namespaceURI && /^on/i.test(a.name)) continue;
        if (/^\s*javascript:/i.test(v)) continue;
        if (linkAttr(a) && !/^\s*(#|data:image\/)/i.test(v)) continue;
        try { e.setAttributeNS(a.namespaceURI, a.name, a.localName === 'style' || /url\(/i.test(v) ? css(v) : v); } catch (_) { /* nombre raro: se omite en la vista */ }
      }
      map.set(n, e); rev.set(e, n);
      for (const c of n.childNodes) { const x = cl(c); if (x) e.append(x); }
      if (n.localName === 'style') e.textContent = css(e.textContent);
      return e;
    }
    const svg = cl(doc.documentElement), it = intrinsic(doc.documentElement);
    if (!svg.hasAttribute('viewBox')) svg.setAttribute('viewBox', '0 0 ' + it.w + ' ' + it.h);
    for (const [k, v] of [['display', 'block'], ['width', '100%'], ['height', '100%']]) svg.style.setProperty(k, v);
    const host = t('div', { class: 'svg-host' }), sh = host.attachShadow({ mode: 'open' });
    sh.append(t('style', { text: ':host{display:block}' }), svg);
    return { host, map, rev, svg };
  }

  /* ---------- acción ---------- */
  let live = null;                                                       // el editor abierto ahora
  Visor.on('rename', () => { if (live && live.refresh) live.refresh(); });
  Visor.actions.register({
    id: 'svg', order: 16,
    label: 'Ver y editar SVG', desc: 'Míralo, edita su código, sus elementos y sus metadatos.',
    title: 'SVG',
    lede: 'Abre tus gráficos SVG: míralos, edita el código o cada elemento, y quita los datos escondidos (programa, rutas, comentarios, ubicación de imágenes incrustadas).',
    accepts: es => Visor.all(es, 'svg'),
    confirmLeave: files => !live || !live.dirty(files) || Visor.ui.confirm(files ? 'Ese SVG tiene cambios sin guardar. ¿Quitarlo y descartarlos?' : 'Tienes cambios sin guardar en el SVG. ¿Descartarlos?', { ok: 'Descartar', danger: true }),
    update: files => live && live.update(files),
    async render(host, files) {
      let docs = files.map(f => ({ f, text: null, orig: null, enc: '', gz: false, handle: null, hist: [], doc: null, err: null, pt: null, sel: [], collapsed: null, url: null, urlText: null, blobs: [] }));
      let tab = 'view', cur = null, note = '';
      if (window.__svg && window.__svg.next) {
        const nx = window.__svg.next; if (nx.tab) tab = nx.tab;
        for (const r of nx.refs || []) { const d = docs.find(x => x.f.name === r.name); if (d && r.blob) { d.ref = { ...r.meta, url: URL.createObjectURL(r.blob), file: r.blob, name: r.refName || 'referencia' }; d.refPrefs = { opacity: d.ref.opacity, over: d.ref.over, on: d.ref.on, snap: d.ref.snap }; } }      // la referencia vuelve exactamente donde la dejaste
        window.__svg.next = null;
      }       // al reabrir un proyecto vuelve a la pestaña donde estabas
      const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } }, lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* sin almacenamiento */ } };
      const view = { zoom: 'fit', bg: 'checker', x: 0, y: 0, grid: lsGet('sr-svg-grid', 0), key: '' };      // bg y grid son preferencias; zoom/x/y/key se guardan por archivo
      const dirty = files => document.body.contains(bar) && docs.some(d => d.text != null && d.text !== d.orig && (!files || files.includes(d.f)));
      if (!window.__svgUnload) { window.__svgUnload = true; addEventListener('beforeunload', e => { if (window.__svgDirty && window.__svgDirty()) { e.preventDefault(); e.returnValue = ''; } }); }
      window.__svgDirty = dirty;

      /* ----- barra superior ----- */
      const bar = t('div', { class: 'md-bar svg-bar' });
      const pick = files.length > 1 ? t('select', { 'aria-label': 'Archivo' }) : null;
      if (pick) { files.forEach((f, i) => pick.append(new Option(f.name, i))); pick.onchange = () => show(docs[+pick.value]); bar.append(pick); }
      const TABS = [['view', 'Vista'], ['code', 'Código'], ['tree', 'Elementos'], ['canvas', 'Lienzo'], ['nodes', 'Nodos'], ['opt', 'Optimizar'], ['var', 'Variantes'], ['meta', 'Metadatos']];
      const tog = t('div', { class: 'btns md-tog' }, TABS.map(([id, txt]) => t('button', { type: 'button', class: 'btn', 'data-m': id, text: txt, onclick: () => setTab(id) })));
      const bSave = t('button', { type: 'button', class: 'btn primary', text: 'Descargar SVG', onclick: () => save() });
      const bPng = t('button', { type: 'button', class: 'btn', text: 'Descargar PNG', onclick: () => pngDialog() });
      const bCopy = t('button', { type: 'button', class: 'btn', text: 'Copiar código', onclick: () => copy() });
      const bUndo = t('button', { type: 'button', class: 'btn', text: 'Deshacer', onclick: () => undo() });
      const bRedo = t('button', { type: 'button', class: 'btn', text: 'Rehacer', title: 'Rehacer (Ctrl+Y)', onclick: () => redo() });
      const bReset = t('button', { type: 'button', class: 'btn', text: 'Restaurar original', onclick: () => restore() });
      bar.append(tog, t('div', { class: 'btns md-acts' }, bSave, bPng, bCopy, bUndo, bRedo, bReset));
      const info = t('p', { class: 'md-info' }), msg = t('div', { 'aria-live': 'polite' }), body = t('div', { class: 'svg-body' });
      host.append(bar, info, msg, body);


      /* ----- lo que las pestañas Nodos / Optimizar / Variantes necesitan del editor ----- */
      const ctx = {
        t, kb, NS, parse, ser, intrinsic, inlineClone, readSvg,
        get cur() { return cur; }, get docs() { return docs; }, get body() { return body; },
        parsed: () => parsed(), setText: (x, o) => setText(x, o), status: m => status(m), undo: () => undo(), redo: () => redo(), flash: (k, x) => flash(k, x), redraw: () => redraw(),
        viewer: o => viewer(o), errorBox: pp => errorBox(pp), contentBox: () => contentBox(),
        format(doc, pretty, orig) {                                         // pretty: true = con sangrías · false = minificado · null = tal cual lo serializa el navegador
          if (pretty === null) return ser(doc, orig);
          const m = /^\uFEFF?\s*(<\?xml\b[^>]*\?>)/.exec(orig || ''), head = m ? fixDecl(m[1]) + '\n' : '';
          return head + reformat(doc, pretty ? '  ' : null) + '\n';
        },
        applyTo(d, txt) { const keep = cur; cur = d; setText(txt); cur = keep; status(); },
      };

      /* ----- estado del archivo abierto ----- */
      function parsed() {
        if (cur.pt !== cur.text) { const r = parse(cur.text); cur.doc = r.doc; cur.err = r.err; cur.pt = cur.text; }
        return cur;
      }
      function imgUrl() {
        if (cur.urlText !== cur.text) { if (cur.url) URL.revokeObjectURL(cur.url); cur.url = URL.createObjectURL(new Blob([cur.text], { type: 'image/svg+xml' })); cur.urlText = cur.text; }
        return cur.url;
      }
      function setText(txt, opts = {}) {                                  // único punto por donde cambia el SVG
        if (txt === cur.text) return;
        if (!opts.noHist) { cur.hist.push(cur.text); if (cur.hist.length > 60) cur.hist.shift(); if (!opts.redoing) cur.fut = []; }
        cur.text = txt;
        if (opts.doc) { cur.doc = opts.doc; cur.err = null; cur.pt = txt; }
        status();
      }
      function status(m) {
        if (!cur) return;
        const ch = cur.text !== cur.orig, p = parsed(), it = p.doc ? intrinsic(p.doc.documentElement) : null;
        bUndo.disabled = !cur.hist.length; bRedo.disabled = !(cur.fut && cur.fut.length); bReset.disabled = !ch;
        info.textContent = m || (cur.f.name + ' · ' + kb(new Blob([cur.text]).size) + (it ? ' · ' + Math.round(it.w * 100) / 100 + ' × ' + Math.round(it.h * 100) / 100 + ' px' + (it.guessed ? ' (tamaño supuesto: el SVG no lo declara)' : '') : '') +
          ' · ' + (cur.err ? 'tiene un error de sintaxis' : ch ? 'cambios sin guardar' : 'codificación ' + cur.enc + (cur.enc !== 'UTF-8' ? ' (se guardará en UTF-8)' : '') + (cur.gz ? ' · comprimido (.svgz)' : '')));
        info.classList.toggle('md-dirty', ch && !m);
      }
      function flash(kind, text) { msg.replaceChildren(text ? t('p', { class: 'alert ' + kind, text }) : ''); }
      function redo() { if (!cur.fut || !cur.fut.length) return; const nx = cur.fut.pop(); cur.hist.push(cur.text); setText(nx, { noHist: true }); flash('ok', 'Cambio rehecho.'); redraw(); }
      function undo() { if (!cur.hist.length) return; const prev = cur.hist.pop(); (cur.fut = cur.fut || []).push(cur.text); setText(prev, { noHist: true }); flash('ok', 'Cambio deshecho.'); redraw(); }
      async function restore() { if (cur.text === cur.orig || !(await Visor.ui.confirm('¿Volver al SVG como estaba al abrirlo o guardarlo por última vez? (Después puedes usar «Deshacer».)', { ok: 'Restaurar' }))) return; cur.hist.push(cur.text); cur.text = cur.orig; flash('ok', 'SVG restaurado.'); status(); redraw(); }

      /* ----- guardar, copiar, PNG ----- */
      /* al descargar o copiar: asegura el xmlns y quita clases autogeneradas (sc-…) que no usa ningún <style> */
      function sanitize() {
        if (!cur) return; const G = window.__svgGeo; let out = cur.text, notes = [], r = parse(out);
        if (r.err && /Falta xmlns/.test(r.err.msg) && G) { out = G.fixXmlns(out); notes.push('agregué el xmlns que faltaba'); r = parse(out); }
        if (!r.err) {
          const root = r.doc.documentElement, css = [...root.getElementsByTagNameNS(NS.svg, 'style')].map(e => e.textContent).join(' '); let n = 0;
          for (const e of [root, ...root.querySelectorAll('*')]) {
            const c = e.getAttribute('class'); if (c == null) continue;
            const keep = c.split(/\s+/).filter(x => x && !(/^(sc-|css-|svelte-|jsx-|emotion-)/.test(x) && !css.includes('.' + x)));
            if (keep.join(' ') !== c.trim()) { n++; if (keep.length) e.setAttribute('class', keep.join(' ')); else e.removeAttribute('class'); }
          }
          if (n) { out = ser(r.doc, out); notes.push('quité clases autogeneradas'); }
        }
        if (out !== cur.text) { setText(out); if (notes.length) flash('ok', 'Antes de salir: ' + notes.join(' y ') + '.'); }
      }
      async function save() {
        if (!cur) return; sanitize();
        let data = new Blob([fixDecl(cur.text)], { type: 'image/svg+xml;charset=utf-8' }), name = cur.f.name;
        if (cur.gz) {
          if (typeof CompressionStream !== 'function') { flash('err', 'Este navegador no puede comprimir .svgz.'); return; }
          data = new Blob([await new Response(data.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()], { type: 'image/svg+xml' });
        }
        if (window.showSaveFilePicker && !(Visor.prefs && Visor.prefs.get('zipDate'))) {
          try {
            cur.handle = cur.handle || await showSaveFilePicker({ suggestedName: name, types: [{ description: 'SVG', accept: { 'image/svg+xml': ['.svg', '.svgz'] } }] });
            const w = await cur.handle.createWritable(); await w.write(data); await w.close();
            cur.orig = cur.text; status('Guardado en «' + cur.handle.name + '».'); return;
          } catch (e) { if (e && e.name === 'AbortError') return; cur.handle = null; }
        }
        const how = await Visor.save(data, name, { src: cur.f });
        name = how === 'zip' ? name + ' (en .zip con su fecha original)' : name;
        cur.orig = cur.text; status('Descargado como «' + name + '» (UTF-8).');
      }
      async function copy() {
        sanitize();
        try { await navigator.clipboard.writeText(cur.text); }
        catch (e) { const ta = t('textarea', { value: cur.text, style: 'position:fixed;opacity:0' }); document.body.append(ta); ta.select(); const ok = document.execCommand && document.execCommand('copy'); ta.remove(); if (!ok) { flash('err', 'No pude copiar. Selecciona el código en «Código» y cópialo a mano.'); return; } }
        flash('ok', 'Código copiado.');
      }
      function pngDialog() {
        if (parsed().err) { flash('err', 'Corrige primero el error de sintaxis para poder exportar.'); return; }
        const it = intrinsic(cur.doc.documentElement);
        const dlg = t('dialog', { class: 'pwdlg', 'aria-label': 'Descargar como PNG' }); dlg.style.maxWidth = '420px';
        const sc = t('select', { id: 'svg-png-scale' }, [1, 2, 3, 4, 8].map(n => new Option(n + '× · ' + Math.round(it.w * n) + ' × ' + Math.round(it.h * n) + ' px', n)));
        sc.value = '2';
        const wb = t('input', { type: 'checkbox', id: 'svg-png-bg' });
        const out = t('p', { class: 'md-info', style: 'margin:10px 0 0' });
        const ok = t('button', { type: 'button', class: 'btn primary', text: 'Descargar PNG' }), no = t('button', { type: 'button', class: 'btn', text: 'Cancelar', onclick: () => dlg.close() });
        ok.onclick = async () => {
          ok.disabled = true; out.textContent = 'Preparando…';
          try { await exportPng(+sc.value, wb.checked); dlg.close(); flash('ok', 'PNG descargado.'); } catch (e) { out.textContent = 'No pude exportarlo: ' + (e.message || e); ok.disabled = false; }
        };
        dlg.append(t('p', { style: 'margin-top:0', text: 'Convierte el SVG en una imagen PNG. Elige el tamaño:' }),
          t('div', { class: 'pickrow' }, t('label', { htmlFor: 'svg-png-scale', text: 'Tamaño' }), sc),
          t('label', { class: 'svg-check', htmlFor: 'svg-png-bg' }, wb, ' Fondo blanco (si no, queda transparente)'), out, t('div', { class: 'btns', style: 'margin-top:14px' }, ok, no));
        dlg.addEventListener('close', () => dlg.remove()); document.body.append(dlg); dlg.showModal();
      }
      async function exportPng(scale, white) {
        const d = parse(cur.text).doc, r = d.documentElement, it = intrinsic(r);
        r.setAttribute('width', String(it.w)); r.setAttribute('height', String(it.h));
        if (!r.hasAttribute('viewBox')) r.setAttribute('viewBox', '0 0 ' + it.w + ' ' + it.h);
        const W = Math.round(it.w * scale), H = Math.round(it.h * scale);
        if (W > 16384 || H > 16384 || W * H > 1.2e8) throw new Error('queda demasiado grande (' + W + ' × ' + H + '). Elige un tamaño menor.');
        const url = URL.createObjectURL(new Blob([ser(d, null)], { type: 'image/svg+xml' }));
        try {
          const img = new Image(); img.src = url; await img.decode();
          const c = t('canvas', { width: W, height: H }), x = c.getContext('2d');
          if (white) { x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); }
          x.drawImage(img, 0, 0, W, H);
          const blob = await new Promise(res => c.toBlob(res, 'image/png'));
          if (!blob) throw new Error('el navegador no pudo crear la imagen.');
          const u2 = URL.createObjectURL(blob), a = t('a', { href: u2, download: cur.f.name.replace(/\.svgz?$/i, '') + '.png' });
          document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u2), 4000);
        } finally { URL.revokeObjectURL(url); }
      }

      /* ----- visor con zoom y fondo (lo usan Vista, Código, Elementos y Nodos) ----- */
      /* Imagen de referencia: vive en UNIDADES DEL DIBUJO (x, y, w, h), no en porcentajes del lienzo. Así sigue pegada a la figura aunque el lienzo
         sea enorme, aunque cambies el zoom o recortes el lienzo después. Mientras está desbloqueada se mueve y escala arrastrándola; bloqueada, no estorba. */
      const REF_DEF = { opacity: .45, over: true, on: true, snap: true };
      const refSave = R => { if (R) cur.refPrefs = { opacity: R.opacity, over: R.over, on: R.on, snap: R.snap }; };
      /* caja del contenido real (sin el espacio vacío ni el fondo) en unidades del dibujo; null si no se puede medir */
      function contentBox() {
        if (cur._cb && cur._cb.text === cur.text) return cur._cb.v;
        let v = null; try { if (window.__svgTabs && window.__svgTabs.contentBox) v = window.__svgTabs.contentBox(ctx); } catch (_) { v = null; }
        cur._cb = { text: cur.text, v }; return v;
      }
      function canvasBox() { const it = intrinsic(parsed().doc.documentElement), vb = it.vb || [0, 0, it.w, it.h]; return { x: vb[0], y: vb[1], x2: vb[0] + vb[2], y2: vb[1] + vb[3] }; }
      /* coloca la referencia respecto al 'content' (dibujo) o al 'canvas' (lienzo): how = 'contain' (entera, centrada) | 'center' (solo centrar) */
      function refPlace(R, kind, how) {
        const T = (kind === 'canvas' ? null : (contentBox() || {}).b) || canvasBox(), tw = T.x2 - T.x, th = T.y2 - T.y, ar = R.ar || 1;
        if (how !== 'center') { let w = tw, h = w / ar; if (h > th) { h = th; w = h * ar; } R.w = w; R.h = h; }
        R.x = T.x + (tw - R.w) / 2; R.y = T.y + (th - R.h) / 2;
      }
      function refControls(layout0, onLock) {
        const bar = t('div', { class: 'svg-refbar' }), num = {}, file = t('input', { type: 'file', accept: 'image/*,.svg', hidden: true, 'aria-label': 'Imagen de referencia' });
        const again = () => { refSave(cur.ref); layout0(); };
        const load = async f => {
          if (!f) return;
          const url = URL.createObjectURL(f), im = new Image();
          try { await new Promise((ok, no) => { im.onload = ok; im.onerror = () => no(new Error('no pude abrir esa imagen')); im.src = url; }); }
          catch (e) { URL.revokeObjectURL(url); flash('err', e.message); return; }
          let ar = (im.naturalWidth && im.naturalHeight) ? im.naturalWidth / im.naturalHeight : 0;
          if (/svg/i.test(f.type) || /\.svg$/i.test(f.name)) { try { const r = parse(await f.text()); if (r.doc) { const q = intrinsic(r.doc.documentElement); if (q.w && q.h) ar = q.w / q.h; } } catch (_) { /* queda la proporción del navegador */ } }
          if (cur.ref) URL.revokeObjectURL(cur.ref.url);
          const R = cur.ref = { url, name: f.name, file: f, ar: ar || 1, ...REF_DEF, ...(cur.refPrefs || {}), on: true, locked: false, keep: true, x: 0, y: 0, w: 1, h: 1 };
          refPlace(R, 'content', 'contain');                                     // arranca ajustada al dibujo, no al lienzo
          redraw();
        };
        file.addEventListener('change', () => { load(file.files[0]); file.value = ''; });
        const btn = (txt, ti, fn, cls) => t('button', { type: 'button', class: 'btn' + (cls ? ' ' + cls : ''), text: txt, title: ti || null, onclick: fn });
        const check = (lbl, get, set, id) => { const i = t('input', { type: 'checkbox', id, checked: get(), onchange: () => { set(i.checked); } }); return t('label', { class: 'svg-check', htmlFor: id }, i, ' ' + lbl); };
        const numIn = (lbl, key, step) => { const i = t('input', { type: 'number', step, 'aria-label': lbl }); num[key] = i; i.addEventListener('change', () => { const R = cur.ref, v = parseFloat(i.value); if (!isFinite(v)) { bar.sync(); return; } if ((key === 'w' || key === 'h') && v <= 0) { bar.sync(); return; } const ratio = R.w / R.h; R[key] = v; if (R.keep && key === 'w') R.h = v / ratio; if (R.keep && key === 'h') R.w = v * ratio; again(); bar.sync(); }); return t('label', { class: 'svg-nxy' }, lbl + ' ', i); };
        bar.sync = () => { const R = cur.ref; if (!R) return; for (const k of ['x', 'y', 'w', 'h']) if (num[k]) num[k].value = String(+R[k].toFixed(2)); };
        bar.fill = () => {
          const R = cur.ref; for (const k in num) delete num[k];
          if (!R) { bar.replaceChildren(t('div', { class: 'svg-refrow' }, btn('＋ Imagen de referencia', 'Sube una foto, un boceto u otro SVG para calcar o comparar; no se guarda en el archivo', () => file.click()), btn('Elegir de Mis archivos', 'Usa una imagen que ya cargaste, sin subirla otra vez', async () => { const f = await Visor.pickFile({ title: 'Imagen de referencia', match: f => /^image\//.test(f.type) || /\.(svg|png|jpe?g|webp|gif|avif|bmp)$/i.test(f.name) }); if (f) load(f); }), t('span', { class: 'svg-refhelp', text: 'Para calcar: se coloca sobre el dibujo y se ajusta a él.' }), file)); return; }
          const op = t('output', { text: Math.round(R.opacity * 100) + ' %' }), opr = t('input', { type: 'range', min: 0, max: 1, step: .01, value: R.opacity, 'aria-label': 'Opacidad de la referencia' });
          opr.addEventListener('input', () => { R.opacity = +opr.value; op.textContent = Math.round(R.opacity * 100) + ' %'; again(); });
          const lock = btn(R.locked ? '🔒 Bloqueada' : '🔓 Bloquear', R.locked ? 'Desbloquear para moverla o cambiarle el tamaño' : 'Bloquearla en su lugar para no moverla sin querer', () => { R.locked = !R.locked; again(); bar.fill(); }, R.locked ? '' : 'primary'); lock.setAttribute('aria-pressed', String(!!R.locked));
          const adv = t('details', { class: 'svg-refadv', open: !!cur.refOpen }, t('summary', { text: 'Posición, tamaño y más' }),
            t('div', { class: 'svg-nxy-row' }, numIn('X', 'x', '0.1'), numIn('Y', 'y', '0.1'), numIn('Ancho', 'w', '0.1'), numIn('Alto', 'h', '0.1')),
            check('Mantener la proporción', () => R.keep, v => { R.keep = v; }, 'rf-keep'),
            t('div', { class: 'btns' }, btn('Ajustar al dibujo', 'Entera, centrada y escalada al contenido real del SVG', () => { refPlace(R, 'content', 'contain'); again(); bar.sync(); }), btn('Ajustar al lienzo', 'Entera, centrada y escalada al área de trabajo del SVG', () => { refPlace(R, 'canvas', 'contain'); again(); bar.sync(); }),
              btn('Centrar en el dibujo', 'Conserva el tamaño y la centra sobre el contenido', () => { refPlace(R, 'content', 'center'); again(); bar.sync(); }), btn('Cambiar imagen', '', () => file.click()),
              btn('Quitar', 'Quita la referencia (no toca el SVG)', () => { URL.revokeObjectURL(R.url); cur.ref = null; redraw(); })),
            (() => { const cb = contentBox(), cv = canvasBox(); if (!cb || !cb.b) return null; const share = (cb.b.x2 - cb.b.x) * (cb.b.y2 - cb.b.y) / ((cv.x2 - cv.x) * (cv.y2 - cv.y)); if (share > .55) return null;
              return t('div', { class: 'svg-refwarn' }, t('p', { class: 'md-info', text: 'El dibujo ocupa solo el ' + Math.max(1, Math.round(share * 100)) + ' % del lienzo: el resto está vacío. La referencia ya se ajusta al dibujo, no al lienzo. Si quieres, puedes recortar el lienzo al dibujo (modifica el SVG; se puede deshacer).' }),
                btn('Ajustar el lienzo al dibujo', 'Recorta el viewBox al contenido con un margen del 5 %', () => { try { const r = window.__svgTabs.trimCanvas(ctx, 5); flash('ok', r.note + 'Lienzo ajustado al dibujo. La referencia sigue en su sitio.'); } catch (e) { flash('err', e.message || String(e)); } })); })());
          adv.addEventListener('toggle', () => { cur.refOpen = adv.open; });
          bar.replaceChildren(t('div', { class: 'svg-refrow' }, t('strong', { text: 'Referencia' }), t('span', { class: 'svg-refname', text: trunc(R.name, 28), title: R.name }),
            check('Mostrar', () => R.on, v => { R.on = v; again(); }, 'rf-on'), t('label', { class: 'ie-row svg-refop' }, t('span', { class: 'ie-l', text: 'Opacidad' }), t('span', { class: 'ie-inl' }, opr, op)),
            check('Encima del dibujo', () => R.over, v => { R.over = v; again(); }, 'rf-over'), check('Imán', () => R.snap !== false, v => { R.snap = v; again(); }, 'rf-snap'), lock, file), adv); bar.sync();
        };
        bar.fill(); return bar;
      }
      function viewer(opts = {}) {
        const holder = t('div', { class: 'svg-holder' }), inner = t('div', { class: 'svg-inner' }, holder);
        const stage = t('div', { class: 'svg-stage bg-' + view.bg, tabindex: 0, 'aria-label': 'Área de dibujo: rueda o teclas + y − para acercar, arrastra para mover, 0 para ver todo, F para ver el dibujo' }, inner);
        const label = t('span', { class: 'svg-zl', 'aria-live': 'polite' });
        let node = null, intr = null;
        const refEl = t('img', { class: 'svg-ref', hidden: true, alt: '', draggable: false }); inner.append(refEl);
        const refGuides = t('div', { class: 'svg-refguides', 'aria-hidden': 'true' }); const refBox = t('div', { class: 'svg-refbox', hidden: true }, ['nw', 'ne', 'sw', 'se'].map(c => t('span', { class: 'svg-refh', 'data-c': c }))); inner.append(refBox, refGuides);
        const gridEl = t('div', { class: 'svg-grid', hidden: true, 'aria-hidden': 'true' }); inner.append(gridEl);
        let refBar = null;
        const refHint = t('div', { class: 'svg-refhint', hidden: true }, t('span', { text: 'Mueve la referencia arrastrándola; cambia su tamaño con las esquinas (Mayús = sin proporción). Se pega sola al dibujo; Alt = sin imán.' }),
          t('button', { type: 'button', class: 'btn primary', text: '🔒 Bloquear', onclick: () => { if (cur.ref) { cur.ref.locked = true; refSave(cur.ref); layout(); if (refBar) refBar.fill(); } } }));
        refHint.addEventListener('pointerdown', e => e.stopPropagation()); stage.append(refHint);
        /* equivalencia dibujo ↔ píxeles: el viewBox se ajusta al tamaño del SVG sin deformarse (xMidYMid meet) */
        const um = () => { const vb = intr.vb || [0, 0, intr.w, intr.h], u = Math.min(intr.w / vb[2], intr.h / vb[3]); return { vb, u, ox: (intr.w - vb[2] * u) / 2, oy: (intr.h - vb[3] * u) / 2 }; };
        const sz = () => ({ w: stage.clientWidth || 560, h: stage.clientHeight || 480 });
        /* imagen de referencia: se coloca sobre (o bajo) el dibujo, con opacidad, para ajustar nodos mirándola */
        const refUpdate = () => {
          const R = opts.ref && cur && cur.ref; refBox.hidden = true; refHint.hidden = true;
          if (!R || !node) { refEl.hidden = true; return; }
          if (refEl.getAttribute('src') !== R.url) refEl.src = R.url;
          const s = scale(), m = um(), css = 'left:' + ((R.x - m.vb[0]) * m.u + m.ox) * s + 'px;top:' + ((R.y - m.vb[1]) * m.u + m.oy) * s + 'px;width:' + R.w * m.u * s + 'px;height:' + R.h * m.u * s + 'px';
          refEl.style.cssText = css + ';opacity:' + R.opacity + ';z-index:' + (R.over ? 2 : 0); holder.style.zIndex = R.over ? '' : '1'; refEl.hidden = !R.on;
          if (R.on && !R.locked) { refBox.style.cssText = css; refBox.hidden = false; refHint.hidden = false; }
        };
        refBox.addEventListener('pointerdown', e => {                       // mover / escalar la referencia (solo si está desbloqueada)
          if (e.button) return; const R = cur && cur.ref; if (!R) return; e.stopPropagation(); e.preventDefault();
          const c = (e.target.dataset && e.target.dataset.c) || 'move', k = um().u * scale(), st = { x: R.x, y: R.y, w: R.w, h: R.h }, px = e.clientX, py = e.clientY;
          try { refBox.setPointerCapture(e.pointerId); } catch (_) { /* sin captura */ }
          /* imán: bordes y centro de la referencia se pegan a los bordes y al centro del dibujo y del lienzo (Alt = sin imán) */
          const cb = (contentBox() || {}).b, cv = canvasBox(), Xt = [], Yt = [];
          for (const b of [cb, cv]) if (b) { Xt.push(b.x, (b.x + b.x2) / 2, b.x2); Yt.push(b.y, (b.y + b.y2) / 2, b.y2); }
          const thr = 8 / k, near = (list, v) => { let best = null, bd = thr; for (const q of list) { const d = Math.abs(q - v); if (d <= bd) { bd = d; best = q; } } return best; };
          const drawGuides = (gx, gy) => {
            const m = um(), s = scale(), ps = [];
            if (gx != null) ps.push('left:' + ((gx - m.vb[0]) * m.u + m.ox) * s + 'px;top:-5000px;width:0;height:10000px;border-left:1px dashed #e0309a');
            if (gy != null) ps.push('top:' + ((gy - m.vb[1]) * m.u + m.oy) * s + 'px;left:-5000px;height:0;width:10000px;border-top:1px dashed #e0309a');
            refGuides.replaceChildren(...ps.map(css => t('div', { style: 'position:absolute;' + css })));
          };
          const mv = ev => {
            const dx = (ev.clientX - px) / k, dy = (ev.clientY - py) / k, snap = R.snap !== false && !ev.altKey; let gx = null, gy = null;
            if (c === 'move') {
              R.x = st.x + dx; R.y = st.y + dy;
              if (snap) {
                let bx = null, bd = thr; for (const o of [0, R.w / 2, R.w]) { const q = near(Xt, R.x + o); if (q != null && Math.abs(q - (R.x + o)) <= bd) { bd = Math.abs(q - (R.x + o)); bx = q - o; gx = q; } } if (bx != null) R.x = bx;
                let by = null; bd = thr; for (const o of [0, R.h / 2, R.h]) { const q = near(Yt, R.y + o); if (q != null && Math.abs(q - (R.y + o)) <= bd) { bd = Math.abs(q - (R.y + o)); by = q - o; gy = q; } } if (by != null) R.y = by;
              }
            }
            else {
              const west = c.includes('w'), north = c.includes('n'), ax = west ? st.x + st.w : st.x, ay = north ? st.y + st.h : st.y, ratio = st.w / st.h;
              let mx = (west ? st.x : st.x + st.w) + dx, my = (north ? st.y : st.y + st.h) + dy;
              const sx = snap ? near(Xt, mx) : null, sy = snap ? near(Yt, my) : null; if (sx != null) { mx = sx; gx = sx; } if (sy != null) { my = sy; gy = sy; }
              let w = Math.abs(mx - ax), h = Math.abs(my - ay);
              if (R.keep && !ev.shiftKey) { if (sx != null) { h = w / ratio; gy = null; } else if (sy != null) { w = h * ratio; gx = null; } else if (w / ratio > h) h = w / ratio; else w = h * ratio; }
              w = Math.max(w, st.w * .02, 1e-3); h = Math.max(h, st.h * .02, 1e-3); R.w = w; R.h = h; R.x = west ? ax - w : ax; R.y = north ? ay - h : ay;
            }
            drawGuides(gx, gy); refUpdate(); if (refBar) refBar.sync();
          };
          const up = () => { refGuides.replaceChildren(); refBox.removeEventListener('pointermove', mv); refBox.removeEventListener('pointerup', up); refBox.removeEventListener('pointercancel', up); };
          refBox.addEventListener('pointermove', mv); refBox.addEventListener('pointerup', up); refBox.addEventListener('pointercancel', up);
        });
        /* cuadrícula de 1×1 unidades del dibujo: aparece sola cuando el zoom pasa de 400 % */
        const gridUpdate = () => {
          gridEl.hidden = true; if (!node || !view.grid || !cur) return;
          const m = um(), ppu = scale() * m.u * view.grid; if (!(ppu >= 6)) return;               // si las líneas quedarían a menos de 6 px una de otra, no se dibujan
          gridEl.style.cssText = 'left:' + m.ox * scale() + 'px;top:' + m.oy * scale() + 'px;width:' + m.vb[2] * ppu + 'px;height:' + m.vb[3] * ppu + 'px;background-size:' + ppu + 'px ' + ppu + 'px;background-position:' + (-m.vb[0] * ppu) + 'px ' + (-m.vb[1] * ppu) + 'px';
          gridEl.hidden = false;
        };
        /* tope de zoom: iconos pequeños necesitan mucho más que 3200 %; se limita por el tamaño final en pantalla (≈12 000 px) para no ahogar al navegador */
        const maxZoom = () => intr ? Math.max(32, Math.min(1024, 12000 / Math.max(intr.w, intr.h, 1))) : 32;
        const fitScale = () => { const { w, h } = sz(); return Math.max(0.01, Math.min(Math.max(80, w - 32) / intr.w, Math.max(120, h - 32) / intr.h, Math.min(64, maxZoom()))); };
        const scale = () => view.zoom === 'fit' ? fitScale() : view.zoom;
        const minZoom = () => Math.min(.1, fitScale() / 2);
        /* posición: el dibujo va centrado en el recuadro + el desplazamiento del usuario; no se deja perder de vista del todo */
        const pos = () => {
          const s = scale(), W = intr.w * s, H = intr.h * s, { w, h } = sz(), mx = W / 2 + w / 2 - 48, my = H / 2 + h / 2 - 48;
          view.x = Math.max(-mx, Math.min(mx, view.x)); view.y = Math.max(-my, Math.min(my, view.y));
          inner.style.width = W + 'px'; inner.style.height = H + 'px'; inner.style.transform = 'translate(' + ((w - W) / 2 + view.x) + 'px,' + ((h - H) / 2 + view.y) + 'px)';
          return s;
        };
        const layout = () => {
          if (!node) return;
          const s = pos(); node.style.width = intr.w * s + 'px'; node.style.height = intr.h * s + 'px';
          label.textContent = Math.round(s * 100) + ' %'; refUpdate(); gridUpdate(); if (opts.onLayout) opts.onLayout();
        };
        const zb = (txt, ti, fn) => t('button', { type: 'button', class: 'btn', text: txt, title: ti, 'aria-label': ti, onclick: fn });
        /* zoom hacia un punto de la pantalla: el punto del dibujo que está bajo el cursor se queda bajo el cursor (cuenta hecha, sin medir el DOM) */
        const zoomTo = (s1, cx, cy) => {
          if (!node) return; const sr = stage.getBoundingClientRect(), { w, h } = sz();
          if (cx == null) { cx = sr.left + sr.width / 2; cy = sr.top + sr.height / 2; }
          const lx = cx - sr.left - stage.clientLeft, ly = cy - sr.top - stage.clientTop, s0 = scale(); s1 = Math.min(maxZoom(), Math.max(minZoom(), s1));
          const L0 = (w - intr.w * s0) / 2 + view.x, T0 = (h - intr.h * s0) / 2 + view.y, ix = (lx - L0) / s0, iy = (ly - T0) / s0;
          view.zoom = s1; view.x = lx - ix * s1 - (w - intr.w * s1) / 2; view.y = ly - iy * s1 - (h - intr.h * s1) / 2; layout();
        };
        const zoomBy = (f, cx, cy) => { if (node) zoomTo(scale() * f, cx, cy); };
        const fitAll = () => { view.zoom = 'fit'; view.x = view.y = 0; layout(); };
        /* acercar a una caja (unidades del dibujo), dejando fuera el espacio vacío del lienzo */
        const focusBox = (b, pad = .08) => {
          if (!node) return; const m = um(), { w, h } = sz(), bw = (b.x2 - b.x) * m.u, bh = (b.y2 - b.y) * m.u;
          const s = Math.min(maxZoom(), Math.max(minZoom(), Math.min(w * (1 - 2 * pad) / Math.max(bw, 1e-6), h * (1 - 2 * pad) / Math.max(bh, 1e-6))));
          const cxp = ((b.x + b.x2) / 2 - m.vb[0]) * m.u + m.ox, cyp = ((b.y + b.y2) / 2 - m.vb[1]) * m.u + m.oy;
          view.zoom = s; view.x = -(cxp * s - intr.w * s / 2); view.y = -(cyp * s - intr.h * s / 2); layout();
        };
        const fitContent = () => { const cb = contentBox(); if (cb && cb.b) focusBox(cb.b); else { fitAll(); flash('warn', 'No pude medir el dibujo; se muestra el lienzo completo.'); } };
        const bg = t('select', { 'aria-label': 'Fondo', onchange: () => { view.bg = bg.value; stage.className = 'svg-stage bg-' + view.bg; } },
          [['checker', 'Fondo: cuadros'], ['light', 'Fondo: claro'], ['dark', 'Fondo: oscuro'], ['mid', 'Fondo: gris']].map(([v, l]) => new Option(l, v)));
        bg.value = view.bg;
        const tools = t('div', { class: 'svg-vtools' }, zb('−', 'Alejar (tecla −)', () => zoomBy(1 / 1.25)), label, zb('+', 'Acercar (tecla +)', () => zoomBy(1.25)), zb('Ajustar', 'Ver el lienzo completo (tecla 0)', fitAll),
          zb('Al dibujo', 'Acercar al dibujo y dejar fuera el espacio vacío del lienzo (tecla F)', fitContent), zb('100 %', 'Tamaño real (tecla 1)', () => zoomTo(1)), bg,
          (() => { const gs = t('select', { 'aria-label': 'Cuadrícula', title: 'Cuadrícula: una línea cada tantas unidades del dibujo (aparece al acercar lo suficiente)', onchange: () => { view.grid = +gs.value; lsSet('sr-svg-grid', view.grid); layout(); } }, [[0, 'Cuadrícula: no'], [1, 'Cada 1 unidad'], [5, 'Cada 5'], [10, 'Cada 10'], [50, 'Cada 50'], [100, 'Cada 100']].map(([v, l]) => new Option(l, v))); gs.value = String(view.grid); return gs; })(), t('span', { class: 'svg-hint', text: 'Arrastra para mover · rueda para acercar' }));
        refBar = opts.ref ? refControls(layout) : null;
        if (typeof ResizeObserver === 'function') { let w = 0, h = 0; new ResizeObserver(() => { if (stage.clientWidth !== w || stage.clientHeight !== h) { w = stage.clientWidth; h = stage.clientHeight; layout(); } }).observe(stage); }   // al mostrar/ocultar la bandeja el recuadro cambia de ancho: se recoloca todo (cuadrícula y selección)
        /* la manito: arrastrar con el botón izquierdo (o un dedo) mueve el dibujo; dos dedos acercan y mueven. Un toque sin arrastrar sigue siendo un clic. El botón del medio siempre mueve. */
        const ptrs = new Map(); let drag = null, pinch = null, suppress = false;
        stage.addEventListener('pointerdown', e => {
          if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
          if (e.button === 1) e.preventDefault();
          if (!/^(INPUT|SELECT|BUTTON)$/.test(e.target.tagName)) { try { stage.focus({ preventScroll: true }); } catch (_) { /* sin foco */ } }
          ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (ptrs.size === 1) drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, on: false, marq: e.button !== 1 && !!(opts.marquee && opts.marquee(e)) };
          else if (ptrs.size === 2 && node) {
            const [a, b] = [...ptrs.values()], sr = stage.getBoundingClientRect(), { w, h } = sz(), s0 = scale(), mx = (a.x + b.x) / 2 - sr.left - stage.clientLeft, my = (a.y + b.y) / 2 - sr.top - stage.clientTop;
            pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: s0, ix: (mx - ((w - intr.w * s0) / 2 + view.x)) / s0, iy: (my - ((h - intr.h * s0) / 2 + view.y)) / s0 }; drag = null;
          }
        });
        stage.addEventListener('pointermove', e => {
          if (!ptrs.has(e.pointerId)) return;
          ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pinch && ptrs.size === 2) {                                   // el punto del dibujo que estaba entre los dedos sigue entre los dedos (zoom y movimiento a la vez)
            const [a, b] = [...ptrs.values()], sr = stage.getBoundingClientRect(), { w, h } = sz(), s1 = Math.min(maxZoom(), Math.max(minZoom(), pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d));
            const mx = (a.x + b.x) / 2 - sr.left - stage.clientLeft, my = (a.y + b.y) / 2 - sr.top - stage.clientTop;
            view.zoom = s1; view.x = mx - pinch.ix * s1 - (w - intr.w * s1) / 2; view.y = my - pinch.iy * s1 - (h - intr.h * s1) / 2; suppress = true; layout(); return;
          }
          if (!drag) return;
          const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
          if (drag.marq) {                                   // selección por área: se dibuja un rectángulo en vez de mover el dibujo
            if (!drag.on && Math.hypot(dx, dy) > 4) { drag.on = true; try { stage.setPointerCapture(e.pointerId); } catch (_) { /* sin captura */ } drag.el = t('div', { class: 'svg-marq', 'aria-hidden': 'true' }); stage.append(drag.el); }
            if (drag.on) { const sr = stage.getBoundingClientRect(), l = Math.min(drag.x, e.clientX), tp = Math.min(drag.y, e.clientY); drag.el.style.cssText = 'left:' + (l - sr.left) + 'px;top:' + (tp - sr.top) + 'px;width:' + Math.abs(dx) + 'px;height:' + Math.abs(dy) + 'px'; drag.rect = { l, t: tp, r: l + Math.abs(dx), b: tp + Math.abs(dy) }; }
            return;
          }
          if (!drag.on && Math.hypot(dx, dy) > 4) { drag.on = true; try { stage.setPointerCapture(e.pointerId); } catch (_) { /* sin captura */ } stage.classList.add('panning'); }
          if (drag.on) { view.x = drag.vx + dx; view.y = drag.vy + dy; pos(); }
        });
        const up = e => {
          ptrs.delete(e.pointerId);
          if (drag && drag.marq && drag.on) { if (drag.el) drag.el.remove(); if (drag.rect && e.type === 'pointerup' && opts.onMarquee) opts.onMarquee(drag.rect, e.shiftKey || e.ctrlKey || e.metaKey); }
          if (drag && drag.on) suppress = true;
          if (suppress) setTimeout(() => { suppress = false; }, 0);
          stage.classList.remove('panning'); drag = null; if (ptrs.size < 2) pinch = null;
          if (opts.onPanEnd && e.type === 'pointerup') opts.onPanEnd();
        };
        stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
        stage.addEventListener('click', e => { if (suppress) { e.stopPropagation(); e.preventDefault(); } }, true);
        /* rueda: el zoom es proporcional al giro (el trackpad es suave; la rueda del mouse da ≈20 % por muesca). Ctrl + rueda (o pellizco del trackpad) va más fino. */
        stage.addEventListener('wheel', e => {
          e.preventDefault(); const d = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
          zoomBy(Math.exp(-Math.max(-150, Math.min(150, d)) * (e.ctrlKey ? .01 : .0018)), e.clientX, e.clientY);
        }, { passive: false });
        stage.addEventListener('keydown', e => {
          if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName)) return;
          const k = e.key, mv = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[k];
          if (k === '+' || k === '=') zoomBy(1.25); else if (k === '-' || k === '_') zoomBy(1 / 1.25); else if (k === '0') fitAll(); else if (k === '1') zoomTo(1); else if (k === 'f' || k === 'F') fitContent();
          else if (mv && !(opts.keepArrows && opts.keepArrows())) { view.x += mv[0]; view.y += mv[1]; pos(); } else return;
          e.preventDefault();
        });
        return { el: t('div', { class: 'svg-viewer' }, tools, refBar, stage), stage, inner, holder, layout, zoomTo, focusBox, fitAll, set(n, i) {
          node = n; intr = i; const key = i.w + '×' + i.h;
          if (view.key && view.key !== key) { view.zoom = 'fit'; view.x = view.y = 0; }               // otro tamaño de lienzo: un zoom absoluto ya no tiene sentido
          view.key = key; holder.replaceChildren(n); layout();
        }, get scale() { return scale(); } };
      }
      function errorBox(p) {
        const e = p.err;
        return t('div', { class: 'tpanel svg-errbox' }, t('h2', { text: 'Este SVG tiene un error de sintaxis' }),
          t('p', { text: (e.line ? 'Línea ' + e.line + (e.col ? ', columna ' + e.col : '') + ': ' : '') + e.msg }),
          /Falta xmlns/.test(e.msg) && window.__svgGeo ? t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn primary', text: 'Agregar el xmlns que falta', onclick: () => { setText(window.__svgGeo.fixXmlns(cur.text)); flash('ok', 'Agregué xmlns="http://www.w3.org/2000/svg".'); redraw(); } })) : null,
          tab === 'code' ? null : t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn primary', text: 'Corregirlo en «Código»', onclick: () => { setTab('code'); jump(e.line, e.col); } })));
      }

      /* ----- pestaña Vista ----- */
      function drawView() {
        const p = parsed(); if (p.err) { body.replaceChildren(errorBox(p)); return; }
        const v = viewer({ ref: true }), it = intrinsic(p.doc.documentElement);
        const img = t('img', { alt: (rootKid(p.doc.documentElement, 'title') || {}).textContent || cur.f.name, draggable: false, src: imgUrl() });
        v.set(img, it); body.replaceChildren(t('div', { class: 'tpanel svg-panel' }, v.el, summary(p.doc, it)));
      }
      function summary(doc, it) {
        const r = doc.documentElement, n = r.querySelectorAll('*').length + 1, vb = it.vb ? it.vb.join(' ') : null;
        const rows = [['Tamaño', Math.round(it.w * 100) / 100 + ' × ' + Math.round(it.h * 100) / 100 + ' px' + (it.guessed ? ' (supuesto)' : '')], ['viewBox', vb || 'no tiene (el dibujo no se escala solo)'], ['Elementos', n.toLocaleString('es')]];
        return t('dl', { class: 'svg-facts' }, rows.map(([k, v]) => [t('dt', { text: k }), t('dd', { text: v })]));
      }

      /* ----- pestaña Código ----- */
      const BIG = /(data:[\w.+\-\/]+;base64,)([A-Za-z0-9+\/=\s]{1500,})/g;
      const shorten = txt => { cur.blobs = []; return txt.replace(BIG, (m, a, b) => { cur.blobs.push(b); return a + '⟦imagen incrustada ' + cur.blobs.length + ' · ' + kb(Math.round(b.length * 3 / 4)) + '⟧'; }); };
      const expand = txt => txt.replace(/⟦imagen incrustada (\d+) · [^⟧]*⟧/g, (m, n) => cur.blobs[n - 1] != null ? cur.blobs[n - 1] : m);
      let ta = null, gut = null, errLine = null, codePrev = null, cTimer = 0;
      let codeCl = null, tags = null, hlEl = null, band = null, hoverIdx = -1;
      /* resaltado en los dos sentidos: el código ↔ el dibujo */
      const LH = 20, PADT = 12;
      let tops = null;                                                    // con ajuste de línea: altura acumulada de cada línea del código (null = todas miden lo mismo)
      const topOf = line => PADT + (tops ? (tops[line - 1] != null ? tops[line - 1] : tops[tops.length - 1]) : (line - 1) * LH);
      const lineAtY = y => {
        const yy = y - ta.getBoundingClientRect().top - PADT + ta.scrollTop; if (!tops) return Math.floor(yy / LH) + 1;
        let lo = 0, hi = tops.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tops[m] <= yy) lo = m; else hi = m - 1; } return lo + 1;
      };
      const tagAtLine = line => { if (!tags) return -1; let best = -1; for (let i = 0; i < tags.length; i++) { if (tags[i].line > line) break; if (line <= tags[i].end) best = i; } return best; };
      function hlPlace() {
        if (!hlEl) return; hlEl.hidden = true;
        const el = codeCl && hoverIdx >= 0 && codeCl.cl.map.get(codeCl.els[hoverIdx]); if (!el) return;
        const r = el.getBoundingClientRect(), b = codePrev.inner.getBoundingClientRect(); if (!r.width && !r.height) return;
        hlEl.style.cssText = 'left:' + (r.left - b.left) + 'px;top:' + (r.top - b.top) + 'px;width:' + Math.max(r.width, 2) + 'px;height:' + Math.max(r.height, 2) + 'px'; hlEl.hidden = false;
      }
      function bandPlace(idx) {
        if (!band) return; if (idx < 0 || !tags || !tags[idx]) { band.hidden = true; return; }
        const tg = tags[idx]; band.style.top = (topOf(tg.line) - ta.scrollTop) + 'px'; band.style.height = (topOf(tg.end + 1) - topOf(tg.line)) + 'px'; band.hidden = false;
      }
      function setHover(idx, fromCanvas) { hoverIdx = idx; hlPlace(); bandPlace(fromCanvas ? idx : -1); }
      function jump(line, col) {
        if (!ta || !line) return;
        const lines = ta.value.split('\n'); let pos = 0; for (let i = 0; i < Math.min(line - 1, lines.length); i++) pos += lines[i].length + 1;
        ta.focus(); ta.setSelectionRange(pos, pos + (lines[line - 1] || '').length); ta.scrollTop = Math.max(0, topOf(line) - PADT - 3 * LH);
      }
      function drawCode() {
        ta = t('textarea', { class: 'svg-ta', spellcheck: false, wrap: 'off', autocapitalize: 'off', autocomplete: 'off' }); ta.setAttribute('aria-label', 'Código del SVG');
        gut = t('pre', { class: 'svg-gut', 'aria-hidden': 'true' });
        errLine = t('div', { class: 'svg-codeerr', role: 'status' });
        codePrev = viewer({ maxH: 520, onLayout: hlPlace }); codeCl = null; tags = null; hoverIdx = -1;
        hlEl = t('div', { class: 'svg-sel', hidden: true }); codePrev.inner.append(hlEl); band = t('div', { class: 'svg-linehl', hidden: true });
        ta.value = shorten(cur.text);
        let lines = 0, wrapOn = false; try { wrapOn = localStorage.getItem('sinrastro.svgwrap') === '1'; } catch (_) { /* sin almacenamiento */ }
        const mirror = t('div', { class: 'svg-ta svg-mirror lnwrap', 'aria-hidden': 'true' });
        /* ajuste de línea: se mide cuánto ocupa cada línea para que los números de la izquierda sigan alineados */
        const measure = () => {
          if (!wrapOn) { tops = null; return; }
          const ls = ta.value.split('\n'); mirror.style.width = Math.max(40, ta.clientWidth - 24) + 'px'; mirror.replaceChildren(...ls.map(l => t('div', { text: l || ' ' })));
          tops = [0]; let y = 0; for (const d of mirror.children) { y += d.getBoundingClientRect().height; tops.push(y); }
          gut.replaceChildren(...ls.map((_, i) => t('div', { text: String(i + 1), style: 'height:' + (tops[i + 1] - tops[i]) + 'px' }))); mirror.replaceChildren();
        };
        const nums = () => {
          const n = ta.value.split('\n').length;
          if (wrapOn) { lines = -1; measure(); return; }
          if (n !== lines) { lines = n; gut.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n'); }
        };
        const applyWrap = () => { ta.wrap = wrapOn ? 'soft' : 'off'; ta.classList.toggle('lnwrap', wrapOn); gut.classList.toggle('lnwrap', wrapOn); lines = -1; nums(); gut.scrollTop = ta.scrollTop; };
        if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (wrapOn && document.body.contains(ta)) measure(); }).observe(ta);
        ta.addEventListener('scroll', () => { gut.scrollTop = ta.scrollTop; if (band && !band.hidden) bandPlace(hoverIdx); });
        const caretIdx = () => tagAtLine(ta.value.slice(0, ta.selectionStart).split('\n').length);
        ta.addEventListener('mousemove', e => { const i = tagAtLine(lineAtY(e.clientY)); if (i !== hoverIdx) setHover(i, false); });
        ta.addEventListener('mouseleave', () => setHover(caretIdx(), false));
        ta.addEventListener('keyup', () => setHover(caretIdx(), false)); ta.addEventListener('click', () => setHover(caretIdx(), false));
        codePrev.stage.addEventListener('mousemove', e => {
          if (!codeCl) return; let n = e.composedPath()[0]; while (n && !codeCl.cl.rev.has(n)) n = n.parentNode;
          const i = n ? codeCl.els.indexOf(codeCl.cl.rev.get(n)) : -1; if (i !== hoverIdx) setHover(i, true);
        });
        codePrev.stage.addEventListener('mouseleave', () => setHover(-1, true));
        codePrev.stage.addEventListener('click', e => { if (hoverIdx >= 0 && tags && tags[hoverIdx]) jump(tags[hoverIdx].line); });
        ta.addEventListener('input', () => {
          nums(); const x = expand(ta.value); if (x !== cur.text) setText(x, { noHist: true }); clearTimeout(cTimer); cTimer = setTimeout(codeCheck, 250);
        });
        ta.addEventListener('keydown', e => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
          if (e.key === 'Tab' && !e.altKey && !e.ctrlKey) { e.preventDefault(); ins('  '); }
          else if (e.key === 'Enter' && !e.ctrlKey && !e.shiftKey && ta.selectionStart === ta.selectionEnd) {                  // mantiene la sangría de la línea
            const v = ta.value, s = v.lastIndexOf('\n', ta.selectionStart - 1) + 1, ind = /^[ \t]*/.exec(v.slice(s, ta.selectionStart))[0];
            e.preventDefault(); ins('\n' + ind);
          }
        });
        /* los botones de formato empujan el estado anterior al historial una sola vez por «sesión de escritura» */
        ta.addEventListener('focus', () => { cur._sess = cur.text; });
        ta.addEventListener('blur', () => { if (cur._sess != null && cur._sess !== cur.text && cur.hist[cur.hist.length - 1] !== cur._sess) { cur.hist.push(cur._sess); status(); } cur._sess = null; });
        const bar2 = t('div', { class: 'md-tools svg-ctools' },
          t('button', { type: 'button', text: 'Embellecer', title: 'Ordenar con sangrías', onclick: () => fmt(true) }),
          t('button', { type: 'button', text: 'Minificar', title: 'Quitar sangrías y espacios sobrantes', onclick: () => fmt(false) }),
          (() => { const b2 = t('button', { type: 'button', text: 'Ajuste de línea', title: 'Partir las líneas largas para no tener que desplazar a la derecha', 'aria-pressed': String(wrapOn), onclick: () => { wrapOn = !wrapOn; b2.setAttribute('aria-pressed', String(wrapOn)); try { localStorage.setItem('sinrastro.svgwrap', wrapOn ? '1' : '0'); } catch (_) { /* da igual */ } applyWrap(); } }); return b2; })(),
          t('button', { type: 'button', text: 'Ir a línea…', onclick: async () => { const n = parseInt((await Visor.ui.prompt('Número de línea:', { ok: 'Ir' })) || '', 10); if (n > 0) jump(n); } }));
        const ed = t('div', { class: 'svg-ed' }, gut, ta, band, mirror);
        const note2 = t('p', { class: 'md-info svg-codenote', hidden: !cur.blobs.length, text: 'Las imágenes incrustadas se muestran abreviadas (⟦…⟧) para que editar sea fluido. Al guardar o copiar se restauran completas; si borras una marca, esa imagen se pierde.' });
        body.replaceChildren(t('div', { class: 'tpanel svg-code' }, t('div', { class: 'svg-codecol' }, bar2, ed, errLine, note2), t('div', { class: 'svg-prevcol' }, t('div', { class: 'md-prevlbl', text: 'Vista previa' }), codePrev.el)));
        applyWrap(); codeCheck(true);
      }
      function ins(txt) {
        const s = ta.selectionStart, e = ta.selectionEnd;
        ta.focus(); ta.setSelectionRange(s, e);
        if (!document.execCommand || !document.execCommand('insertText', false, txt)) { ta.setRangeText(txt, s, e, 'end'); ta.dispatchEvent(new Event('input')); }
      }
      function codeCheck(first) {
        const p = parsed();
        errLine.replaceChildren();
        if (p.err) { errLine.append(t('span', { text: (p.err.line ? 'Línea ' + p.err.line + ': ' : '') + p.err.msg }), p.err.line ? t('button', { type: 'button', class: 'btn', text: 'Ir al error', onclick: () => jump(p.err.line, p.err.col) }) : null); errLine.classList.add('bad'); }
        else errLine.classList.remove('bad');
        if (!p.err) {
          const r0 = p.doc.documentElement, cl = inlineClone(p.doc); codeCl = { cl, els: [r0, ...r0.querySelectorAll('*')] };
          tags = window.__svgGeo ? window.__svgGeo.scanTags(ta.value) : null; if (tags && tags.length !== codeCl.els.length) tags = null;   // si no cuadran, mejor sin resaltado que uno equivocado
          codePrev.set(cl.host, intrinsic(r0)); hoverIdx = -1; hlPlace();
        } else { codeCl = null; tags = null; }
        status();
      }
      function fmt(pretty) {
        const p = parsed(); if (p.err) { flash('err', 'Corrige primero el error de sintaxis.'); return; }
        const m = /^\uFEFF?\s*(<\?xml\b[^>]*\?>)/.exec(cur.text), head = m ? fixDecl(m[1]) + '\n' : '';
        const out = head + reformat(p.doc, pretty ? '  ' : null) + '\n';
        if (parse(out).err) { flash('err', 'No pude reordenar este archivo sin riesgo; lo dejé como estaba.'); return; }
        if (out === cur.text) { flash('ok', 'Ya estaba así.'); return; }
        setText(out); flash('ok', pretty ? 'Código ordenado.' : 'Código minificado: ' + kb(new Blob([out]).size) + '.'); drawCode();
      }

      /* ----- pestaña Elementos ----- */
      const hasEl = n => n.children && n.children.length > 0;
      const nodeAt = (root, path) => { let n = root; for (const i of path) { n = n.children[i]; if (!n) return root; } return n; };
      const pathOf = (root, node) => { const p = []; for (let n = node; n && n !== root; n = n.parentElement) p.unshift([...n.parentElement.children].indexOf(n)); return p; };
      const tagName = n => n.tagName;
      const COLOR_ATTR = /^(fill|stroke|stop-color|flood-color|color|lighting-color)$/;
      const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
      const hex6 = v => v.length === 4 ? '#' + [1, 2, 3].map(i => v[i] + v[i]).join('') : v.toLowerCase();
      const TEXT_TAGS = new Set(['text', 'tspan', 'title', 'desc', 'style', 'textPath']);
      function drawTree() {
        const p = parsed(); if (p.err) { body.replaceChildren(errorBox(p)); return; }
        const doc = p.doc, root = doc.documentElement;
        let sel = nodeAt(root, cur.sel);
        if (!cur.collapsed) { cur.collapsed = new Set(); const total = root.querySelectorAll('*').length; if (total > 300) (function f(n, d) { if (d >= 2 && hasEl(n)) cur.collapsed.add(pathOf(root, n).join('.')); for (const c of n.children) f(c, d + 1); })(root, 0); }
        let clone = null;
        const msel = new Set(), GRAPHIC = /^(path|rect|circle|ellipse|polygon|polyline|line|text|image|use)$/, HIDDEN_IN = 'defs,clipPath,mask,pattern,symbol,marker,linearGradient,radialGradient,filter';
        let marqOn = !!cur._marq, order = [], anchor = null;
        const v = viewer({ onLayout: place, ref: true, marquee: () => marqOn, onMarquee: (rc, add) => marqueePick(rc, add) });
        const ov = t('div', { class: 'svg-sel', hidden: true }), ovm = t('div', { class: 'svg-selm', 'aria-hidden': 'true' }); v.inner.append(ov, ovm);
        const selbar = t('div', { class: 'svg-selbar' }); v.stage.classList.toggle('marq', marqOn);
        const treeBox = t('div', { class: 'svg-tree', role: 'tree', 'aria-label': 'Elementos del SVG' }), insp = t('div', { class: 'svg-insp' });
        function paint() {
          clone = inlineClone(doc); v.set(clone.host, intrinsic(root));
          clone.host.addEventListener('click', e => {
            let n = e.composedPath()[0]; while (n && !clone.rev.has(n)) n = n.parentNode;
            if (n) pick(clone.rev.get(n), e, true);
          });
        }
        function placeMulti() {
          ovm.replaceChildren(); if (!clone || !msel.size) return;
          const b = v.inner.getBoundingClientRect(); let k = 0;
          for (const n of msel) {
            const e = clone.map.get(n); if (!e || k++ > 400) continue;
            const q = e.getBoundingClientRect(); if (!q.width && !q.height) continue;
            ovm.append(t('div', { class: 'svg-sel multi', style: 'left:' + (q.left - b.left) + 'px;top:' + (q.top - b.top) + 'px;width:' + Math.max(q.width, 2) + 'px;height:' + Math.max(q.height, 2) + 'px' }));
          }
        }
        function place() {
          placeMulti();
          const el = clone && clone.map.get(sel); ov.hidden = true;
          if (!el || msel.size > 1) return;
          const r = el.getBoundingClientRect(), b = v.inner.getBoundingClientRect();
          if (!r.width && !r.height) return;
          ov.style.cssText = 'left:' + (r.left - b.left) + 'px;top:' + (r.top - b.top) + 'px;width:' + Math.max(r.width, 2) + 'px;height:' + Math.max(r.height, 2) + 'px'; ov.hidden = false;
        }
        function choose(n, reveal) {
          sel = n; cur.sel = pathOf(root, n);
          if (reveal) for (let a = n.parentElement; a; a = a.parentElement) cur.collapsed.delete(pathOf(root, a).join('.'));
          rows(); inspector(); place(); bar();
          const b = treeBox.querySelector('.on'); if (b && b.scrollIntoView) b.scrollIntoView({ block: 'nearest' });
        }
        function rows() {
          const out = []; let count = 0; order = [];
          (function f(n, d) {
            if (count++ > 3000) return;
            order.push(n);
            const key = pathOf(root, n).join('.'), open = !cur.collapsed.has(key), kids = hasEl(n);
            const id = n.getAttribute('id'), cls = (n.getAttribute('class') || '').trim().split(/\s+/)[0];
            const own = !kids && TEXT_TAGS.has(n.localName) ? trunc(n.textContent.trim().replace(/\s+/g, ' '), 22) : '';
            const row = t('div', { class: 'svg-row' + (n === sel ? ' on' : '') + (msel.has(n) ? ' msel' : ''), style: 'padding-left:' + (6 + d * 14) + 'px', role: 'treeitem', 'aria-selected': String(n === sel) },
              kids ? t('button', { type: 'button', class: 'tw', 'aria-label': open ? 'Contraer' : 'Expandir', text: open ? '▾' : '▸', onclick: e => { e.stopPropagation(); open ? cur.collapsed.add(key) : cur.collapsed.delete(key); rows(); } }) : t('span', { class: 'tw' }),
              n === root ? t('span', { class: 'ms' }) : t('input', { type: 'checkbox', class: 'ms', checked: msel.has(n), 'aria-label': 'Marcar <' + tagName(n) + '> para borrar o editar varios', onchange: () => toggleM(n) }),
              t('button', { type: 'button', class: 'nm', title: 'Clic: elegir · Ctrl/Mayús + clic: elegir varios', onclick: ev => pick(n, ev) }, t('b', { text: '<' + tagName(n) + '>' }), id ? t('span', { class: 'id', text: ' #' + id }) : null, cls ? t('span', { class: 'id', text: ' .' + cls }) : null, own ? t('span', { class: 'tx', text: ' “' + own + '”' }) : null));
            out.push(row);
            if (kids && open) for (const c of n.children) f(c, d + 1);
          })(root, 0);
          if (count > 3000) out.push(t('p', { class: 'md-info', text: 'Hay más de 3000 elementos: contrae ramas para ver el resto.' }));
          const st = treeBox.scrollTop; treeBox.replaceChildren(...out); treeBox.scrollTop = st;
        }
        /* ----- selección múltiple ----- */
        const fillOf = n => n.getAttribute('fill') || (/(?:^|;)\s*fill\s*:\s*([^;]+)/.exec(n.getAttribute('style') || '') || [])[1] || (n.closest('[fill]') || {}).getAttribute && n.closest('[fill]').getAttribute('fill') || '';
        function refreshMulti() { rows(); bar(); placeMulti(); }
        function toggleM(n) { if (n === root) return; if (msel.has(n)) msel.delete(n); else { msel.add(n); anchor = n; } refreshMulti(); }
        function rangeTo(n) {
          const a = order.indexOf(anchor || sel), b2 = order.indexOf(n); if (a < 0 || b2 < 0) { toggleM(n); return; }
          for (let i = Math.min(a, b2); i <= Math.max(a, b2); i++) if (order[i] !== root) msel.add(order[i]);
          refreshMulti();
        }
        function pick(n, ev, fromCanvas) {
          if (ev && (ev.ctrlKey || ev.metaKey)) { toggleM(n); return; }
          if (ev && ev.shiftKey) { fromCanvas ? toggleM(n) : rangeTo(n); return; }
          msel.clear(); anchor = n; choose(n, fromCanvas);
        }
        function marqueePick(rc, add) {
          if (!clone) return; if (!add) msel.clear(); let n = 0;
          for (const orig of root.querySelectorAll('*')) {
            const ce = clone.map.get(orig);
            if (!ce || !GRAPHIC.test(orig.localName) || orig.closest(HIDDEN_IN)) continue;
            const q = ce.getBoundingClientRect(); if (!q.width && !q.height) continue;
            if (q.left >= rc.l - 1 && q.right <= rc.r + 1 && q.top >= rc.t - 1 && q.bottom <= rc.b + 1) { msel.add(orig); n++; }
          }
          flash(n ? 'ok' : 'warn', n ? n + ' elemento(s) dentro del área. Revisa y pulsa «Eliminar» o sigue rodeando más (Mayús suma).' : 'No hay elementos completos dentro del área: rodéalos por completo.'); refreshMulti();
        }
        function selectSame(kind) {
          if (sel === root) { flash('warn', 'Primero elige un elemento del dibujo.'); return; }
          const tag = sel.localName, fl = fillOf(sel); let n = 0;
          for (const e of root.querySelectorAll('*')) {
            if (!GRAPHIC.test(e.localName) || e.closest(HIDDEN_IN)) continue;
            if (kind === 'tag' ? e.localName === tag : (e.localName === tag || kind === 'fill') && fillOf(e) === fl) { msel.add(e); n++; }
          }
          msel.add(sel); flash('ok', n + ' elemento(s) ' + (kind === 'tag' ? 'del mismo tipo (<' + tag + '>)' : 'con el mismo relleno' + (fl ? ' (' + fl + ')' : '')) + '. Mira cuáles son y pulsa «Eliminar».'); refreshMulti();
        }
        function delMany(list) {
          let nodes = (list || (msel.size ? [...msel] : [sel])).filter(n => n && n !== root && root.contains(n));
          if (!nodes.length) return false;
          nodes = nodes.filter(n => !nodes.some(o => o !== n && o.contains(n)));          // si se borra un grupo, no hace falta borrar lo de adentro
          const par = nodes[0].parentElement || root; nodes.forEach(rm);
          msel.clear(); sel = root.contains(par) ? par : root; cur.sel = pathOf(root, sel); commit(true);
          msg.replaceChildren(t('div', { class: 'alert ok' }, t('p', { text: nodes.length === 1 ? 'Eliminé 1 elemento.' : 'Eliminé ' + nodes.length + ' elementos.' }),
            t('div', { class: 'btns' }, t('button', { type: 'button', class: 'btn primary', text: 'Quitar el espacio sobrante', onclick: () => { try { const rr = window.__svgCanvasTrim(ctx); flash('ok', 'Lienzo ajustado al contenido (' + +rr.W.toFixed(1) + ' × ' + +rr.H.toFixed(1) + '). Puedes deshacerlo.'); } catch (er) { flash('err', er.message || String(er)); } } }),
              t('button', { type: 'button', class: 'btn', text: 'Deshacer', onclick: () => undo() }))));
          return true;
        }
        function bar() {
          const n = msel.size;
          selbar.replaceChildren(
            t('button', { type: 'button', class: 'btn', 'aria-pressed': String(marqOn), title: 'Arrastra sobre el dibujo para rodear varios elementos completos; Mayús suma a lo ya elegido', text: marqOn ? '⬚ Por área: activada' : '⬚ Elegir por área', onclick: () => { marqOn = cur._marq = !marqOn; v.stage.classList.toggle('marq', marqOn); bar(); } }),
            t('button', { type: 'button', class: 'btn', text: 'Mismo relleno', title: 'Elige todos los elementos con el mismo color de relleno que el seleccionado', onclick: () => selectSame('fill'), disabled: sel === root }),
            t('button', { type: 'button', class: 'btn', text: 'Mismo tipo', title: 'Elige todos los <path>, <rect>… como el seleccionado', onclick: () => selectSame('tag'), disabled: sel === root }),
            t('span', { class: 'svg-selcount', 'aria-live': 'polite', text: n ? n + ' elegido(s)' : '' }),
            t('button', { type: 'button', class: 'btn danger', text: n ? 'Eliminar ' + n : 'Eliminar', disabled: !n, onclick: () => delMany() }),
            t('button', { type: 'button', class: 'btn', text: 'Limpiar', disabled: !n, onclick: () => { msel.clear(); refreshMulti(); } }));
        }
        function commit(structural) {
          setText(ser(doc, cur.orig), { doc });                              // el modelo sigue siendo este mismo documento
          if (structural) { cur.sel = pathOf(root, root.contains(sel) ? sel : root); drawTree(); return; }
          paint(); rows(); place();
        }
        const mv = (dir) => {
          const par = sel.parentElement; if (!par) return;
          const sibs = [...par.children], i = sibs.indexOf(sel), tgt = dir < 0 ? sibs[i - 1] : sibs[i + 1]; if (!tgt) return;
          if (dir < 0) par.insertBefore(sel, tgt); else par.insertBefore(tgt, sel);
          commit(true);
        };
        function inspector() {
          const isRoot = sel === root, kids = [];
          const nm = (txt, ti, fn, dis) => t('button', { type: 'button', class: 'btn', text: txt, title: ti, disabled: dis, onclick: fn });
          kids.push(t('h2', { text: '<' + tagName(sel) + '>' }));
          kids.push(t('div', { class: 'btns svg-ops' },
            nm('↑ Subir', 'Dibujarlo más atrás (antes del elemento anterior)', () => mv(-1), isRoot || !sel.previousElementSibling),
            nm('↓ Bajar', 'Dibujarlo más adelante (después del siguiente)', () => mv(1), isRoot || !sel.nextElementSibling),
            nm('Duplicar', 'Copiar este elemento justo después', () => { const c = sel.cloneNode(true); sel.after(c); sel = c; commit(true); }, isRoot),
            nm('Eliminar', 'Quitar este elemento (puedes deshacerlo)', () => delMany([sel]), isRoot)));
          const list = t('div', { class: 'svg-attrs' });
          for (const a of [...sel.attributes]) {
            if (a.namespaceURI === NS.xmlns) continue;
            const big = a.value.length > 400, nameEl = t('label', { class: 'an', text: a.name });
            let inp, cp = null;
            if (big) inp = t('input', { type: 'text', value: /^data:/i.test(a.value) ? 'imagen incrustada (' + kb(Math.round(a.value.length * 3 / 4)) + ')' : trunc(a.value, 60) + ' (' + a.value.length + ' caracteres)', readOnly: true, title: 'Es muy largo para editarlo aquí: usa «Código».' });
            else {
              const col = COLOR_ATTR.test(a.name) && HEX.test(a.value.trim());
              inp = t('input', { type: 'text', value: a.value, spellcheck: false, onchange: () => { a.value = inp.value; if (col) cp.value = hex6(inp.value.trim()); commit(false); } });
              cp = col ? t('input', { type: 'color', class: 'cp', value: hex6(a.value.trim()), 'aria-label': 'Elegir color de ' + a.name,
                oninput: () => { a.value = cp.value; inp.value = cp.value; const le = clone.map.get(sel); if (le) le.setAttribute(a.name, cp.value); }, onchange: () => { a.value = cp.value; inp.value = cp.value; commit(false); } }) : null;
            }
            inp.id = 'svg-a-' + a.name.replace(/\W/g, '_'); nameEl.htmlFor = inp.id;
            list.append(t('div', { class: 'svg-arow' }, nameEl, t('div', { class: 'av' }, inp, cp),
              t('button', { type: 'button', class: 'x', title: 'Quitar atributo ' + a.name, 'aria-label': 'Quitar atributo ' + a.name, text: '✕', onclick: () => { sel.removeAttributeNode(a); commit(true); } })));
          }
          if (!list.children.length) list.append(t('p', { class: 'md-info', text: 'Sin atributos.' }));
          kids.push(t('h3', { text: 'Atributos' }), list);
          const nn = t('input', { type: 'text', placeholder: 'nombre (fill, stroke, opacity…)', 'aria-label': 'Nombre del atributo nuevo', spellcheck: false }), nv = t('input', { type: 'text', placeholder: 'valor', 'aria-label': 'Valor del atributo nuevo', spellcheck: false });
          nn.setAttribute('list', 'svg-attr-names');
          const add = () => {
            const name = nn.value.trim(); if (!name) return;
            if (!/^[A-Za-z_][\w.\-]*(:[A-Za-z_][\w.\-]*)?$/.test(name)) { flash('err', 'Nombre de atributo no válido: «' + name + '».'); return; }
            try {
              if (name.includes(':')) { const pre = name.split(':')[0], uri = pre === 'xlink' ? NS.xlink : pre === 'xml' ? NS.xml : sel.lookupNamespaceURI(pre); if (!uri) { flash('err', 'El prefijo «' + pre + '» no está declarado en este SVG.'); return; } sel.setAttributeNS(uri, name, nv.value); }
              else sel.setAttribute(name, nv.value);
            } catch (e) { flash('err', 'No pude añadirlo: ' + e.message); return; }
            flash('', ''); commit(true);
          };
          kids.push(t('div', { class: 'svg-arow add' }, nn, nv, t('button', { type: 'button', class: 'btn', text: 'Añadir', onclick: add })));
          if (!hasEl(sel) && (TEXT_TAGS.has(sel.localName) || sel.textContent.trim())) {
            const tx = t('textarea', { class: 'svg-txt', rows: sel.localName === 'style' ? 8 : 3, spellcheck: sel.localName !== 'style', value: sel.textContent, 'aria-label': 'Contenido de texto', onchange: () => { sel.textContent = tx.value; commit(false); } });
            kids.push(t('h3', { text: 'Contenido' }), tx);
          }
          insp.replaceChildren(...kids);
        }
        if (!document.getElementById('svg-attr-names')) { const dl = t('datalist', { id: 'svg-attr-names' }); 'fill stroke stroke-width opacity fill-opacity stroke-opacity transform d x y width height cx cy r rx ry class id style display visibility fill-rule stroke-linecap stroke-linejoin stroke-dasharray font-family font-size font-weight text-anchor clip-path mask filter'.split(' ').forEach(n => dl.append(new Option(n))); document.body.append(dl); }
        window.__svgDelete = () => treeBox.isConnected && delMany();
        paint(); rows(); inspector(); bar();
        body.replaceChildren(t('div', { class: 'tpanel svg-tree-wrap' }, t('div', { class: 'svg-treecol' }, t('p', { class: 'md-info', text: 'Toca un elemento para editarlo. Para borrar varios: marca las casillas, usa Ctrl/Mayús + clic, «Elegir por área» (rodea las letras) o «Mismo relleno». Todo se puede deshacer.' }), selbar, treeBox, insp), t('div', { class: 'svg-prevcol' }, v.el)));
        place();
      }

      /* ----- pestaña Metadatos ----- */
      function drawMeta() {
        const p = parsed(); if (p.err) { body.replaceChildren(errorBox(p)); return; }
        const doc = p.doc, root = doc.documentElement;
        const S = scan(doc), checks = {};
        const fTitle = t('input', { type: 'text', id: 'svg-f-title', value: S.title, placeholder: 'Sin metadatos', spellcheck: true }), fDesc = t('textarea', { id: 'svg-f-desc', rows: 3, value: S.desc, placeholder: 'Sin metadatos', spellcheck: true });
        const setField = (name, val) => {
          const d = parse(cur.text).doc; if (!d) return; const r = d.documentElement, ex = rootKid(r, name);
          if (!val.trim()) { if (ex) rm(ex); }
          else if (ex) ex.textContent = val.trim();
          else {
            const e = d.createElementNS(NS.svg, (r.prefix ? r.prefix + ':' : '') + name); e.textContent = val.trim();
            const first = r.firstChild, ws = first && first.nodeType === 3 && /\n([ \t]*)$/.exec(first.data), ind = ws ? ws[1] : '  ', after = name === 'desc' ? rootKid(r, 'title') : null;
            const anchor = after ? after.nextSibling : r.firstChild;
            r.insertBefore(e, anchor); r.insertBefore(d.createTextNode('\n' + ind), e);
            if (!ws && !after) r.insertBefore(d.createTextNode('\n'), e.nextSibling);
          }
          setText(ser(d, cur.orig), { doc: d }); flash('ok', 'Campo actualizado.'); drawRows();
        };
        fTitle.onchange = () => setField('title', fTitle.value); fDesc.onchange = () => setField('desc', fDesc.value);
        const progs = S.gen.length ? S.gen.join(' · ') : 'Sin metadatos';
        const rowsBox = t('ul', { class: 'svg-rows' }), embNote = { el: null };
        const RAWPATH = dedupe(S.paths.map(x => [x.label, x.value]));
        function defs(S2) {
          const edN = [...[...S2.foreign.values()].reduce((m, o) => { const k = m.get(o.name) || { name: o.name, els: 0, attrs: 0 }; k.els += o.els; k.attrs += o.attrs; return m.set(o.name, k); }, new Map()).values()];
          return [
            { id: 'td', label: 'Título y descripción', n: (S2.title ? 1 : 0) + (S2.desc ? 1 : 0), detail: [S2.title && 'Título: ' + trunc(S2.title, 70), S2.desc && 'Descripción: ' + trunc(S2.desc, 90)].filter(Boolean).join(' · '), note: 'Sirven de texto alternativo para lectores de pantalla.' },
            { id: 'meta', label: 'Bloque de metadatos (<metadata>)', n: S2.meta.length, detail: S2.rdf.length ? dedupe(S2.rdf).slice(0, 6).map(([k, v]) => k + ': ' + trunc(v, 60)).join(' · ') : (S2.meta.length ? 'Está vacío.' : '') },
            { id: 'comments', label: 'Comentarios', n: S2.comments.length, detail: S2.comments.slice(0, 3).map(c => '«' + trunc(c.data.trim().replace(/\s+/g, ' '), 80) + '»').join(' · ') },
            { id: 'pis', label: 'Instrucciones de proceso', n: S2.pis.length, detail: S2.pis.slice(0, 3).map(x => '<?' + x.target + ' …?>').join(' ') },
            { id: 'editor', label: 'Datos de programas de dibujo', n: edN.reduce((a, o) => a + o.els + o.attrs, 0), detail: edN.map(o => o.name + ': ' + plural(o.els, 'elemento', 'elementos') + ', ' + plural(o.attrs, 'atributo', 'atributos')).join(' · '), note: 'Capas, guías, vista y configuración del programa. No cambian cómo se ve.' },
            { id: 'data', label: 'Atributos data-*', n: S2.data.length, detail: dedupe(S2.data.map(a => [a.name, a.value])).slice(0, 4).map(([k, v]) => k + '="' + trunc(v, 30) + '"').join(' · '), note: 'Los dejan algunos programas con nombres de capas u objetos.' },
            { id: 'paths', label: 'Rutas y nombres de tu equipo', n: S2.paths.length, warn: true, detail: dedupe(S2.paths.map(x => [x.label, x.value])).slice(0, 4).map(([k, v]) => k + ': ' + trunc(v, 70)).join(' · '), note: 'Pueden delatar tu usuario o tus carpetas.' },
            { id: 'script', label: 'Código que se ejecuta', n: S2.scripts, warn: true, detail: 'Scripts, eventos (onclick…) o enlaces javascript:.', note: 'Un SVG abierto directamente en el navegador puede ejecutarlos. Esta página no lo hace.' },
            { id: 'embedded', label: 'Imágenes incrustadas (fotos dentro del SVG)', n: S2.embedded.length, detail: S2.embedded.length ? plural(S2.embedded.length, 'imagen', 'imágenes') + ' · ' + kb(S2.embedded.reduce((a, e) => a + e.size, 0)) + '. Revisando si traen EXIF o ubicación…' : '', note: 'Una foto incrustada conserva sus propios metadatos (cámara, fecha, GPS).' },
          ];
        }
        const D = defs(S);
        function drawRows() {
          const S2 = scan(parsed().doc), Dn = defs(S2), prev = {};
          for (const k in checks) prev[k] = checks[k].checked;
          fTitle.value = S2.title; fDesc.value = S2.desc;
          rowsBox.replaceChildren(...Dn.map(d => {
            const cb = t('input', { type: 'checkbox', id: 'svg-c-' + d.id, disabled: !d.n, checked: !!prev[d.id] && !!d.n }); checks[d.id] = cb;
            const li = t('li', { class: 'svg-r' + (d.warn && d.n ? ' warn' : '') + (d.n ? '' : ' none') },
              cb, t('label', { htmlFor: cb.id }, t('b', { text: d.label }), t('span', { class: 'ct', text: d.n ? plural(d.n, 'rastro', 'rastros') : 'Sin metadatos' })),
              d.n && d.detail ? t('p', { class: 'dt', text: d.detail, id: 'svg-dt-' + d.id }) : null, d.n && d.note ? t('p', { class: 'nt', text: d.note }) : null);
            if (d.id === 'embedded' && d.n) embNote.el = li.querySelector('.dt');
            return li;
          }));
          const any = Dn.some(d => d.n);
          verdict.className = 'alert ' + (any ? 'warn' : 'ok'); verdict.textContent = any ? 'Este SVG guarda datos que no se ven al mirarlo. Marca lo que quieras quitar.' : 'Este SVG no guarda datos escondidos.';
          bAll.disabled = bGo.disabled = bClean.disabled = !any;
          if (S2.embedded.length) inspectEmbedded(S2);
        }
        async function inspectEmbedded(S2) {
          const el = embNote.el; if (!el) return;
          let withMeta = 0, gps = 0, done = 0;
          for (const e of S2.embedded.slice(0, 12)) {
            try { const v = e.a.value.trim(), r = await rasterModel(b64ToBytes(v.slice(v.indexOf(',') + 1)), e.mime); if (r && r.n) { withMeta++; if (r.gps) gps++; } } catch (_) { /* formato que no se pudo leer */ }
            done++;
          }
          if (!el.isConnected) return;
          el.textContent = plural(S2.embedded.length, 'imagen', 'imágenes') + ' · ' + kb(S2.embedded.reduce((a, e) => a + e.size, 0)) + '. ' + (withMeta ? plural(withMeta, 'trae metadatos', 'traen metadatos') + (gps ? ', ' + plural(gps, 'con ubicación GPS', 'con ubicación GPS') : '') + '.' : 'Ninguna trae metadatos que quitar.') + (S2.embedded.length > done ? '' : '');
          if (gps) el.closest('li').classList.add('warn');
        }
        const verdict = t('p', { class: 'alert' });
        const run = async opts => {
          const ids = Object.keys(opts).filter(k => opts[k]); if (!ids.length) { flash('err', 'Marca al menos una casilla.'); return; }
          const d = parse(cur.text).doc; bGo.disabled = bClean.disabled = true; flash('', ''); status('Limpiando…');
          try {
            const done = await applyClean(d, opts);
            if (!done.length) { flash('ok', 'No había nada de eso que quitar.'); status(); drawRows(); return; }
            const out = ser(d, cur.orig);
            if (parse(out).err) throw new Error('el resultado no es un SVG válido; no se aplicó nada.');
            setText(out, { doc: d }); flash('ok', 'Quité: ' + done.join(', ') + '. Puedes deshacerlo o descargar el resultado.');
          } catch (e) { console.error(e); flash('err', 'No pude limpiarlo: ' + (e.message || e)); status(); }
          drawRows();
        };
        const picked = () => Object.fromEntries(Object.entries(checks).map(([k, c]) => [k, c.checked && !c.disabled]));
        const bAll = t('button', { type: 'button', class: 'btn', text: 'Marcar todo', onclick: () => Object.values(checks).forEach(c => { if (!c.disabled) c.checked = true; }) });
        const bGo = t('button', { type: 'button', class: 'btn', text: 'Quitar lo marcado', onclick: () => run(picked()) });
        const bClean = t('button', { type: 'button', class: 'btn primary', text: 'Limpiar todo', title: 'Marca todo y lo quita', onclick: () => { Object.values(checks).forEach(c => { if (!c.disabled) c.checked = true; }); run(picked()); } });
        const info2 = [];
        if (S.external.length) info2.push(t('li', {}, t('b', { text: 'Se conecta a internet al abrirlo: ' }), trunc(S.external.slice(0, 3).join(' · '), 160) + (S.external.length > 3 ? ' y ' + (S.external.length - 3) + ' más' : '') + '. Quien lo abra con su navegador hará esas peticiones.'));
        if (S.links) info2.push(t('li', {}, t('b', { text: 'Enlaces: ' }), plural(S.links, 'enlace externo (<a>)', 'enlaces externos (<a>)') + ' (solo se abren si alguien hace clic).'));
        body.replaceChildren(
          t('div', { class: 'tpanel' }, t('h2', { text: 'Identificación' }),
            t('dl', { class: 'svg-facts' }, t('dt', { text: 'Creado con' }), t('dd', { text: progs })),
            t('div', { class: 'svg-fields' }, t('label', { htmlFor: 'svg-f-title', text: 'Título' }), fTitle, t('label', { htmlFor: 'svg-f-desc', text: 'Descripción' }), fDesc),
            t('p', { class: 'md-info', text: 'Cámbialos o déjalos vacíos para quitarlos. Se aplican al salir del campo.' })),
          t('div', { class: 'tpanel' }, t('h2', { text: 'Qué guarda este SVG' }), verdict, rowsBox, t('div', { class: 'btns', style: 'margin-top:12px' }, bAll, bGo, bClean),
            info2.length ? t('ul', { class: 'svg-info' }, info2) : null),
          t('p', { class: 'md-info', text: 'Los rastros son indicios, no pruebas. Esta limpieza no toca el dibujo: solo los datos que lo acompañan. Para tocar cualquier otra cosa, usa «Código» o «Elementos».' }));
        drawRows();
      }

      /* ----- cambio de pestaña y de archivo ----- */
      function setTab(id) { tab = id; tog.querySelectorAll('.btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.m === id))); redraw(); }
      function redraw() {
        status(); if (!cur) return;
        if (tab !== 'nodes' && body.classList.contains('svg-fsmode')) { body.classList.remove('svg-fsmode'); if (document.fullscreenElement) { try { document.exitFullscreen(); } catch (_) { /* ya salió */ } } }
        clearTimeout(cTimer);
        if (tab === 'view') drawView(); else if (tab === 'code') drawCode(); else if (tab === 'tree') drawTree(); else if (window.__svgTabs && window.__svgTabs[tab]) window.__svgTabs[tab](ctx); else drawMeta();
      }
      async function show(d) {
        if (cur) cur.vz = { zoom: view.zoom, x: view.x, y: view.y, key: view.key };           // cada SVG recuerda su propio zoom (uno pequeño no hereda el 800 % de uno grande)
        cur = d; { const z = d.vz || { zoom: 'fit', x: 0, y: 0, key: '' }; view.zoom = z.zoom; view.x = z.x; view.y = z.y; view.key = z.key; } info.textContent = 'Leyendo…'; body.replaceChildren(); flash('', '');
        try {
          if (d.text == null) { const r = await readSvg(d.f); d.text = d.orig = r.text; d.enc = r.enc; d.gz = r.gz; }
          if (parsed().err && /Falta xmlns/.test(parsed().err.msg) && window.__svgGeo) { d.text = window.__svgGeo.fixXmlns(d.text); d.pt = null; if (!parsed().err) flash('ok', 'Este SVG no traía xmlns="http://www.w3.org/2000/svg" (sin eso el navegador no lo dibuja). Lo agregué; se guardará así.'); }
          if (parsed().err && tab !== 'code') tab = 'code';
          tog.querySelectorAll('.btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.m === tab))); redraw();
        } catch (e) { info.textContent = ''; body.replaceChildren(t('p', { class: 'alert err', text: 'No pude leer «' + d.f.name + '»: ' + (e.message || e) })); }
      }
      function update(fs) {
        docs = docs.filter(d => fs.includes(d.f)); if (!docs.length) return;
        if (pick) { pick.replaceChildren(...docs.map((d, i) => new Option(d.f.name, i))); pick.hidden = docs.length < 2; }
        if (!docs.includes(cur)) show(docs[0]); else if (pick) pick.value = String(docs.indexOf(cur));
      }
      live = { dirty, update, host, docs: () => docs, tab: () => tab, refresh: () => { if (pick) { const v = pick.value; pick.replaceChildren(...docs.map((d, i) => new Option(d.f.name, i))); pick.value = v; } status(); } };
      window.__svgSave = () => !host.hidden && host.contains(bar) && save();
      window.__svgUndo = redoIt => !host.hidden && host.contains(bar) && (redoIt ? redo() : undo());
      if (!window.__svgKeys) { window.__svgKeys = true; addEventListener('keydown', e => { if ((e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey && !e.metaKey && !e.altKey && document.querySelector('#host-body .tool-view:not([hidden]) .svg-bar') && window.__svgDelete && document.body.classList.contains('mode-host') && !/^(TEXTAREA|INPUT|SELECT)$/.test((e.target || {}).tagName || '') && window.__svgDelete()) e.preventDefault(); });
      addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && document.body.classList.contains('mode-host') && document.querySelector('#host-body .tool-view:not([hidden]) .svg-bar')) { e.preventDefault(); window.__svgSave(); } else if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key) && document.body.classList.contains('mode-host') && window.__svgUndo) { const tg = e.target; if (tg && /^(TEXTAREA|INPUT|SELECT)$/.test(tg.tagName)) return; e.preventDefault(); (e.key.toLowerCase() === 'y' || e.shiftKey) ? window.__svgUndo(true) : window.__svgUndo(false); } }); }
      await show(docs[0]);
    },
  });

  /* ---------- limpieza en lote: el motor de lote llama a esto para los SVG ---------- */
  window.__svg = {
    /* ediciones sin guardar de los SVG abiertos: [{ file, text }] (para los proyectos) */
    edited() { if (!live || !document.body.contains(live.host)) return []; return live.docs().filter(d => d.text != null && d.text !== d.orig && !d.gz && !d.err).map(d => ({ file: d.f, text: d.text })); },
    state() { return live && document.body.contains(live.host) ? { tab: live.tab() } : null; },
    /* imágenes de referencia de los SVG abiertos, con su posición en unidades del dibujo (para los proyectos) */
    refs() { if (!live || !document.body.contains(live.host)) return []; return live.docs().filter(d => d.ref && d.ref.file).map(d => ({ file: d.f, refName: d.ref.name, blob: d.ref.file, meta: { ar: d.ref.ar, x: d.ref.x, y: d.ref.y, w: d.ref.w, h: d.ref.h, opacity: d.ref.opacity, over: d.ref.over, on: d.ref.on, locked: !!d.ref.locked, keep: d.ref.keep !== false, snap: d.ref.snap !== false } })); },
    is: f => /^svgz?$/.test(Visor.ext(f.name)) || f.type === 'image/svg+xml',
    async clean(file) {
      const r = await readSvg(file), p = parse(r.text);
      if (p.err) throw new Error('no es un SVG válido (' + p.err.msg + ')');
      const done = await applyClean(p.doc, { td: true, meta: true, comments: true, pis: true, editor: true, data: true, paths: true, script: true, embedded: true });
      if (!done.length) return { skip: true, removed: [] };
      let text = ser(p.doc, r.text); if (parse(text).err) throw new Error('el resultado no es un SVG válido');
      let bytes = new TextEncoder().encode(fixDecl(text));
      if (r.gz) bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
      return { bytes, removed: done.map(x => 'Quitado: ' + x) };
    },
  };
})();
