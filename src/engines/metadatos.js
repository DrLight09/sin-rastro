
'use strict';

/* ============================== utilidades ============================== */
const $ = (s, r = document) => r.querySelector(s);
const TD = new TextDecoder('utf-8'), TE = new TextEncoder();
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const unxml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const cleanText = s => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '');
const nl = s => s.replace(/\r\n?/g, '\n');
const trunc = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const extOf = name => (/\.([^.]+)$/.exec(name) || [, ''])[1].toLowerCase();
class NeedPassword extends Error {
  constructor(wrong) { super(wrong ? 'Contraseña incorrecta' : 'Falta la contraseña'); this.needPassword = true; this.wrong = !!wrong; }
}

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const byteLen = b => (b.size != null ? b.size : b.length);
function fmtSize(n) {
  if (n < 1024) return n + ' B';
  const u = ['KB', 'MB', 'GB']; let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < 2);
  return n.toLocaleString('es-CO', { maximumFractionDigits: 1 }) + ' ' + u[i];
}
function bytesToBin(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return s;
}
function binToBytes(s) {
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

/* fechas: el formulario usa "AAAA-MM-DDTHH:MM:SS" */
function normDT(v) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(v || '');
  return m ? `${m[1]}T${m[2]}:${m[3]}:${m[4] || '00'}` : '';
}
function toInputDate(s) {
  s = (s || '').trim();
  if (!s) return '';
  let m = /^(\d{4}-\d{2}-\d{2})$/.exec(s);
  if (m) return m[1] + 'T00:00:00';
  m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:[.,]\d+)?(Z|[+-]\d{2}(?::?\d{2})?)?$/i.exec(s);
  if (!m) return '';
  if (m[5] && m[5].toUpperCase() !== 'Z') {
    const d = new Date(s.replace(' ', 'T').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
    return isNaN(d) ? '' : d.toISOString().slice(0, 19);
  }
  return `${m[1]}T${m[2]}:${m[3]}:${m[4] || '00'}`;
}

/* XML */
function parseXml(str) {
  const d = new DOMParser().parseFromString(str.replace(/^﻿/, ''), 'application/xml');
  if (d.getElementsByTagName('parsererror').length) throw new Error('Una parte interna del archivo no es XML válido.');
  return d;
}
function xmlOut(d, standalone = true) {
  const body = new XMLSerializer().serializeToString(d).replace(/^<\?xml[^>]*\?>\s*/, '');
  return `<?xml version="1.0" encoding="UTF-8"${standalone ? ' standalone="yes"' : ''}?>\n` + body;
}
const kidsOf = (el, ns, local) => Array.from(el.children).filter(c => c.namespaceURI === ns && c.localName === local);
function setKid(doc, parent, ns, qname, value) {
  const local = qname.includes(':') ? qname.split(':')[1] : qname;
  let el = kidsOf(parent, ns, local)[0];
  if (value === '' || value == null) { if (el) el.remove(); return null; }
  if (!el) { el = doc.createElementNS(ns, qname); parent.appendChild(el); }
  el.textContent = value;
  return el;
}
const NOCF = { createFolders: false };

/* ============================== Office Open XML ============================== */
const OX = {
  cp: 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties',
  dc: 'http://purl.org/dc/elements/1.1/',
  dcterms: 'http://purl.org/dc/terms/',
  xsi: 'http://www.w3.org/2001/XMLSchema-instance',
  ep: 'http://schemas.openxmlformats.org/officeDocument/2006/extended-properties',
  cu: 'http://schemas.openxmlformats.org/officeDocument/2006/custom-properties',
};
const OX_CORE = [
  { id: 'title', ns: 'dc', q: 'dc:title', label: 'Título', group: 'Contenido' },
  { id: 'subject', ns: 'dc', q: 'dc:subject', label: 'Asunto', group: 'Contenido' },
  { id: 'keywords', ns: 'cp', q: 'cp:keywords', label: 'Palabras clave', group: 'Contenido' },
  { id: 'category', ns: 'cp', q: 'cp:category', label: 'Categoría', group: 'Contenido' },
  { id: 'contentStatus', ns: 'cp', q: 'cp:contentStatus', label: 'Estado', group: 'Contenido' },
  { id: 'description', ns: 'dc', q: 'dc:description', label: 'Comentarios', group: 'Contenido', long: true },
  { id: 'creator', ns: 'dc', q: 'dc:creator', label: 'Autor', group: 'Autoría' },
  { id: 'lastModifiedBy', ns: 'cp', q: 'cp:lastModifiedBy', label: 'Modificado por', group: 'Autoría' },
  { id: 'created', ns: 'dcterms', q: 'dcterms:created', label: 'Fecha de creación', group: 'Fechas y revisión', type: 'date', help: 'Hora UTC, tal como la guarda Office.' },
  { id: 'modified', ns: 'dcterms', q: 'dcterms:modified', label: 'Última modificación', group: 'Fechas y revisión', type: 'date' },
  { id: 'revision', ns: 'cp', q: 'cp:revision', label: 'Nº de revisión', group: 'Fechas y revisión', type: 'number' },
  { id: 'lastPrinted', ns: 'cp', q: 'cp:lastPrinted', label: 'Última impresión', group: 'Fechas y revisión', type: 'date' },
];
const OX_APP = [
  { id: 'company', ns: 'ep', q: 'Company', label: 'Organización', group: 'Autoría' },
  { id: 'manager', ns: 'ep', q: 'Manager', label: 'Responsable', group: 'Autoría' },
  { id: 'application', ns: 'ep', q: 'Application', label: 'Aplicación', group: 'Programa' },
  { id: 'appVersion', ns: 'ep', q: 'AppVersion', label: 'Versión de la aplicación', group: 'Programa' },
  { id: 'template', ns: 'ep', q: 'Template', label: 'Plantilla', group: 'Programa' },
  { id: 'hyperlinkBase', ns: 'ep', q: 'HyperlinkBase', label: 'Base de hipervínculos', group: 'Programa' },
];
const OX_STATS = [['Páginas', 'Pages'], ['Palabras', 'Words'], ['Caracteres', 'Characters'], ['Líneas', 'Lines'], ['Párrafos', 'Paragraphs'], ['Diapositivas', 'Slides'], ['Notas', 'Notes'], ['Diapositivas ocultas', 'HiddenSlides']];

/* Dónde guardan los nombres de quienes comentan o corrigen */
const AUTHOR_RULES = [
  { test: /^word\/[^/]+\.xml$/, attrs: ['w:author', 'w15:author', 'w:initials', 'w15:userId'] },
  { test: /^xl\/persons\/[^/]+\.xml$/, attrs: ['displayName', 'userId'] },
  { test: /^xl\/revisions\/[^/]+\.xml$/, attrs: ['userName'] },
  { test: /^xl\/revisions\/userNames[^/]*\.xml$/, attrs: ['name'] },
  { test: /^xl\/comments[^/]*\.xml$/, tags: ['author'] },
  { test: /^ppt\/commentAuthors\.xml$/, attrs: ['name', 'initials'] },
  { test: /^ppt\/authors\.xml$/, attrs: ['name', 'initials', 'userId'] },
];
async function scanAuthors(zip, apply) {
  const names = new Set();
  for (const f of zip.filter(p => AUTHOR_RULES.some(r => r.test.test(p)))) {
    const orig = await f.async('string');
    let s = orig;
    for (const r of AUTHOR_RULES) {
      if (!r.test.test(f.name)) continue;
      for (const a of r.attrs || []) {
        const initials = /initials/i.test(a), ident = /userId/i.test(a);
        s = s.replace(new RegExp('(\\s' + reEsc(a) + ')="([^"]*)"', 'g'), (m, pre, val) => {
          if (!initials && !ident && val) names.add(unxml(val));
          return pre + '="' + (initials ? 'A' : 'Autor') + '"';
        });
      }
      for (const t of r.tags || []) {
        s = s.replace(new RegExp('(<' + reEsc(t) + '(?:\\s[^>]*)?>)([^<]*)(</' + reEsc(t) + '>)', 'g'), (m, o, val, c) => {
          if (val) names.add(unxml(val));
          return o + 'Autor' + c;
        });
      }
    }
    if (apply && s !== orig) zip.file(f.name, s, NOCF);
  }
  names.delete('Autor');
  return names;
}
const listNames = set => { const a = [...set]; return a.slice(0, 6).join(', ') + (a.length > 6 ? ` y ${a.length - 6} más` : ''); };

/* ============================== rastros de origen ============================== */
/* Pistas con las que alguien podría deducir que un archivo lo creó un programa o una IA
   y no una persona tecleando en Word. Todo se calcula aquí, en el navegador.
   Son indicios, no pruebas: un archivo normal también puede tener alguno. */
const AI_NAMES = /chat\s?gpt|openai|\bgpt-?(?:3|4|5)\S*|\bclaude\b|anthropic|\bgemini\b|copilot|perplexity|mistral|\bllama\b|deepseek|\bgrok\b|midjourney|dall[-·\s]?e|firefly|stable[\s-]?diffusion|ideogram|\bqwen\b|\bkimi\b/i;
const GEN_LIBS = /python-docx|python-pptx|openpyxl|xlsxwriter|pptxgenjs|exceljs|officegen|docx4j|apache poi|aspose|pandoc|docxtemplater|\bun-named\b|steve canny|reportlab|weasyprint|\bfpdf|pdfkit|pdf-lib|pdfmake|jspdf|wkhtmltopdf|skia\/pdf|puppeteer|\bodfpy\b/i;
const sum = a => a.reduce((n, x) => n + x, 0);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function fingerprintFindings(items) {
  const F = [];
  for (const it of items) {
    const v = String(it.value || '').trim();
    if (!v) continue;
    const ai = AI_NAMES.exec(v);
    const gen = ai ? null : GEN_LIBS.exec(v);
    const n0 = F.length;
    if (ai) F.push({ level: 'flag', title: `«${it.label}» menciona a una IA: ${trunc(v, 90)}`,
      text: `Aparece «${ai[0]}». Si es un nombre propio o una empresa que no tiene que ver con IA, ignóralo; si no, cámbialo o bórralo.`,
      todo: 'Borra o cambia ese texto en el campo indicado. Cuando lo hagas, este aviso se actualiza solo.' });
    else if (gen) F.push({ level: 'flag', title: `«${it.label}» delata un generador automático: ${trunc(v, 90)}`,
      text: `«${gen[0]}» es una herramienta que crea archivos por código. Es lo que usan los chatbots cuando te «generan» un Word, un Excel, un PowerPoint o un PDF. Cámbialo o bórralo.`,
      todo: 'Borra o cambia ese texto en el campo indicado. Cuando lo hagas, este aviso se actualiza solo.' });
    for (let k = n0; k < F.length; k++) { if (it.field) F[k].field = it.field; if (it.fix) F[k].fix = it.fix; }
  }
  return F;
}

/* ---- fechas internas: ¿cuadran entre sí? ---- */
const fmtSpan = min => {
  if (min < 1) return 'menos de 1 minuto';
  if (min < 60) return `${min} min`;
  if (min < 2880) return `${Math.floor(min / 60)} h ${min % 60} min`;
  return `${Math.round(min / 1440)} días`;
};
const nonMinute = s => { const m = /T\d{2}:\d{2}:(\d{2})(\.\d+)?/.exec(s || ''); return !!m && (m[1] !== '00' || (!!m[2] && Number('0' + m[2]) !== 0)); };
function dateFindings(raw, ttNum, rev, checkSeconds) {
  const F = [];
  const c = Date.parse(raw.created || ''), m = Date.parse(raw.modified || '');
  if (!isNaN(c) && !isNaN(m)) {
    const span = Math.round((m - c) / 60000);
    if (span < 0) F.push({ level: 'flag', title: 'La última modificación es anterior a la creación', text: 'En un archivo normal es imposible: alguien o algo tocó las fechas.', field: 'modified', todo: 'Corrige la fecha de última modificación para que sea posterior a la de creación.' });
    else if (ttNum != null && ttNum > span + 1) F.push({ level: 'flag', title: `Tiempo de edición imposible: ${fmtSpan(ttNum)} de edición, pero el archivo solo existe desde hace ${fmtSpan(span)}`,
      text: 'El tiempo que un archivo estuvo abierto no puede superar el que pasó entre su creación y su último guardado. Quien compare las dos cosas lo notará. Ajusta las fechas o el tiempo.', field: 'totalTime', todo: 'Cambia el «Tiempo total de edición» o las fechas de creación y modificación hasta que el aviso desaparezca.' });
    else if (m === c && (rev === '' || Number(rev) <= 1)) F.push({ level: 'hint', title: 'Creado y guardado en el mismo instante (revisión 1)',
      text: 'Un archivo en el que alguien trabajó va acumulando guardados: la modificación suele ser posterior a la creación. Que coincidan al segundo es típico de un archivo generado de una sola vez por un programa.', field: 'modified', todo: 'Es solo un indicio. Revisa que las dos fechas sean las reales en los campos indicados.' });
  }
  if (checkSeconds && (nonMinute(raw.created) || nonMinute(raw.modified)))
    F.push({ level: 'hint', title: 'Las fechas internas traen segundos o milisegundos',
      text: 'Word guarda estas fechas al minuto exacto (terminan en «:00Z»). Con segundos o milisegundos suelen venir de otro programa o de código.',
      sample: [raw.created, raw.modified].filter(Boolean).join('  ·  '), field: 'created', todo: 'Revisa las fechas de creación y última modificación en los campos indicados: es el único sitio de la página donde se pueden cambiar.' });
  return F;
}

/* ---- enlaces con rastros de seguimiento (utm_source=chatgpt.com…) ---- */
function stripUtm(u) {
  const m = /^([^?#]*)(?:\?([^#]*))?(#.*)?$/.exec(u);
  if (!m || m[2] == null) return u;
  const keep = m[2].split('&').filter(p => p && !/^utm_/i.test(p));
  return m[1] + (keep.length ? '?' + keep.join('&') : '') + (m[3] || '');
}
const hasUtm = u => /[?&]utm_[a-z_]+=/i.test(u);
const AI_UTM = /[?&]utm_source=[^&#]*(?:chat\s?gpt|openai|claude|anthropic|gemini|copilot|perplexity|grok|deepseek|mistral)/i;
async function scanLinks(zip) {
  const out = [];
  for (const f of zip.filter(p => /\.rels$/.test(p))) {
    const s = await f.async('string');
    for (const m of s.matchAll(/<Relationship\b[^>]*>/g)) {
      if (!/TargetMode="External"/i.test(m[0])) continue;
      const t = /Target="([^"]*)"/.exec(m[0]);
      if (t) out.push(unxml(t[1]));
    }
  }
  return out;
}
const escAttr = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
async function cleanUtm(zip) {
  const map = new Map();
  for (const f of zip.filter(p => /\.rels$/.test(p))) {
    const s = await f.async('string');
    const out = s.replace(/<Relationship\b[^>]*>/g, tag => {
      if (!/TargetMode="External"/i.test(tag)) return tag;
      return tag.replace(/Target="([^"]*)"/, (m, v) => {
        const url = unxml(v), clean = stripUtm(url);
        if (clean === url) return m;
        map.set(escAttr(url), escAttr(clean)); map.set(v, escAttr(clean));
        return 'Target="' + escAttr(clean) + '"';
      });
    });
    if (out !== s) zip.file(f.name, out, NOCF);
  }
  if (!map.size) return;
  /* el mismo enlace también aparece como campo HYPERLINK y como texto visible */
  for (const f of zip.filter(p => /^(?:word|ppt|xl)\/.*\.xml$/.test(p))) {
    const s = await f.async('string');
    let out = s;
    for (const [from, to] of map) if (out.includes(from)) out = out.split(from).join(to);
    if (out !== s) zip.file(f.name, out, NOCF);
  }
}

/* ---- fechas internas del ZIP (Word las deja en 1980-01-01; otros programas ponen la hora real) ---- */
function zipDates(zip) { const m = {}; zip.forEach((p, f) => { m[p] = f.date; }); return m; }
function restoreDates(zip, m) {
  /* Cada parte que reescribimos conserva la fecha interna que tenía; si no, la app dejaría
     partes con la fecha de «hoy» al lado de otras antiguas y eso delata que se retocó el archivo. */
  const ts = Object.values(m).filter(Boolean).map(d => d.getTime());
  const fb = new Date(ts.length ? Math.max(...ts) : Date.UTC(1980, 0, 1));
  zip.forEach((p, f) => { f.date = m[p] || fb; });
}
function zipFacts(zip) {
  const names = Object.keys(zip.files);
  const files = names.filter(n => !zip.files[n].dir);
  const dates = files.map(n => zip.files[n].date).filter(d => d instanceof Date && !isNaN(d));
  const is1980 = d => d.getUTCFullYear() === 1980 && d.getUTCMonth() === 0 && d.getUTCDate() === 1;
  const stamp = d => d.toISOString().slice(0, 16).replace('T', ' ');
  const t = dates.map(d => d.getTime());
  return {
    first: names[0] || '', dirs: names.length - files.length, n: files.length,
    n1980: dates.filter(is1980).length, total: dates.length, distinct: new Set(t).size,
    min: t.length ? stamp(new Date(Math.min(...t))) : '', max: t.length ? stamp(new Date(Math.max(...t))) : '',
  };
}

/* ---- caracteres invisibles en el texto ---- */
const INV_SAFE_SRC = '[\\u200B\\u2060\\uFEFF\\u00AD\\u180E\\u2061-\\u2064\\u202F\\u{E0000}-\\u{E007F}]';
const INV_KEEP_SRC = '[\\u200C\\u200D\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069]';
const reSafe = () => new RegExp(INV_SAFE_SRC, 'gu'), reKeep = () => new RegExp(INV_KEEP_SRC, 'gu');
const RE_SAFE_1 = new RegExp('^' + INV_SAFE_SRC + '$', 'u'), RE_KEEP_1 = new RegExp('^' + INV_KEEP_SRC + '$', 'u');
const INV_PART = /^(?:word\/(?:document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml|ppt\/(?:slides|notesSlides)\/[^/]+\.xml|xl\/sharedStrings\.xml)$/;
const TEXT_EL = /(<(w:t|w:delText|a:t|t)(?:\s[^>]*)?>)([^<]*)(<\/\2>)/g;
const INV_NAMES = {
  '200B': 'espacio de ancho cero', '2060': 'unión de palabras de ancho cero', 'FEFF': 'marca BOM / espacio de ancho cero', '00AD': 'guion blando',
  '180E': 'separador vocálico mongol', '2061': 'operador invisible', '2062': 'operador invisible', '2063': 'operador invisible', '2064': 'operador invisible',
  '202F': 'espacio fino sin salto', '200C': 'no-unión de ancho cero', '200D': 'unión de ancho cero (emojis)', '200E': 'marca izquierda-a-derecha', '200F': 'marca derecha-a-izquierda',
};
const cpHex = ch => ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
function invName(hex) {
  const n = parseInt(hex, 16);
  if (INV_NAMES[hex]) return INV_NAMES[hex];
  if (n >= 0xE0000) return 'carácter de etiqueta oculto';
  if (n >= 0x202A && n <= 0x2069) return 'control de dirección del texto';
  return 'carácter invisible';
}
const decodeRefs = t => t.replace(/&#(?:x([0-9a-fA-F]{1,6})|(\d{1,7}));/g, (m, hx, dc) => {
  const cp = hx ? parseInt(hx, 16) : parseInt(dc, 10);
  if (!(cp <= 0x10FFFF)) return m;
  const ch = String.fromCodePoint(cp);
  return RE_SAFE_1.test(ch) || RE_KEEP_1.test(ch) ? ch : m;
});
async function scanInvisible(zip) {
  const safe = {}, keep = {}, samples = [];
  for (const f of zip.filter(p => INV_PART.test(p))) {
    const s = await f.async('string');
    for (const m of s.matchAll(TEXT_EL)) {
      const t = decodeRefs(m[3]);
      const rs = t.match(reSafe()), rk = t.match(reKeep());
      if (rs) {
        for (const c of rs) safe[cpHex(c)] = (safe[cpHex(c)] || 0) + 1;
        if (samples.length < 3) {
          const x = reSafe().exec(t), i = x.index;
          samples.push('…' + t.slice(Math.max(0, i - 18), i) + '⟦U+' + cpHex(x[0]) + '⟧' + t.slice(i + x[0].length, i + x[0].length + 18) + '…');
        }
      }
      if (rk) for (const c of rk) keep[cpHex(c)] = (keep[cpHex(c)] || 0) + 1;
    }
  }
  return { safe, keep, samples };
}
async function cleanInvisible(zip) {
  for (const f of zip.filter(p => INV_PART.test(p))) {
    const s = await f.async('string');
    const out = s.replace(TEXT_EL, (m, open, tag, text, close) => {
      const dec = decodeRefs(text);
      const clean = dec.replace(reSafe(), c => (c === '\u202F' ? ' ' : ''));
      if (clean === dec) return m;
      if (tag !== 'a:t' && !/xml:space=/.test(open) && /^\s|\s$/.test(clean)) open = open.replace(/>$/, ' xml:space="preserve">');
      return open + clean + close;
    });
    if (out !== s) zip.file(f.name, out, NOCF);
  }
}

/* ---- identificadores de sesión de edición de Word (rsid) ---- */
async function scanRsid(zip) {
  const r = { sessions: 0, attrs: 0, root: '', docId: '' };
  const sf = zip.file('word/settings.xml');
  if (sf) {
    const s = await sf.async('string');
    r.sessions = (s.match(/<w:rsid\s/g) || []).length;
    const a = /<w:rsidRoot\s[^>]*?val="([0-9A-Fa-f]+)"/.exec(s); r.root = a ? a[1] : '';
    const b = /<w1[45]:docId\s[^>]*?val="([^"]+)"/.exec(s); r.docId = b ? b[1] : '';
  }
  const df = zip.file('word/document.xml');
  if (df) r.attrs = ((await df.async('string')).match(/\sw:rsid[A-Za-z]*="[0-9A-Fa-f]{8}"/g) || []).length;
  return r;
}
async function cleanRsid(zip) {
  for (const f of zip.filter(p => /^word\/[^/]+\.xml$/.test(p))) {
    const s = await f.async('string');
    const out = s
      .replace(/<w:rsids>[\s\S]*?<\/w:rsids>/g, '')
      .replace(/<w:rsid\b[^>]*\/>/g, '')
      .replace(/<w1[45]:docId\b[^>]*\/>/g, '')
      .replace(/\sw:rsid[A-Za-z]*="[0-9A-Fa-f]{8}"/g, '');
    if (out !== s) zip.file(f.name, out, NOCF);
  }
}

/* ---- cambios con control, texto borrado, comentarios, texto oculto y restos de Markdown (Word) ---- */
async function scanWordBody(zip) {
  const f = zip.file('word/document.xml');
  if (!f) return null;
  const s = await f.async('string');
  const r = { ins: (s.match(/<w:ins\s/g) || []).length, del: (s.match(/<w:del\s/g) || []).length, delText: '', vanish: 0, comments: 0, words: 0, hid: scanHiddenRuns(s), md: { bold: 0, head: 0, code: 0 } };
  for (const m of s.matchAll(/<w:delText(?:\s[^>]*)?>([^<]*)</g)) { r.delText += m[1] + ' '; if (r.delText.length > 300) break; }
  r.vanish = (s.match(/<w:vanish\b[^>]*\/>/g) || []).filter(x => !/w:val="(?:0|false|off)"/.test(x)).length;
  const cf = zip.file('word/comments.xml');
  if (cf) r.comments = ((await cf.async('string')).match(/<w:comment\s/g) || []).length;
  for (const p of s.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []) {
    let text = '';
    for (const m of p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)</g)) text += m[1];
    r.words += text.trim() ? text.trim().split(/\s+/).length : 0;
    if (/\*\*[^*\s][^*]*\*\*/.test(text)) r.md.bold++;
    if (/^\s{0,3}#{1,6}\s+\S/.test(text)) r.md.head++;
    if (/```/.test(text) || /(^|\s)`[^`\s][^`]*`/.test(text)) r.md.code++;
  }
  return r;
}

/* ---- texto «disfrazado»: letra diminuta o en blanco (técnica de las instrucciones ocultas para IA) ---- */
function scanHiddenRuns(s) {
  const white = [], tiny = [];
  for (const run of s.match(/<w:r[ >][\s\S]*?<\/w:r>/g) || []) {
    let text = '';
    for (const m of run.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)</g)) text += m[1];
    if (!text.trim()) continue;
    const rp = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(run);
    if (!rp || /<w:vanish\b/.test(rp[1])) continue;
    const p = rp[1];
    const sz = /<w:sz\s[^>]*w:val="(\d+)"/.exec(p);
    if (sz && Number(sz[1]) <= 4) { tiny.push(text); continue; }
    const isWhite = /<w:color\s[^>]*w:val="(?:FFFFFF|ffffff)"/.test(p) || /<w:color\s[^>]*w:themeColor="background1"/.test(p);
    const shaded = /<w:shd\s[^>]*w:fill="(?!auto|FFFFFF|ffffff)[0-9A-Fa-f]{6}"/.test(p) || /<w:highlight\s/.test(p);
    if (isWhite && !shaded) white.push(text);
  }
  return { white, tiny };
}

/* ---- rutas y nombres de tu equipo dentro de los enlaces ---- */
async function scanPaths(zip) {
  const out = [];
  for (const f of zip.filter(p => /\.rels$/.test(p))) {
    const s = await f.async('string');
    for (const m of s.matchAll(/<Relationship\b[^>]*>/g)) {
      if (!/TargetMode="External"/i.test(m[0])) continue;
      const t = /Target="([^"]*)"/.exec(m[0]);
      if (!t) continue;
      let dec = unxml(t[1]); try { dec = decodeURIComponent(dec); } catch (e) { /* se deja tal cual */ }
      if (!/^file:|^[A-Za-z]:[\\/]|^\\\\|^\/(?:Users|home)\//i.test(dec)) continue;
      const ty = /Type="[^"]*\/([A-Za-z]+)"/.exec(m[0]);
      const u = /(?:[\\/]Users[\\/]|[\\/]home[\\/])([^\\/]+)/i.exec(dec);
      out.push({ url: dec, type: ty ? ty[1] : '', user: u ? u[1] : '' });
    }
  }
  return out;
}

/* ---- valores de relleno o inventados en los campos ---- */
function suspiciousFindings(fields, raw) {
  const F = [];
  const GENERIC = /^(?:user|users|admin|administrator|author|autor|unknown|desconocido|usuario|john doe|jane doe|test|default|anonymous|anónimo|owner|propietario|your name|tu nombre|name|nombre|company|empresa)$/i;
  for (const f of fields.filter(x => x.group === 'Autoría')) {
    const v = String(f.value || '').trim();
    if (v && GENERIC.test(v)) F.push({ level: 'hint', title: `«${f.label}» tiene un valor de relleno: ${v}`,
      text: 'Valores como «Admin», «Author» o «User» delatan un archivo que no pasó por una cuenta real. También se ha documentado que las IA inventan nombres de autor o de empresa en estos campos.',
      todo: 'Escribe el nombre que corresponda o deja el campo vacío.' });
  }
  const now = Date.now();
  for (const [id, label] of [['created', 'creación'], ['modified', 'última modificación'], ['lastPrinted', 'última impresión']]) {
    const d = Date.parse(raw[id] || '');
    if (isNaN(d)) continue;
    if (d > now + 86400000) F.push({ level: 'flag', title: `La fecha de ${label} está en el futuro (${raw[id]})`, text: 'Ningún programa guarda fechas futuras: alguien o algo las escribió a mano.', field: id, todo: 'Corrige esa fecha en el campo indicado.' });
    else if (new Date(d).getUTCFullYear() < 1995) F.push({ level: 'hint', title: `La fecha de ${label} es anterior a 1995 (${raw[id]})`, text: 'Los formatos de Office actuales no existían entonces: es un valor de relleno.', field: id, todo: 'Corrige esa fecha en el campo indicado.' });
  }
  return F;
}

/* ---- Excel y PowerPoint: lo que no se ve al abrirlos ---- */
async function scanOfficeExtras(zip) {
  const F = [];
  const wb = zip.file('xl/workbook.xml');
  if (wb) {
    const s = await wb.async('string');
    const hid = [...s.matchAll(/<sheet\b[^>]*>/g)].map(m => m[0]).filter(x => /state="(?:hidden|veryHidden)"/.test(x)).map(x => (/name="([^"]*)"/.exec(x) || [0, ''])[1]);
    if (hid.length) F.push({ level: 'hint', title: `${plural(hid.length, 'hoja oculta', 'hojas ocultas')}: ${trunc(hid.map(unxml).join(', '), 100)}`,
      text: 'No se ven al abrir el libro, pero sus datos están dentro del archivo. En Excel: clic derecho en una pestaña → Mostrar.' });
  }
  const ext = Object.keys(zip.files).filter(n => /^xl\/externalLinks\/[^/]+\.xml$/.test(n));
  if (ext.length) F.push({ level: 'hint', title: `${plural(ext.length, 'vínculo a otro libro', 'vínculos a otros libros')}`, text: 'Guardan la ruta del archivo de origen, que puede incluir tu nombre de usuario y tus carpetas. En Excel: Datos → Editar vínculos → Romper vínculo.' });
  let hiddenSl = 0, notes = 0;
  for (const f of zip.filter(p => /^ppt\/slides\/slide\d+\.xml$/.test(p))) if (/<p:sld\b[^>]*\sshow="0"/.test(await f.async('string'))) hiddenSl++;
  for (const f of zip.filter(p => /^ppt\/notesSlides\/[^/]+\.xml$/.test(p))) {
    const txt = [...(await f.async('string')).matchAll(/<a:t>([^<]*)</g)].map(m => m[1]).join(' ').replace(/\d+/g, '').trim();
    if (txt) notes++;
  }
  if (hiddenSl) F.push({ level: 'hint', title: `${plural(hiddenSl, 'diapositiva oculta', 'diapositivas ocultas')}`, text: 'No aparece al presentar, pero su contenido viaja con el archivo.' });
  if (notes) F.push({ level: 'info', title: `${plural(notes, 'diapositiva tiene', 'diapositivas tienen')} notas del orador`, text: 'No se ven en la presentación, pero se envían con el archivo y pueden llevar guion, comentarios o fuentes.' });
  return F;
}

/* ---- WebP y GIF ---- */
const isWebp = u => u.length > 12 && u[0] === 0x52 && u[1] === 0x49 && u[2] === 0x46 && u[3] === 0x46 && u[8] === 0x57 && u[9] === 0x45 && u[10] === 0x42 && u[11] === 0x50;
const isGif = u => u.length > 13 && u[0] === 0x47 && u[1] === 0x49 && u[2] === 0x46 && u[3] === 0x38;
const concatBytes = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
function webpChunks(u8) {
  const out = [], dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let p = 12;
  while (p + 8 <= u8.length) {
    const type = String.fromCharCode(u8[p], u8[p + 1], u8[p + 2], u8[p + 3]);
    const len = dv.getUint32(p + 4, true);
    if (p + 8 + len > u8.length) break;
    const end = Math.min(p + 8 + len + (len & 1), u8.length);
    out.push({ type, start: p, end, ds: p + 8, len });
    p = end;
  }
  return out;
}
function webpStrip(u8, rm) {
  const parts = [u8.subarray(0, 12)];
  let flags = 0;
  if (rm.has('EXIF')) flags |= 0x08;
  if (rm.has('XMP ')) flags |= 0x04;
  for (const c of webpChunks(u8)) {
    if (rm.has(c.type)) continue;
    const chunk = u8.slice(c.start, c.end);
    if (c.type === 'VP8X') chunk[8] &= ~flags;
    parts.push(chunk);
  }
  const out = concatBytes(parts);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}
function gifBlocks(u8) {
  const out = [];
  if (u8.length < 14) return out;
  let p = 13;
  if (u8[10] & 0x80) p += 3 * (1 << ((u8[10] & 7) + 1));
  const skipSub = q => { while (q < u8.length && u8[q] !== 0) q += u8[q] + 1; return Math.min(q + 1, u8.length); };
  while (p < u8.length) {
    const b = u8[p];
    if (b === 0x3B) break;
    if (b === 0x21) {
      const label = u8[p + 1];
      let kind = 'other';
      if (label === 0xFE) kind = 'comment';
      if (label === 0xFF && String.fromCharCode(...u8.subarray(p + 3, p + 11)) === 'XMP Data') kind = 'xmp';
      const q = skipSub(p + 2);
      out.push({ kind, start: p, end: q, label });
      p = q;
    } else if (b === 0x2C) {
      const lp = u8[p + 9];
      let q = p + 10;
      if (lp & 0x80) q += 3 * (1 << ((lp & 7) + 1));
      p = skipSub(q + 1);
    } else break;
  }
  return out;
}
function gifStrip(u8, rm) {
  const parts = [];
  let cur = 0;
  for (const b of gifBlocks(u8)) {
    if (!rm.has(b.kind)) continue;
    parts.push(u8.subarray(cur, b.start)); cur = b.end;
  }
  parts.push(u8.subarray(cur));
  return concatBytes(parts);
}
function gifCommentText(u8, b) {
  let q = b.start + 2, t = '';
  while (q < b.end && u8[q] !== 0) { t += TD.decode(u8.subarray(q + 1, q + 1 + u8[q])); q += u8[q] + 1; }
  return t;
}
function exifRowsFromChunk(bytes) {
  const rows = []; let gps = false;
  try {
    const ex = piexif.load('Exif\0\0' + bytesToBin(bytes).replace(/^Exif\0\0/, ''));
    for (const ifd of ['0th', 'Exif', 'GPS']) {
      const tags = piexif.TAGS[ifd] || {};
      for (const t of Object.keys(ex[ifd] || {})) rows.push([(tags[t] && tags[t].name) || `${ifd} ${t}`, trunc(fmtExifVal(ex[ifd][t]), 200)]);
    }
    gps = Object.keys(ex.GPS || {}).length > 0;
  } catch (e) { /* EXIF ilegible: igual se puede quitar */ }
  return { rows, gps };
}
async function webpRead(u8) {
  const toggles = [], infoRows = [], notes = [];
  let blob = '', exd = null;
  const canEdit = webpChunks(u8).some(c => c.type === 'VP8X');
  for (const c of webpChunks(u8)) {
    const data = u8.subarray(c.ds, c.ds + c.len);
    if (c.type === 'EXIF') {
      exd = data;
      blob += bytesToBin(data.subarray(0, 200000)) + '\n';
      const x = exifRowsFromChunk(data);
      infoRows.push(...x.rows);
      toggles.push({ id: 'exif', label: 'Quitar el EXIF', detail: x.gps ? 'Incluye ubicación GPS.' : 'Puede incluir cámara, fecha y ubicación.', disables: JP.map(f => f.id) });
    } else if (c.type === 'XMP ') {
      const t = TD.decode(data);
      blob += t.slice(0, 200000) + '\n';
      infoRows.push(['XMP', trunc(t, 300)]);
      toggles.push({ id: 'xmp', label: 'Quitar el bloque XMP', detail: 'Metadatos extendidos (los guardan programas de edición y generadores de imágenes).' });
    }
  }
  notes.push({ level: 'info', text: canEdit ? 'En WebP puedes editar autor, descripción, fechas y datos de cámara (EXIF), y quitar los bloques incrustados.' : 'Este WebP es de formato simple (sin cabecera extendida): solo se pueden quitar datos, no editarlos.' });
  return { kind: 'Imagen WebP', fields: canEdit ? webpFields(exd) : [], toggles, infoRows, notes, internal: {}, findings: [...imageFindings(false, aiMarkers(blob), 'La imagen'), NO_CLEAN],
    limits: ['La imagen no se vuelve a comprimir.', 'Al quitar el EXIF también se pierde la orientación guardada ahí; si la foto se ve girada, rótala antes de quitarlo.'] };
}
async function webpWrite(u8, model, ch, tg) {
  const rm = new Set();
  if (tg.exif) rm.add('EXIF');
  if (tg.xmp) rm.add('XMP ');
  let out = webpStrip(u8, rm);
  if (!tg.exif && JP.some(f => f.id in ch)) out = webpSetExif(out, ch);
  return { bytes: out };
}
async function gifRead(u8) {
  const toggles = [], infoRows = [], notes = [];
  let blob = '';
  const cs = [];
  for (const b of gifBlocks(u8)) {
    if (b.kind === 'comment') { const t = gifCommentText(u8, b); cs.push(t); blob += t + '\n'; if (cs.length > 1) infoRows.push(['Comentario GIF', trunc(t, 300)]); }
    if (b.kind === 'xmp') { const t = bytesToBin(u8.subarray(b.start, Math.min(b.end, b.start + 200000))); blob += t + '\n'; infoRows.push(['XMP', trunc(t.replace(/[^\x20-\x7E]/g, ''), 300)]); }
  }
  if (cs.length) toggles.push({ id: 'comment', label: 'Quitar los comentarios del GIF', disables: ['comment'], detail: trunc(cs.join(' · '), 160) });
  if (gifBlocks(u8).some(b => b.kind === 'xmp')) toggles.push({ id: 'xmp', label: 'Quitar el bloque XMP', detail: 'Metadatos extendidos incrustados en el GIF.' });
  notes.push({ level: 'info', text: 'En GIF puedes editar el comentario y quitar los datos incrustados.' });
  return { kind: 'Imagen GIF', fields: [{ id: 'comment', label: 'Comentario', group: 'Contenido', long: true, value: cs[0] || '' }], toggles, infoRows, notes, internal: {}, findings: [...imageFindings(false, aiMarkers(blob), 'La imagen'), NO_CLEAN], limits: ['Los fotogramas y la animación no se tocan.'] };
}
async function gifWrite(u8, model, ch, tg) {
  const rm = new Set();
  if (tg.comment) rm.add('comment');
  if (tg.xmp) rm.add('xmp');
  let out = rm.size ? gifStrip(u8, rm) : u8;
  if ('comment' in ch && !tg.comment) out = gifSetComment(out, ch.comment);
  return { bytes: out };
}

/* ---- imágenes incrustadas: metadatos y credenciales de contenido (C2PA) ---- */
function aiMarkers(blob) {
  const out = [];
  const tests = [
    [/trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia|algorithmicMedia/i, 'tipo de fuente digital «creado por IA» (IPTC)'],
    [/openai|chatgpt|dall[-·\s]?e|gpt-?4o/i, 'menciona a OpenAI / ChatGPT / DALL·E'],
    [/midjourney/i, 'menciona a Midjourney'],
    [/stable[\s-]?diffusion|comfyui|automatic1111|Steps: \d+, Sampler/i, 'huellas de Stable Diffusion'],
    [/firefly/i, 'menciona a Adobe Firefly'],
    [/gemini|google ai/i, 'menciona a Google (Gemini)'],
    [/bing image creator|microsoft designer|copilot/i, 'menciona a Microsoft (Copilot / Designer)'],
    [/ideogram|leonardo\.ai|novelai/i, 'menciona a un generador de imágenes con IA'],
  ];
  for (const [re, label] of tests) if (re.test(blob)) out.push(label);
  return out;
}
function imageInfo(u8) {
  const r = { kind: '', items: [], ai: [], c2pa: false, removable: false };
  let blob = '';
  const grab = (a, b) => { blob += bytesToBin(u8.subarray(a, Math.min(b, a + 200000))) + '\n'; };
  if (u8[0] === 0xFF && u8[1] === 0xD8) {
    r.kind = 'JPEG';
    let segs; try { segs = jpegSegments(u8); } catch (e) { return r; }
    const has = {}; let sos = u8.length;
    for (const s of segs) {
      if (s.m === 0xDA) { sos = s.start; break; }
      const k = segKind(u8, s);
      if (k) { has[k] = 1; grab(s.start, s.end); }
    }
    if (has.c2pa) { r.c2pa = true; r.items.push('credenciales C2PA'); }
    if (has.xmp) r.items.push('XMP');
    if (has.iptc) r.items.push('IPTC');
    if (has.com) r.items.push('comentario');
    if (has.exif) {
      const ex = loadExif(bytesToBin(u8.subarray(0, sos)));
      const n = ex ? ['0th', 'Exif', 'GPS', '1st', 'Interop'].reduce((a, i) => a + Object.keys(ex[i] || {}).length, 0) - ((ex['0th'] || {})[274] ? 1 : 0) : 1;
      if (n > 0 || !ex) r.items.push('EXIF');
    }
  } else if (PNG_SIG.every((b, i) => u8[i] === b)) {
    r.kind = 'PNG';
    for (const c of pngChunks(u8)) {
      if (c.type === 'caBX') { r.c2pa = true; r.items.push('credenciales C2PA'); grab(c.start, c.end); }
      else if (['tEXt', 'zTXt', 'iTXt'].includes(c.type)) { r.items.push('texto incrustado'); grab(c.start, c.end); }
      else if (c.type === 'eXIf') r.items.push('EXIF');
      else if (c.type === 'tIME') r.items.push('fecha (tIME)');
    }
  } else if (isWebp(u8)) {
    r.kind = 'WebP';
    for (const c of webpChunks(u8)) {
      if (c.type === 'EXIF') { r.items.push('EXIF'); grab(c.ds, c.ds + c.len); }
      else if (c.type === 'XMP ') { r.items.push('XMP'); grab(c.ds, c.ds + c.len); }
    }
  } else if (isGif(u8)) {
    r.kind = 'GIF';
    for (const b of gifBlocks(u8)) {
      if (b.kind === 'comment') { r.items.push('comentario'); grab(b.start, b.end); }
      else if (b.kind === 'xmp') { r.items.push('XMP'); grab(b.start, b.end); }
    }
  } else return r;
  r.items = [...new Set(r.items)];
  r.removable = r.items.length > 0;
  r.ai = aiMarkers(blob);
  return r;
}
function cleanImageBytes(u8) {
  const info = imageInfo(u8);
  if (!info.removable) return null;
  if (info.kind === 'JPEG') {
    const ex = loadExif(bytesToBin(u8));
    const orient = ex && ex['0th'] ? ex['0th'][274] : null;
    let out = jpegStrip(u8, { exif: true, xmp: true, iptc: true, com: true, c2pa: true });
    if (orient && orient !== 1) {
      const dump = piexif.dump({ '0th': { 274: orient }, Exif: {}, GPS: {}, '1st': {}, Interop: {} });
      out = binToBytes(piexif.insert(dump, bytesToBin(out)));
    }
    return out;
  }
  if (info.kind === 'WebP') return webpStrip(u8, new Set(['EXIF', 'XMP ']));
  if (info.kind === 'GIF') return gifStrip(u8, new Set(['comment', 'xmp']));
  return pngStrip(u8, ['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME', 'caBX']);
}
const MEDIA_PART = /^(?:word|ppt|xl)\/media\/[^/]+$/i;
async function scanImages(zip) {
  const r = { n: 0, other: 0, removable: [], rows: [] };
  for (const f of zip.filter(p => MEDIA_PART.test(p))) {
    r.n++;
    const info = imageInfo(await f.async('uint8array'));
    if (!info.kind) { r.other++; continue; }
    if (info.removable) r.removable.push(f.name.split('/').pop());
    if (info.items.length || info.ai.length) r.rows.push({ name: f.name.split('/').pop(), ...info });
  }
  return r;
}
async function cleanMedia(zip) {
  for (const f of zip.filter(p => MEDIA_PART.test(p))) {
    const u = await f.async('uint8array');
    const out = cleanImageBytes(u);
    if (out) zip.file(f.name, out, NOCF);
  }
}
function imageFindings(c2pa, blobMarks, where) {
  const F = [];
  if (c2pa) F.push({ level: 'flag', title: `${where} trae «credenciales de contenido» (C2PA)`,
    text: 'Es un sello digital que generadores de imágenes como los de OpenAI o Adobe Firefly añaden para declarar que una IA creó o editó la imagen. Se puede quitar, pero algunas plataformas lo leen para etiquetar la imagen como generada por IA.', fix: 'c2pa' });
  if (blobMarks.length) F.push({ level: 'flag', title: `${where} menciona herramientas de IA en sus metadatos`, text: blobMarks.join('; ') + '.' });
  return F;
}

/* ---- lo que ningún limpiador de metadatos puede borrar ---- */
const NO_CLEAN = { level: 'info', title: 'Lo que ningún limpiador de metadatos puede quitar',
  text: 'Las marcas de agua invisibles dentro del texto o de los píxeles de una imagen (por ejemplo SynthID, de Google) y el propio estilo del texto, que los detectores de IA analizan sin mirar los metadatos. Esta página limpia lo que está escrito en el archivo, no cómo está escrito el contenido.' };

/* ---- análisis completo de un archivo de Office ---- */
async function ooxmlTraces(zip, I, d) {
  const { fields, raw, tt, hasApp, appApplication, custom, stats } = d;
  const F = [], T = [], rows = [], passed = [];
  const isWord = !!zip.file('word/document.xml');
  const rev = ((fields.find(f => f.id === 'revision') || {}).value || '').trim();
  const ttNum = tt === '' ? null : Number(tt);

  /* 1. firmas de generadores y nombres de IA en los campos y propiedades personalizadas */
  const items = fields.filter(f => f.type !== 'date' && f.type !== 'number').map(f => ({ label: f.label, value: f.value }))
    .concat(custom.map(p => ({ label: `Propiedad personalizada «${p.name}»`, value: `${p.name} ${p.value}`, fix: 'custom:' + p.name })));
  const fp = fingerprintFindings(items);
  fp.forEach(f => { if (!f.todo) f.todo = 'Cámbialo o bórralo en el campo indicado.'; });
  if (/^2013-12-23T23:15/.test(raw.created || '')) fp.push({ level: 'flag', title: 'La fecha de creación es la de la plantilla de python-docx (23 dic 2013)',
    text: 'Quien genera un Word con esa librería y no cambia la fecha deja exactamente este valor. Puedes cambiar la fecha de creación arriba.', field: 'created', todo: 'Cambia la fecha de creación por la fecha real en que hiciste el documento.' });
  if (fp.length) F.push(...fp); else passed.push('nombres de IA o de librerías de programación en los campos');
  const sus = suspiciousFindings(fields, raw);
  if (sus.length) F.push(...sus); else passed.push('valores de relleno o fechas imposibles');

  /* 2. ¿falta app.xml o viene vacío? */
  if (!hasApp) F.push({ level: 'hint', title: 'No tiene docProps/app.xml', text: 'Word, Excel y PowerPoint siempre escriben esa parte (programa, versión, tiempo de edición, estadísticas). Que falte es típico de archivos hechos con una librería.' });
  else if (!appApplication) F.push({ level: 'hint', title: 'El archivo no dice qué programa lo guardó', text: 'app.xml existe pero sin el campo «Aplicación». Word lo rellena siempre; muchos generadores lo dejan vacío.', field: 'application', todo: 'Es opcional. Puedes dejar el campo «Aplicación» como está o escribir el programa que realmente usaste.' });
  if (hasApp && (ttNum == null || ttNum === 0)) F.push({ level: 'hint', title: 'Tiempo de edición: 0 minutos (o sin registrar)',
    text: 'Un documento tecleado en Word acumula minutos de edición. Un 0 es típico de un archivo creado de golpe por un programa. Si lo cambias, el número tiene que cuadrar con las fechas.', field: 'totalTime', todo: 'Es opcional. Puedes dejarlo como está o escribir los minutos de trabajo reales; si lo cambias, no puede superar el tiempo entre creación y modificación.' });
  else if (ttNum != null) passed.push('tiempo de edición en cero');

  /* 3. coherencia de fechas */
  const df = dateFindings(raw, ttNum, rev, true);
  if (df.length) F.push(...df); else passed.push('fechas incoherentes');
  if (raw.created || raw.modified) rows.push(['Fechas internas sin redondear', [raw.created, raw.modified].filter(Boolean).join('  ·  ')]);

  /* 4. el «empaquetado» ZIP */
  const z = zipFacts(zip);
  const odd = [];
  if (z.first && z.first !== '[Content_Types].xml') odd.push('la primera entrada no es [Content_Types].xml (Word la pone siempre primero)');
  if (z.dirs) odd.push(`incluye ${plural(z.dirs, 'entrada de carpeta', 'entradas de carpeta')} (Word no las crea)`);
  if (z.total && z.n1980 === 0) odd.push(z.distinct === 1 ? `todas las partes tienen la misma fecha y hora (${z.min}); Word las guarda con 1980-01-01` : 'las partes tienen fechas reales; Word las guarda con 1980-01-01');
  else if (z.total && z.n1980 < z.total) odd.push('mezcla partes con fecha 1980-01-01 y otras con fecha real: lo reabrió o lo retocó otra herramienta');
  if (zip.file('word/stylesWithEffects.xml')) odd.push('trae «stylesWithEffects.xml», una parte de Word 2010 que la plantilla de python-docx todavía incluye');
  if (odd.length) F.push({ level: 'hint', title: 'El empaquetado interno no se parece al de Word', text: odd.join('. ') + '.', todo: 'Esto no se puede cambiar desde esta página: depende de cómo se guardó el archivo. Es un indicio débil.' });
  else passed.push('empaquetado distinto al de Word');
  if (z.total) rows.push(['Fechas internas del ZIP', z.min === z.max ? z.min : `${z.min} → ${z.max}`]);
  const notable = Object.keys(zip.files).filter(n => !zip.files[n].dir && /^(?:customXml\/|word\/(?:people|vbaProject|printerSettings|embeddings\/|fonts\/|glossary\/)|ppt\/(?:embeddings|printerSettings)|xl\/(?:embeddings|printerSettings)|docProps\/(?:custom|thumbnail))/.test(n));
  if (notable.length) rows.push(['Partes internas poco comunes', trunc(notable.join(', '), 240)]);

  if (isWord) {
    /* 5. rsid: claves de sesiones de edición */
    const rs = await scanRsid(zip);
    if (rs.sessions || rs.attrs || rs.docId) {
      F.push({ level: 'info', title: `Guarda ${plural(rs.sessions, 'sesión de edición', 'sesiones de edición')} (rsid)`,
        text: 'Word etiqueta cada sesión con una clave. Si copias texto de otro documento, trae sus claves; así se puede demostrar que dos archivos comparten origen. Y los archivos hechos por código no suelen tenerlas.', fix: 'rsid' });
      T.push({ id: 'rsid', label: 'Quitar los identificadores de sesiones de edición (rsid) y el ID del documento', detail: `${plural(rs.sessions, 'sesión', 'sesiones')}${rs.root ? ' · rsidRoot ' + rs.root : ''}${rs.docId ? ' · ID ' + rs.docId : ''}` });
      if (rs.root) rows.push(['rsidRoot (sesión que creó el documento)', rs.root]);
      if (rs.docId) rows.push(['ID único del documento (docId)', rs.docId]);
    } else F.push({ level: 'hint', title: 'No tiene identificadores de sesión de edición (rsid)', text: 'Word los añade en cada sesión de trabajo. Su ausencia total es típica de un archivo creado por código, no tecleado en Word.', todo: 'Esto no se puede cambiar desde esta página. Es un indicio débil; no hace falta que hagas nada.' });

    /* 6. cambios con control, texto borrado, comentarios, texto oculto, restos de Markdown */
    const wb = await scanWordBody(zip);
    if (wb) {
      if (wb.delText.trim()) F.push({ level: 'flag', title: 'Hay texto «borrado» que sigue dentro del archivo', text: 'Con el control de cambios activo, lo que borraste sigue guardado y cualquiera puede recuperarlo. Para quitarlo de verdad, en Word usa «Aceptar todos los cambios» (esta página no toca el contenido).', sample: trunc(wb.delText.trim(), 160) });
      else if (wb.ins || wb.del) F.push({ level: 'hint', title: `Tiene ${plural(wb.ins + wb.del, 'cambio con control', 'cambios con control')}`, text: 'Cada cambio guarda quién lo hizo y cuándo. Aquí solo se anonimiza el nombre.' });
      if (wb.comments) F.push({ level: 'info', title: `Tiene ${plural(wb.comments, 'comentario', 'comentarios')}`, text: 'Los comentarios guardan autor y fecha. Aquí solo se anonimiza el nombre.' });
      if (wb.vanish) F.push({ level: 'hint', title: `Tiene ${plural(wb.vanish, 'fragmento de texto oculto', 'fragmentos de texto oculto')}`, text: 'No se ve al leer el documento, pero está dentro. Para verlo en Word: Archivo → Opciones → Pantalla → «Texto oculto».' });
      const hid = wb.hid;
      if (hid.tiny.length) F.push({ level: 'flag', title: `${plural(hid.tiny.length, 'fragmento de texto casi invisible', 'fragmentos de texto casi invisibles')} (letra de 1–2 pt)`,
        text: 'Es una letra tan pequeña que no se lee. Es la técnica de las «instrucciones ocultas» para IA y también un resto frecuente de pegados. Para encontrarlo en Word: Ctrl+A y mira el tamaño de fuente; bórralo a mano.', sample: trunc(hid.tiny.join(' '), 150) });
      if (hid.white.length) F.push({ level: 'hint', title: `${plural(hid.white.length, 'fragmento de texto', 'fragmentos de texto')} en color blanco`,
        text: 'Sobre fondo blanco no se ve, aunque está en el archivo. Puede ser una instrucción oculta para IA o simple formato (si el fondo es oscuro, ignóralo). Para encontrarlo en Word: Ctrl+A y cambia el color de fuente a «Automático».', sample: trunc(hid.white.join(' '), 150) });
      if (!hid.tiny.length && !hid.white.length) passed.push('texto en blanco o de letra diminuta');
      if (stats && stats.Words !== undefined && stats.Words !== '' && wb.words >= 30) {
        const decl = Number(stats.Words);
        if (decl === 0 || Math.abs(decl - wb.words) / wb.words > 0.35) F.push({ level: 'hint', title: `El archivo declara ${decl} palabras y el texto tiene unas ${wb.words}`,
          text: 'Word actualiza ese contador cada vez que guarda. Un valor en 0, o muy distinto del real, suele indicar que el texto se escribió o se cambió por código después de crear el archivo.' });
      }
      const md = wb.md, mdTotal = md.bold + md.head + md.code;
      if (mdTotal) F.push({ level: 'hint', title: 'El texto conserva restos de formato Markdown',
        text: `${md.bold ? plural(md.bold, 'párrafo con **negritas** escritas con asteriscos', 'párrafos con **negritas** escritas con asteriscos') : ''}${md.bold && (md.head || md.code) ? '; ' : ''}${md.head ? plural(md.head, 'título con «#»', 'títulos con «#»') : ''}${md.head && md.code ? '; ' : ''}${md.code ? plural(md.code, 'párrafo con `código`', 'párrafos con `código`') : ''}. Es lo que queda al pegar una respuesta de un chatbot. Es parte del texto, así que hay que corregirlo a mano en Word.` });
      else passed.push('restos de Markdown');
    }
  }

  /* 6b. rutas del equipo, hojas y diapositivas ocultas */
  const paths = await scanPaths(zip);
  if (paths.length) {
    const users = [...new Set(paths.map(p => p.user).filter(Boolean))];
    F.push({ level: users.length ? 'flag' : 'hint', title: `${plural(paths.length, 'enlace apunta', 'enlaces apuntan')} a archivos de tu equipo${users.length ? ' (usuario «' + users.join('», «') + '»)' : ''}`,
      text: 'Plantillas, imágenes vinculadas u otros libros guardan su ruta completa, y esa ruta suele incluir tu nombre de usuario. Aquí solo se muestra; se corrige en Word o Excel quitando el vínculo.', sample: trunc(paths[0].url, 150) });
  } else passed.push('rutas de archivos de tu equipo');
  F.push(...await scanOfficeExtras(zip));

  /* 7. enlaces con rastros */
  const links = await scanLinks(zip);
  const utm = links.filter(hasUtm), aiUtm = utm.filter(u => AI_UTM.test(u));
  if (utm.length) {
    F.push({ level: aiUtm.length ? 'flag' : 'hint', title: aiUtm.length ? `${plural(aiUtm.length, 'enlace trae', 'enlaces traen')} la marca de un chatbot` : `${plural(utm.length, 'enlace trae', 'enlaces traen')} parámetros de seguimiento (utm_…)`,
      text: aiUtm.length ? 'Los chatbots añaden «?utm_source=chatgpt.com» (o similar) a los enlaces que citan. Al pegar la respuesta en Word, esa marca viaja con el enlace.' : 'Muestran de qué página o campaña vino el enlace.', sample: trunc((aiUtm[0] || utm[0]), 150), fix: 'utm' });
    T.push({ id: 'utm', label: 'Quitar los parámetros de seguimiento (utm_…) de los enlaces', detail: trunc(utm.slice(0, 3).join('  ·  '), 260) });
  } else passed.push('enlaces con marcas de chatbots');

  /* 8. caracteres invisibles */
  const inv = await scanInvisible(zip);
  const sT = sum(Object.values(inv.safe)), kT = sum(Object.values(inv.keep));
  const listInv = o => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([h, n]) => `U+${h} ${invName(h)} ×${n}`).join(' · ');
  if (sT) {
    F.push({ level: 'hint', title: `Hay ${plural(sT, 'carácter invisible', 'caracteres invisibles')} en el texto`,
      text: `${listInv(inv.safe)}. No se ven, pero un buscador o un detector sí los lee. Se han visto en texto copiado de chatbots, de páginas web y de otros programas; no siempre significan IA.`, sample: inv.samples[0], fix: 'invisible' });
    T.push({ id: 'invisible', label: 'Quitar los caracteres invisibles del texto', detail: listInv(inv.safe) });
  } else passed.push('caracteres invisibles en el texto');
  if (kT) F.push({ level: 'info', title: kT === 1 ? 'Hay 1 carácter de control invisible; se deja' : `Hay ${kT} caracteres de control invisibles; se dejan`, text: `${listInv(inv.keep)}. Pueden ser legítimos (emojis, escrituras de derecha a izquierda), por eso no se tocan.` });

  /* 9. imágenes incrustadas */
  const im = await scanImages(zip);
  if (im.n) {
    const withAi = im.rows.filter(r => r.c2pa || r.ai.length);
    if (withAi.length) F.push({ level: 'flag', title: `${plural(withAi.length, 'imagen incrustada lleva', 'imágenes incrustadas llevan')} marcas de IA`,
      text: withAi.slice(0, 4).map(r => `${r.name}: ${[...(r.c2pa ? ['credenciales C2PA'] : []), ...r.ai].join(', ')}`).join(' · '), fix: 'media' });
    else if (im.removable.length) F.push({ level: 'hint', title: `${plural(im.removable.length, 'imagen incrustada tiene', 'imágenes incrustadas tienen')} metadatos propios`,
      text: im.rows.slice(0, 4).map(r => `${r.name}: ${r.items.join(', ')}`).join(' · ') + '. Pueden llevar cámara, programa, fechas o ubicación.', fix: 'media' });
    else passed.push('metadatos o credenciales en las imágenes incrustadas');
    if (im.removable.length) T.push({ id: 'media', label: 'Limpiar los metadatos de las imágenes incrustadas (EXIF, XMP, IPTC, comentarios y C2PA)', detail: trunc(im.rows.map(r => `${r.name} (${r.items.join(', ')})`).join('  ·  '), 260) });
    if (im.other) F.push({ level: 'info', title: `${plural(im.other, 'imagen en otro formato', 'imágenes en otros formatos')} sin analizar`, text: 'Solo reviso JPG, PNG, WebP y GIF; EMF, TIFF y similares quedan como están.' });
  }

  if (passed.length) F.push({ level: 'ok', title: 'Revisado y sin rastro', text: 'No encontré: ' + passed.join('; ') + '.' });
  F.push(NO_CLEAN);
  return { findings: F, toggles: T, infoRows: rows };
}

async function ooxmlRead(u8, zip) {
  zip = zip || await JSZip.loadAsync(u8);
  const relsF = zip.file('_rels/.rels');
  const rels = relsF ? parseXml(await relsF.async('string')) : null;
  const part = suffix => {
    if (!rels) return null;
    for (const r of rels.getElementsByTagName('Relationship'))
      if ((r.getAttribute('Type') || '').endsWith(suffix)) return (r.getAttribute('Target') || '').replace(/^\//, '');
    return null;
  };
  const I = { corePath: part('/metadata/core-properties'), appPath: part('/extended-properties'), custPath: part('/custom-properties'), thumbPath: part('/metadata/thumbnail') };
  const kind = zip.file('word/document.xml') ? 'Documento de Word' : zip.file('xl/workbook.xml') ? 'Libro de Excel' : zip.file('ppt/presentation.xml') ? 'Presentación de PowerPoint' : 'Documento de Office';
  const fields = [], toggles = [], infoRows = [], notes = [];

  let core = null;
  if (I.corePath && zip.file(I.corePath)) core = parseXml(await zip.file(I.corePath).async('string'));
  const raw = {};
  for (const f of OX_CORE) {
    const el = core && core.getElementsByTagNameNS(OX[f.ns], f.q.split(':')[1])[0];
    let v = el ? el.textContent : '';
    if (f.type === 'date') { raw[f.id] = v.trim(); v = toInputDate(v); }
    fields.push({ ...f, value: v });
  }

  let tt = '', hasApp = false, appApplication = '';
  const stats = {};
  if (I.appPath && zip.file(I.appPath)) {
    hasApp = true;
    const app = parseXml(await zip.file(I.appPath).async('string'));
    const get = n => { const e = app.getElementsByTagNameNS(OX.ep, n)[0]; return e ? e.textContent : ''; };
    for (const f of OX_APP) fields.push({ ...f, value: get(f.q) });
    appApplication = get('Application').trim();
    const ttRaw = get('TotalTime').trim();
    tt = /^\d+(?:\.\d+)?$/.test(ttRaw) ? String(Math.round(Number(ttRaw))) : '';
    fields.push({ id: 'totalTime', label: 'Tiempo total de edición (minutos)', group: 'Fechas y revisión', type: 'number', value: tt,
      help: 'Minutos que el archivo estuvo abierto en total. Ojo: si abres la copia en Word y la guardas, Word le suma esa sesión y reescribe otros datos.' });
    if (tt && tt !== '0') toggles.push({ id: 'totalTime', label: 'Quitar el tiempo total de edición', detail: tt + ' min', disables: ['totalTime'] });
    for (const [lbl, n] of OX_STATS) { stats[n] = get(n).trim(); if (stats[n]) infoRows.push([lbl, stats[n]]); }
  }

  const custom = [];
  if (I.custPath && zip.file(I.custPath)) {
    const c = parseXml(await zip.file(I.custPath).async('string'));
    for (const p of c.getElementsByTagNameNS(OX.cu, 'property')) {
      const name = p.getAttribute('name') || '';
      const value = p.children[0] ? p.children[0].textContent : '';
      custom.push({ name, value });
      toggles.push({ id: 'custom:' + name, label: `Quitar la propiedad personalizada «${name}»`, detail: value });
    }
  }

  const names = await scanAuthors(zip, false);
  if (names.size) toggles.push({ id: 'authors', label: 'Anonimizar los nombres en comentarios y cambios con control', detail: 'Aparecen: ' + listNames(names) });
  if (I.thumbPath && zip.file(I.thumbPath)) toggles.push({ id: 'thumb', label: 'Quitar la miniatura de vista previa', detail: 'Una imagen del documento guardada dentro del archivo.' });

  const tr = await ooxmlTraces(zip, I, { fields, raw, tt, hasApp, appApplication, custom, stats });
  toggles.push(...tr.toggles);
  infoRows.push(...tr.infoRows);

  return {
    kind, fields, toggles, infoRows, notes, findings: tr.findings, internal: I,
    limits: [
      'El contenido del documento (texto, celdas, diapositivas, imágenes) no se toca. Solo se quitan caracteres invisibles del texto; lo que se lee queda igual.',
      'Los comentarios y los cambios con control se conservan; solo se anonimiza el nombre de quien los hizo, y no su fecha ni su texto.',
      'Cada parte del archivo que se reescribe conserva la fecha interna que tenía, para no dejar mezcla de fechas.',
      'Si el archivo vive en OneDrive/SharePoint o tiene historial de versiones, ese historial está fuera del archivo y no se ve aquí.',
      'Si abres la copia en Word y la guardas, Word vuelve a escribir sus propios datos (tiempo de edición, fechas, sesiones, autor). Revisa la copia aquí, sin guardarla de nuevo.',
    ],
  };
}

async function registerCore(zip, path) {
  let ct = await zip.file('[Content_Types].xml').async('string');
  if (!ct.includes('/' + path)) ct = ct.replace(/<\/Types>\s*$/, `<Override PartName="/${path}" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
  zip.file('[Content_Types].xml', ct, NOCF);
  let r = await zip.file('_rels/.rels').async('string');
  r = r.replace(/<\/Relationships>\s*$/, `<Relationship Id="rIdCore1" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="${path}"/></Relationships>`);
  zip.file('_rels/.rels', r, NOCF);
}

async function ooxmlWrite(u8, model, ch, tg) {
  const zip = await JSZip.loadAsync(u8);
  const dates = zipDates(zip);
  const I = model.internal;

  const coreFs = OX_CORE.filter(f => f.id in ch);
  if (coreFs.length) {
    let doc, path = I.corePath;
    if (path && zip.file(path)) doc = parseXml(await zip.file(path).async('string'));
    else {
      path = 'docProps/core.xml';
      doc = parseXml(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="${OX.cp}" xmlns:dc="${OX.dc}" xmlns:dcterms="${OX.dcterms}" xmlns:xsi="${OX.xsi}"/>`);
      await registerCore(zip, path);
    }
    for (const f of coreFs) {
      const v = ch[f.id];
      const el = setKid(doc, doc.documentElement, OX[f.ns], f.q, f.type === 'date' && v ? v + 'Z' : v);
      if (el && f.type === 'date' && f.id !== 'lastPrinted') el.setAttributeNS(OX.xsi, 'xsi:type', 'dcterms:W3CDTF');
    }
    zip.file(path, xmlOut(doc), NOCF);
  }

  const appFs = OX_APP.filter(f => f.id in ch);
  const ttSet = 'totalTime' in ch;
  if ((appFs.length || tg.totalTime || ttSet) && I.appPath && zip.file(I.appPath)) {
    const doc = parseXml(await zip.file(I.appPath).async('string'));
    for (const f of appFs) setKid(doc, doc.documentElement, OX.ep, f.q, ch[f.id]);
    if (ttSet) setKid(doc, doc.documentElement, OX.ep, 'TotalTime', ch.totalTime);
    if (tg.totalTime) setKid(doc, doc.documentElement, OX.ep, 'TotalTime', '');
    zip.file(I.appPath, xmlOut(doc), NOCF);
  }

  const drop = Object.keys(tg).filter(k => k.startsWith('custom:')).map(k => k.slice(7));
  if (drop.length && I.custPath && zip.file(I.custPath)) {
    const doc = parseXml(await zip.file(I.custPath).async('string'));
    for (const p of Array.from(doc.getElementsByTagNameNS(OX.cu, 'property'))) if (drop.includes(p.getAttribute('name') || '')) p.remove();
    zip.file(I.custPath, xmlOut(doc), NOCF);
  }

  if (tg.authors) await scanAuthors(zip, true);
  if (tg.invisible) await cleanInvisible(zip);
  if (tg.utm) await cleanUtm(zip);
  if (tg.rsid) await cleanRsid(zip);
  if (tg.media) await cleanMedia(zip);

  if (tg.thumb && I.thumbPath) {
    zip.remove(I.thumbPath);
    let r = await zip.file('_rels/.rels').async('string');
    r = r.replace(/<Relationship\b[^>]*\/>/g, m => (/relationships\/metadata\/thumbnail"/.test(m) ? '' : m));
    zip.file('_rels/.rels', r, NOCF);
  }
  restoreDates(zip, dates);
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return { bytes };
}

/* ============================== OpenDocument ============================== */
const OD = {
  office: 'urn:oasis:names:tc:opendocument:xmlns:office:1.0',
  meta: 'urn:oasis:names:tc:opendocument:xmlns:meta:1.0',
  dc: 'http://purl.org/dc/elements/1.1/',
  xlink: 'http://www.w3.org/1999/xlink',
};
const OD_FIELDS = [
  { id: 'title', ns: 'dc', q: 'dc:title', label: 'Título', group: 'Contenido' },
  { id: 'subject', ns: 'dc', q: 'dc:subject', label: 'Asunto', group: 'Contenido' },
  { id: 'keywords', ns: 'meta', q: 'meta:keyword', label: 'Palabras clave', group: 'Contenido', multi: true, help: 'Separadas por comas.' },
  { id: 'description', ns: 'dc', q: 'dc:description', label: 'Comentarios', group: 'Contenido', long: true },
  { id: 'creator', ns: 'meta', q: 'meta:initial-creator', label: 'Autor original', group: 'Autoría' },
  { id: 'lastModifiedBy', ns: 'dc', q: 'dc:creator', label: 'Modificado por', group: 'Autoría' },
  { id: 'created', ns: 'meta', q: 'meta:creation-date', label: 'Fecha de creación', group: 'Fechas y revisión', type: 'date' },
  { id: 'modified', ns: 'dc', q: 'dc:date', label: 'Última modificación', group: 'Fechas y revisión', type: 'date' },
  { id: 'revision', ns: 'meta', q: 'meta:editing-cycles', label: 'Nº de revisión', group: 'Fechas y revisión', type: 'number' },
  { id: 'totalTime', ns: 'meta', q: 'meta:editing-duration', label: 'Tiempo total de edición (minutos)', group: 'Fechas y revisión', type: 'number', duration: true,
    help: 'Minutos que el archivo estuvo abierto en total. Si abres la copia y la guardas, el programa le suma esa sesión.' },
  { id: 'application', ns: 'meta', q: 'meta:generator', label: 'Aplicación', group: 'Programa' },
];
const odfMinutes = v => { const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec((v || '').trim()); if (!m) return ''; return String(Math.round(((+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0)) / 60)); };
const odfDuration = min => `PT${Math.floor(min / 60)}H${min % 60}M0S`;
async function odfAuthors(zip, apply) {
  const names = new Set();
  const f = zip.file('content.xml');
  if (!f) return names;
  const orig = await f.async('string');
  let s = orig.replace(/(<dc:creator(?:\s[^>]*)?>)([^<]*)(<\/dc:creator>)/g, (m, o, v, c) => { if (v) names.add(unxml(v)); return o + 'Autor' + c; });
  s = s.replace(/(<meta:creator-initials(?:\s[^>]*)?>)([^<]*)(<\/meta:creator-initials>)/g, (m, o, v, c) => o + 'A' + c);
  if (apply && s !== orig) zip.file('content.xml', s, NOCF);
  names.delete('Autor');
  return names;
}
function odfFindings(fields) {
  const val = id => ((fields.find(f => f.id === id) || {}).value || '');
  const F = fingerprintFindings(fields.filter(f => f.type !== 'date' && f.type !== 'number').map(f => ({ label: f.label, value: f.value })));
  const tt = val('totalTime');
  F.push(...dateFindings({ created: val('created'), modified: val('modified') }, tt === '' ? null : Number(tt), val('revision'), false));
  F.push(NO_CLEAN);
  return F;
}
async function odfRead(u8, zip) {
  zip = zip || await JSZip.loadAsync(u8);
  const mt = (await zip.file('mimetype').async('string')).trim();
  const kind = /text/.test(mt) ? 'Documento de texto OpenDocument' : /spreadsheet/.test(mt) ? 'Hoja de cálculo OpenDocument' : /presentation/.test(mt) ? 'Presentación OpenDocument' : /graphics/.test(mt) ? 'Dibujo OpenDocument' : 'Documento OpenDocument';
  const fields = [], toggles = [], infoRows = [], notes = [];
  const mf = zip.file('meta.xml');
  const doc = mf ? parseXml(await mf.async('string')) : null;
  const meta = doc && doc.getElementsByTagNameNS(OD.office, 'meta')[0];
  if (!meta) notes.push({ level: 'info', text: 'Este archivo no incluye metadatos de documento (meta.xml).' });
  for (const f of OD_FIELDS) {
    if (!meta) break;
    const local = f.q.split(':')[1];
    let v;
    if (f.multi) v = kidsOf(meta, OD[f.ns], local).map(e => e.textContent).join(', ');
    else { const e = kidsOf(meta, OD[f.ns], local)[0]; v = e ? e.textContent : ''; }
    if (f.type === 'date') v = toInputDate(v);
    if (f.duration) v = odfMinutes(v);
    fields.push({ ...f, value: v });
  }
  if (meta) {
    for (const p of kidsOf(meta, OD.meta, 'user-defined'))
      toggles.push({ id: 'ud:' + (p.getAttributeNS(OD.meta, 'name') || ''), label: `Quitar la propiedad personalizada «${p.getAttributeNS(OD.meta, 'name') || ''}»`, detail: p.textContent });
    const tpl = kidsOf(meta, OD.meta, 'template')[0];
    if (tpl) toggles.push({ id: 'template', label: 'Quitar el enlace a la plantilla', detail: tpl.getAttributeNS(OD.xlink, 'href') || '' });
    const pd = kidsOf(meta, OD.meta, 'print-date')[0], pb = kidsOf(meta, OD.meta, 'printed-by')[0];
    if (pd || pb) toggles.push({ id: 'printed', label: 'Quitar los datos de impresión', detail: [pb && pb.textContent, pd && pd.textContent].filter(Boolean).join(' · ') });
    const ed = kidsOf(meta, OD.meta, 'editing-duration')[0];
    if (ed) toggles.push({ id: 'duration', label: 'Quitar el tiempo total de edición', detail: ed.textContent, disables: ['totalTime'] });
    const st = kidsOf(meta, OD.meta, 'document-statistic')[0];
    if (st) for (const a of Array.from(st.attributes)) infoRows.push([a.localName, a.value]);
  }
  const names = await odfAuthors(zip, false);
  if (names.size) toggles.push({ id: 'authors', label: 'Anonimizar los nombres en comentarios y cambios', detail: 'Aparecen: ' + listNames(names) });
  if (zip.file('Thumbnails/thumbnail.png')) toggles.push({ id: 'thumb', label: 'Quitar la miniatura de vista previa', detail: 'Una imagen del documento guardada dentro del archivo.' });
  return {
    kind, fields, toggles, infoRows, notes, internal: {}, findings: odfFindings(fields),
    limits: ['El contenido del documento no se toca.', 'Los comentarios y cambios se conservan; solo se anonimiza el nombre de quien los hizo.', 'Cada parte que se reescribe conserva la fecha interna que tenía en el ZIP.'],
  };
}
async function odfWrite(u8, model, ch, tg) {
  const zip = await JSZip.loadAsync(u8);
  const dates = zipDates(zip);
  const mf = zip.file('meta.xml');
  if (mf) {
    const doc = parseXml(await mf.async('string'));
    const meta = doc.getElementsByTagNameNS(OD.office, 'meta')[0];
    for (const f of OD_FIELDS) {
      if (!(f.id in ch)) continue;
      const v = ch[f.id], local = f.q.split(':')[1];
      if (f.duration) { if (v === '') kidsOf(meta, OD[f.ns], local).forEach(e => e.remove()); else setKid(doc, meta, OD[f.ns], f.q, odfDuration(Number(v))); continue; }
      if (f.multi) {
        kidsOf(meta, OD[f.ns], local).forEach(e => e.remove());
        for (const p of v.split(/[,;]/).map(x => x.trim()).filter(Boolean)) { const e = doc.createElementNS(OD[f.ns], f.q); e.textContent = p; meta.appendChild(e); }
      } else setKid(doc, meta, OD[f.ns], f.q, v);
    }
    const drop = Object.keys(tg).filter(k => k.startsWith('ud:')).map(k => k.slice(3));
    for (const p of kidsOf(meta, OD.meta, 'user-defined')) if (drop.includes(p.getAttributeNS(OD.meta, 'name') || '')) p.remove();
    if (tg.template) kidsOf(meta, OD.meta, 'template').forEach(e => e.remove());
    if (tg.printed) { kidsOf(meta, OD.meta, 'print-date').forEach(e => e.remove()); kidsOf(meta, OD.meta, 'printed-by').forEach(e => e.remove()); }
    if (tg.duration) kidsOf(meta, OD.meta, 'editing-duration').forEach(e => e.remove());
    zip.file('meta.xml', xmlOut(doc, false), NOCF);
  }
  if (tg.authors) await odfAuthors(zip, true);
  if (tg.thumb) {
    zip.remove('Thumbnails/thumbnail.png');
    const mn = zip.file('META-INF/manifest.xml');
    if (mn) {
      let s = await mn.async('string');
      s = s.replace(/<manifest:file-entry\b[^>]*?manifest:full-path="Thumbnails\/(?:thumbnail\.png)?"[^>]*?\/>\s*/g, '');
      zip.file('META-INF/manifest.xml', s, NOCF);
    }
  }
  /* El archivo "mimetype" debe ir primero y sin comprimir */
  const mt = zip.file('mimetype');
  if (mt) zip.file('mimetype', await mt.async('uint8array'), { compression: 'STORE', createFolders: false });
  restoreDates(zip, dates);
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return { bytes };
}

/* ============================== PDF ============================== */
const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFStream, PDFString, PDFHexString, decodePDFRawStream } = PDFLib;
const PDF_INFO = [
  { id: 'title', key: 'Title', label: 'Título', group: 'Contenido' },
  { id: 'subject', key: 'Subject', label: 'Asunto', group: 'Contenido' },
  { id: 'keywords', key: 'Keywords', label: 'Palabras clave', group: 'Contenido' },
  { id: 'author', key: 'Author', label: 'Autor', group: 'Autoría' },
  { id: 'created', key: 'CreationDate', label: 'Fecha de creación', group: 'Fechas', type: 'date', help: 'Se muestra en hora UTC.' },
  { id: 'modified', key: 'ModDate', label: 'Última modificación', group: 'Fechas', type: 'date' },
  { id: 'creatorTool', key: 'Creator', label: 'Aplicación de origen', group: 'Programa' },
  { id: 'producer', key: 'Producer', label: 'Generador del PDF', group: 'Programa' },
];
const META = PDFName.of('Metadata');
function pdfStr(o) {
  if (!o) return '';
  if (o instanceof PDFString || o instanceof PDFHexString || o instanceof PDFName) return o.decodeText();
  return '';
}
function parsePdfDate(s) {
  const m = /^D:(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?(\d\d)?(?:([Zz])|([+-])(\d\d)'?(\d\d)?'?)?/.exec(s || '');
  if (!m) return '';
  const [, Y, Mo = '01', D = '01', H = '00', Mi = '00', S = '00', , sg, oh, om = '00'] = m;
  let t = Date.UTC(+Y, +Mo - 1, +D, +H, +Mi, +S);
  if (sg) { const off = (+oh * 60 + +om) * 60000; t -= sg === '+' ? off : -off; }
  const d = new Date(t);
  return isNaN(d) ? '' : d.toISOString().slice(0, 19);
}
const dictOf = o => (o instanceof PDFDict ? o : o instanceof PDFStream ? o.dict : null);

/* Borra los objetos que ya nadie usa (p. ej. versiones antiguas de los metadatos que quedan tras guardados incrementales) */
function pruneUnreachable(pdf) {
  const ctx = pdf.context, seen = new Set(), work = [];
  const t = ctx.trailerInfo;
  for (const k of ['Root', 'Info', 'Encrypt', 'ID']) if (t[k]) work.push(t[k]);
  while (work.length) {
    let o = work.pop();
    if (o instanceof PDFRef) {
      if (seen.has(o.tag)) continue;
      seen.add(o.tag);
      o = ctx.lookup(o);
      if (!o) continue;
    }
    if (o instanceof PDFDict) for (const [, v] of o.entries()) work.push(v);
    else if (o instanceof PDFStream) for (const [, v] of o.dict.entries()) work.push(v);
    else if (o instanceof PDFArray) for (let i = 0; i < o.size(); i++) work.push(o.get(i));
  }
  if (!t.Root || !seen.has(t.Root.tag)) return;
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) ctx.delete(ref);
  /* que /Size del PDF coincida con el objeto más alto que queda */
  let max = 0;
  for (const [ref] of ctx.enumerateIndirectObjects()) max = Math.max(max, ref.objectNumber);
  ctx.largestObjectNumber = max;
}

/* Abre el PDF; si está cifrado lo descifra con la contraseña (vacía si solo tiene restricciones de uso) */
async function loadPdf(u8, password) {
  const base = { updateMetadata: false };
  try { return { pdf: await PDFDocument.load(u8, base), encrypted: false }; }
  catch (e) {
    if (!/encrypt/i.test((e && e.name || '') + (e && e.message || ''))) throw new Error('No pude abrir este PDF; puede estar dañado.');
  }
  try { return { pdf: await PDFDocument.load(u8, { ...base, password: password || '' }), encrypted: true }; }
  catch (e) {
    const msg = String((e && e.message) || '');
    if (/needs password/i.test(msg)) throw new NeedPassword(!!password);
    if (/password incorrect/i.test(msg)) throw new NeedPassword(true);
    throw new Error('No pude abrir este PDF protegido: puede usar un tipo de cifrado que esta herramienta no admite.');
  }
}
function pdfExtras(pdf) {
  const r = { authors: new Set(), files: 0, js: false, layers: false };
  try {
    for (const page of pdf.getPages()) {
      const an = page.node.Annots();
      if (!an) continue;
      for (let i = 0; i < an.size(); i++) {
        const d = dictOf(an.lookup(i));
        if (!d) continue;
        const st = d.lookup(PDFName.of('Subtype'));
        if (st instanceof PDFName && st.decodeText() === 'FileAttachment') r.files++;
        const t = pdfStr(d.lookup(PDFName.of('T')));
        if (t && t !== 'Autor') r.authors.add(t);
      }
    }
    const nd = dictOf(pdf.catalog.lookup(PDFName.of('Names')));
    if (nd) {
      if (nd.has(PDFName.of('EmbeddedFiles'))) r.files++;
      if (nd.has(PDFName.of('JavaScript'))) r.js = true;
    }
    const oa = dictOf(pdf.catalog.lookup(PDFName.of('OpenAction')));
    if (oa && oa.has(PDFName.of('JS'))) r.js = true;
    if (pdf.catalog.has(PDFName.of('OCProperties'))) r.layers = true;
  } catch (e) { /* si algo no se puede leer, simplemente no se muestra */ }
  return r;
}
function pdfExtraFindings(x) {
  const F = [];
  if (x.authors.size) F.push({ level: 'hint', title: `Las anotaciones tienen autor: ${trunc([...x.authors].join(', '), 100)}`, text: 'Comentarios, resaltados y notas guardan el nombre de quien los hizo, y eso no aparece en los campos de arriba.', fix: 'annotAuthors' });
  if (x.files) F.push({ level: 'hint', title: `${plural(x.files, 'archivo adjunto', 'archivos adjuntos')} dentro del PDF`, text: 'Viaja con el PDF sin verse en las páginas. Esta página no lo quita: usa «Adjuntos» en tu lector de PDF.' });
  if (x.js) F.push({ level: 'hint', title: 'Contiene JavaScript', text: 'Los PDF normales casi nunca lo llevan. Si no lo pusiste tú, desconfía del archivo.' });
  if (x.layers) F.push({ level: 'info', title: 'Tiene capas (contenido opcional)', text: 'Pueden existir capas ocultas con contenido que no se ve al abrirlo.' });
  return F;
}
/* ---- XMP propiedad por propiedad ----
   Se lee el XML del bloque XMP del documento y se lista cada propiedad (hijos y atributos de rdf:Description).
   Los ids son estables (espacio de nombres + nombre) para poder quitar exactamente esas al guardar. */
const RDF_NS = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const XMP_NAMES = {
  'dc:title': 'Título', 'dc:creator': 'Autor', 'dc:description': 'Descripción', 'dc:subject': 'Palabras clave', 'dc:rights': 'Derechos',
  'dc:format': 'Formato', 'dc:publisher': 'Editor', 'dc:contributor': 'Colaboradores', 'dc:date': 'Fecha', 'dc:language': 'Idioma',
  'xmp:CreateDate': 'Fecha de creación', 'xmp:ModifyDate': 'Fecha de modificación', 'xmp:MetadataDate': 'Fecha de los metadatos',
  'xmp:CreatorTool': 'Programa que lo creó', 'xmp:Label': 'Etiqueta', 'xmp:Rating': 'Valoración',
  'pdf:Producer': 'Generador del PDF', 'pdf:Keywords': 'Palabras clave (PDF)', 'pdf:PDFVersion': 'Versión de PDF', 'pdf:Trapped': 'Reventado (Trapped)',
  'xmpMM:DocumentID': 'Identificador del documento', 'xmpMM:InstanceID': 'Identificador de esta versión', 'xmpMM:OriginalDocumentID': 'Identificador del original',
  'xmpMM:DerivedFrom': 'Derivado de', 'xmpMM:History': 'Historial de ediciones', 'xmpMM:VersionID': 'Versión', 'xmpMM:RenditionClass': 'Tipo de copia',
  'pdfaid:part': 'PDF/A (parte)', 'pdfaid:conformance': 'PDF/A (nivel)', 'pdfuaid:part': 'PDF/UA (accesible)',
  'photoshop:AuthorsPosition': 'Cargo del autor', 'xmpRights:Marked': 'Con derechos', 'xmpRights:WebStatement': 'Aviso de derechos (web)',
};
function xmpParse(text) {
  if (!text || typeof DOMParser === 'undefined') return null;
  const doc = new DOMParser().parseFromString(text.replace(/^\uFEFF/, ''), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return null;
  return doc;
}
function xmpValue(node) {
  if (node.nodeType === 2) return node.value;
  const lis = node.getElementsByTagNameNS(RDF_NS, 'li');
  if (lis.length) return [...lis].map(li => li.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ');
  const res = node.getAttributeNS && node.getAttributeNS(RDF_NS, 'resource');
  return res || node.textContent.replace(/\s+/g, ' ').trim();
}
function xmpProps(doc) {
  const out = [], seen = {};
  for (const d of doc.getElementsByTagNameNS(RDF_NS, 'Description')) {
    const nodes = [...d.attributes].filter(a => a.namespaceURI && a.namespaceURI !== RDF_NS && a.namespaceURI !== 'http://www.w3.org/2000/xmlns/' && a.prefix !== 'xml')
      .concat([...d.children]);
    for (const n of nodes) {
      const key = (n.namespaceURI || '') + '|' + (n.localName || n.nodeName);
      seen[key] = (seen[key] || 0) + 1;
      const name = (n.prefix ? n.prefix + ':' : '') + n.localName;
      out.push({ id: 'xmpp:' + key + (seen[key] > 1 ? '#' + seen[key] : ''), name, label: XMP_NAMES[name] || name, value: xmpValue(n), node: n });
    }
  }
  return out;
}
function pdfXmpText(pdf) {
  const ms = pdf.catalog.lookup(META);
  if (!(ms instanceof PDFStream)) return '';
  try { return TD.decode(decodePDFRawStream(ms).decode()); } catch (e) { try { return TD.decode(ms.getContents()); } catch (e2) { return ''; } }
}
const PDF_EXTRA_GROUP = 'Campos adicionales';
const PDF_KEY_OK = /^[A-Za-z0-9_\-. ]{1,64}$/;

async function pdfRead(u8, _zip, opts = {}) {
  const { pdf, encrypted } = await loadPdf(u8, opts.password);
  if (!pdf.catalog || !pdf.catalog.lookup) throw new Error('No pude abrir este PDF; puede estar dañado.');
  const info = pdf.getInfoDict();
  const fields = PDF_INFO.map(f => {
    let v = pdfStr(info.lookup(PDFName.of(f.key)));
    if (f.type === 'date') v = parsePdfDate(v);
    return { ...f, value: v };
  });
  const std = new Set(PDF_INFO.map(f => f.key));
  const toggles = [], infoRows = [], infoBlocks = [], notes = [];
  if (encrypted) notes.push({ level: 'warn', text: opts.password
    ? 'Este PDF está protegido con contraseña. La copia que descargues se guardará SIN contraseña.'
    : 'Este PDF tenía restricciones de uso, no una contraseña de apertura (ver aviso arriba). La copia que descargues se guardará sin cifrado y sin esas restricciones.' });
  for (const [k, v] of info.entries()) {
    const name = k.decodeText();
    if (std.has(name)) continue;
    const val = pdf.context.lookup(v);
    /* campos de texto: se editan como los demás (vaciar = quitar). Los raros (no texto) solo se pueden quitar. */
    if (val instanceof PDFString || val instanceof PDFHexString) fields.push({ id: 'x:' + name, key: name, label: name, group: PDF_EXTRA_GROUP, extra: true, value: pdfStr(val) });
    else toggles.push({ id: 'extra:' + name, label: `Quitar el campo adicional «${name}»`, detail: trunc(pdfStr(val) || String(val), 160) });
  }
  let xmpCount = 0;
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) { const d = dictOf(obj); if (d && d.has(META)) xmpCount++; }
  const xmp = pdfXmpText(pdf);
  let autoToggle = null;
  if (xmpCount) {
    toggles.push({ id: 'xmp', label: 'Quitar los bloques XMP', viewDetail: 'Segunda copia de los metadatos (autor, título, fechas, programa) en formato XMP. Abajo tienes cada propiedad y el texto completo.', detail: 'Es una segunda copia de los metadatos (autor, título, fechas, programa). Si la dejas, otros lectores pueden seguir mostrando los valores antiguos; por eso se marca sola cuando editas un campo. Quitarla deshace la conformidad PDF/A, si el archivo la tuviera.' });
    autoToggle = 'xmp';
    const doc = xmpParse(xmp);
    if (doc) for (const p of xmpProps(doc))
      toggles.push({ id: p.id, sub: 'xmp', xmpName: p.name, label: p.label + (p.label !== p.name ? ' (' + p.name + ')' : ''), detail: p.value || '(vacío)' });
    if (xmp) infoBlocks.push({ title: 'Metadatos XMP (texto)', pre: xmp });
  }
  const px = pdfExtras(pdf);
  if (px.authors.size) toggles.push({ id: 'annotAuthors', label: 'Anonimizar los autores de las anotaciones', detail: 'Aparecen: ' + trunc([...px.authors].join(', '), 160) });
  infoRows.push(['Páginas', String(pdf.getPageCount())]);
  const ver = /^%PDF-(\d\.\d)/.exec(TD.decode(u8.subarray(0, 16)));
  if (ver) infoRows.push(['Versión de PDF', ver[1]]);
  return {
    kind: 'Documento PDF', fields, toggles, infoRows, infoBlocks, notes, autoToggle, internal: { password: opts.password || '', encrypted },
    findings: [...fingerprintFindings([...fields.map(f => ({ label: f.label, value: f.type === 'date' ? '' : f.value })), { label: 'Bloque XMP', value: xmp.slice(0, 20000) }]), ...pdfExtraFindings(px), NO_CLEAN],
    limits: [
      'Solo se tratan los metadatos del documento. Las imágenes incrustadas pueden llevar sus propios datos (por ejemplo EXIF) dentro de su contenido y no se modifican.',
      'El texto y el aspecto de las páginas no cambian. Al guardar se descartan los objetos huérfanos que dejan los guardados incrementales (restos de versiones antiguas).',
    ],
  };
}
async function pdfWrite(u8, model, ch, tg, protect) {
  const { pdf } = await loadPdf(u8, model.internal.password);
  const info = pdf.getInfoDict();
  for (const f of PDF_INFO) {
    if (!(f.id in ch)) continue;
    const v = ch[f.id], key = PDFName.of(f.key);
    if (v === '') info.delete(key);
    else if (f.type === 'date') info.set(key, PDFString.fromDate(new Date(v + 'Z')));
    else info.set(key, PDFHexString.fromText(v));
  }
  for (const [id, v] of Object.entries(ch)) {          // campos adicionales (existentes o nuevos)
    if (!id.startsWith('x:')) continue;
    const name = id.slice(2);
    if (!PDF_KEY_OK.test(name)) continue;
    for (const [pk] of info.entries()) if (pk.decodeText() === name) info.delete(pk);
    if (v !== '') info.set(PDFName.of(name), PDFHexString.fromText(v));
  }
  const subs = Object.keys(tg).filter(k => k.startsWith('xmpp:'));
  if (subs.length && !tg.xmp) {                         // quitar solo algunas propiedades del XMP
    const ms = pdf.catalog.lookup(META), doc = xmpParse(pdfXmpText(pdf));
    if (ms instanceof PDFStream && doc) {
      for (const p of xmpProps(doc)) if (tg[p.id]) { if (p.node.nodeType === 2) p.node.ownerElement.removeAttributeNode(p.node); else p.node.remove(); }
      const xml = new XMLSerializer().serializeToString(doc);
      const st = pdf.context.stream(new TextEncoder().encode(xml), { Type: 'Metadata', Subtype: 'XML' });
      pdf.catalog.set(META, pdf.context.register(st));
    }
  }
  for (const k of Object.keys(tg)) {
    if (!k.startsWith('extra:')) continue;
    const name = k.slice(6);
    for (const [pk] of info.entries()) if (pk.decodeText() === name) info.delete(pk);
  }
  if (tg.xmp) for (const [, obj] of pdf.context.enumerateIndirectObjects()) { const d = dictOf(obj); if (d && d.has(META)) d.delete(META); }
  if (tg.annotAuthors) for (const page of pdf.getPages()) { const an = page.node.Annots(); if (!an) continue; for (let i = 0; i < an.size(); i++) { const d = dictOf(an.lookup(i)); if (d && d.has(PDFName.of('T'))) d.set(PDFName.of('T'), PDFHexString.fromText('Autor')); } }
  pruneUnreachable(pdf);
  if (protect && protect.enabled && protect.password) {
    /* Le ponemos (o le cambiamos) la contraseña de apertura. Sin restricciones extra:
       la contraseña nueva ya controla quién puede abrirlo, así que una vez abierto
       con ella queda con todos los permisos (imprimir, copiar, editar, etc). */
    pdf.encrypt({
      userPassword: protect.password,
      permissions: {
        printing: 'highResolution', modifying: true, copying: true, annotating: true,
        fillingForms: true, contentAccessibility: true, documentAssembly: true
      }
    });
  }
  const bytes = await pdf.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
  return { bytes };
}

/* ============================== JPEG ============================== */
function jpegSegments(u8) {
  if (u8[0] !== 0xFF || u8[1] !== 0xD8) throw new Error('No parece un JPEG válido.');
  const segs = [];
  let i = 2;
  while (i < u8.length) {
    if (u8[i] !== 0xFF) break;
    let m = u8[i + 1];
    while (m === 0xFF) { i++; m = u8[i + 1]; }
    if (m === 0xDA) { segs.push({ m, start: i, end: u8.length }); break; }
    if (m === 0xD9 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { segs.push({ m, start: i, end: i + 2 }); i += 2; continue; }
    const len = (u8[i + 2] << 8) | u8[i + 3];
    segs.push({ m, start: i, end: Math.min(i + 2 + len, u8.length) });
    i += 2 + len;
  }
  return segs;
}
function segKind(u8, s) {
  const tag = (str, off = 4) => { for (let k = 0; k < str.length; k++) if (u8[s.start + off + k] !== str.charCodeAt(k)) return false; return true; };
  if (s.m === 0xFE) return 'com';
  if (s.m === 0xE1) {
    if (tag('Exif\0\0')) return 'exif';
    if (tag('http://ns.adobe.com/xap/1.0/\0') || tag('http://ns.adobe.com/xmp/extension/\0')) return 'xmp';
  }
  if (s.m === 0xED && tag('Photoshop 3.0\0')) return 'iptc';
  if (s.m === 0xEB && tag('JP')) return 'c2pa';
  return null;
}
function jpegStrip(u8, kinds) {
  const segs = jpegSegments(u8), parts = [u8.subarray(0, 2)];
  for (const s of segs) {
    const k = s.m === 0xDA ? null : segKind(u8, s);
    if (k && kinds[k]) continue;
    parts.push(u8.subarray(s.start, s.end));
  }
  const tail = segs.length ? segs[segs.length - 1].end : 2;
  if (tail < u8.length) parts.push(u8.subarray(tail));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const utf8Bin = s => bytesToBin(TE.encode(s));
function binUtf8(s) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(binToBytes(s)); } catch (e) { return s; }
}
const exifToInput = s => { const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(s || ''); return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : ''; };
const inputToExif = v => v.replace(/^(\d{4})-(\d{2})-(\d{2})T/, '$1:$2:$3 ');
const JP = [
  { id: 'description', ifd: '0th', tag: 270, label: 'Descripción', group: 'Descripción y autoría', long: true },
  { id: 'artist', ifd: '0th', tag: 315, label: 'Autor / fotógrafo', group: 'Descripción y autoría' },
  { id: 'copyright', ifd: '0th', tag: 33432, label: 'Copyright', group: 'Descripción y autoría' },
  { id: 'make', ifd: '0th', tag: 271, label: 'Marca de la cámara', group: 'Cámara y programa' },
  { id: 'model', ifd: '0th', tag: 272, label: 'Modelo', group: 'Cámara y programa' },
  { id: 'software', ifd: '0th', tag: 305, label: 'Software', group: 'Cámara y programa' },
  { id: 'dtOriginal', ifd: 'Exif', tag: 36867, label: 'Fecha de la toma', group: 'Fechas', type: 'date' },
  { id: 'dtDigitized', ifd: 'Exif', tag: 36868, label: 'Fecha de digitalización', group: 'Fechas', type: 'date' },
  { id: 'dtModified', ifd: '0th', tag: 306, label: 'Fecha de modificación', group: 'Fechas', type: 'date' },
];
function fmtExifVal(v) {
  if (Array.isArray(v)) return v.map(x => (Array.isArray(x) ? (x[1] ? (x[0] / x[1]).toString() : x[0]) : x)).join(', ');
  if (typeof v === 'string') { const t = binUtf8(v).replace(/\0+$/, ''); return /[\u0000-\u0008\u000E-\u001F]/.test(t) ? `[${v.length} bytes]` : t; }
  return String(v);
}
function loadExif(bin) {
  try { return piexif.load(bin); } catch (e) { return null; }
}
async function jpegRead(u8) {
  const bin = bytesToBin(u8);
  const segs = jpegSegments(u8);
  const has = {};
  for (const s of segs) { if (s.m === 0xDA) break; const k = segKind(u8, s); if (k) has[k] = (has[k] || 0) + 1; }
  const ex = has.exif ? loadExif(bin) : null;
  const notes = [], toggles = [], infoRows = [];
  if (has.exif && !ex) notes.push({ level: 'warn', text: 'Este JPEG tiene un bloque EXIF que no pude leer. Aun así puedes quitarlo por completo.' });
  const fields = JP.map(f => {
    let v = ex && ex[f.ifd] && ex[f.ifd][f.tag] != null ? binUtf8(String(ex[f.ifd][f.tag])).replace(/\0+$/, '') : '';
    if (f.type === 'date') v = exifToInput(v);
    return { ...f, value: v };
  });
  let orient = ex && ex['0th'] ? ex['0th'][274] : null;
  if (ex) {
    const gps = ex.GPS || {};
    if (Object.keys(gps).length) {
      let detail = 'Hay datos de ubicación en la foto.';
      try {
        if (gps[2] && gps[4]) {
          const lat = piexif.GPSHelper.dmsRationalToDeg(gps[2], gps[1]), lon = piexif.GPSHelper.dmsRationalToDeg(gps[4], gps[3]);
          detail = `Latitud ${lat.toFixed(5)}, longitud ${lon.toFixed(5)}`;
        }
      } catch (e) { /* se deja el texto genérico */ }
      toggles.push({ id: 'gps', label: 'Quitar la ubicación GPS', detail });
    }
    if (ex.thumbnail) toggles.push({ id: 'thumb', label: 'Quitar la miniatura incrustada', detail: 'La miniatura puede mostrar la versión original aunque recortes la foto.' });
    for (const ifd of ['0th', 'Exif', 'GPS', '1st', 'Interop']) {
      const tags = piexif.TAGS[ifd] || {};
      for (const t of Object.keys(ex[ifd] || {})) {
        if (+t === 37500) { infoRows.push(['MakerNote', '[datos propios del fabricante]']); continue; }
        infoRows.push([(tags[t] && tags[t].name) || `${ifd} ${t}`, trunc(fmtExifVal(ex[ifd][t]), 200)]);
      }
    }
  }
  if (has.xmp) toggles.push({ id: 'xmp', label: 'Quitar el bloque XMP', detail: 'Metadatos extendidos (los guardan programas como Lightroom o Photoshop).' });
  if (has.iptc) toggles.push({ id: 'iptc', label: 'Quitar los datos IPTC / Photoshop', detail: 'Pie de foto, créditos, palabras clave.' });
  if (has.com) toggles.push({ id: 'comment', label: 'Quitar los comentarios JPEG', detail: '' });
  if (has.c2pa) toggles.push({ id: 'c2pa', label: 'Quitar las credenciales de contenido (C2PA)', detail: 'Sello que declara si la imagen la creó o editó una IA.' });
  let jblob = '';
  for (const s of segs) { if (s.m === 0xDA) break; if (segKind(u8, s)) jblob += bytesToBin(u8.subarray(s.start, Math.min(s.end, s.start + 200000))) + '\n'; }
  const exifTags = ex ? ['0th', 'Exif', 'GPS', '1st', 'Interop'].reduce((n, i) => n + Object.keys(ex[i] || {}).length, 0) - (orient ? 1 : 0) : 0;
  if (has.exif && (exifTags > 0 || !ex)) {
    toggles.push({ id: 'exifAll', label: 'Quitar todo el EXIF', detail: 'Incluye números de serie de la cámara y del lente' + (orient && orient !== 1 ? '. Se conserva la orientación para que la foto no se vea girada.' : '.'), disables: JP.map(f => f.id) });
  }
  return {
    kind: 'Imagen JPEG', fields, toggles, infoRows, notes, internal: { orient }, hint: !has.exif && !has.xmp && !has.iptc && !has.c2pa ? 'Esta foto no tiene EXIF, XMP, IPTC ni C2PA: no hay nada que quitar.' : null,
    findings: [...imageFindings(!!has.c2pa, aiMarkers(jblob), 'La imagen'), NO_CLEAN],
    limits: ['La imagen (los píxeles) no se vuelve a comprimir ni a tocar.', 'Datos añadidos después del final de la imagen (por ejemplo, el video de algunas “fotos en movimiento”) no se tocan.'],
  };
}
async function jpegWrite(u8, model, ch, tg) {
  let out = u8;
  const strip = {};
  if (tg.exifAll) strip.exif = true;
  if (tg.xmp) strip.xmp = true;
  if (tg.iptc) strip.iptc = true;
  if (tg.comment) strip.com = true;
  if (tg.c2pa) strip.c2pa = true;
  if (Object.keys(strip).length) out = jpegStrip(out, strip);
  const orient = model.internal.orient;
  if (tg.exifAll) {
    if (orient && orient !== 1) {
      const dump = piexif.dump({ '0th': { 274: orient }, Exif: {}, GPS: {}, '1st': {}, Interop: {} });
      out = binToBytes(piexif.insert(dump, bytesToBin(out)));
    }
  } else if (Object.keys(ch).length || tg.gps || tg.thumb) {
    const bin = bytesToBin(out);
    const ex = loadExif(bin) || { '0th': {}, Exif: {}, GPS: {}, '1st': {}, Interop: {}, thumbnail: null };
    for (const f of JP) {
      if (!(f.id in ch)) continue;
      const v = ch[f.id];
      ex[f.ifd] = ex[f.ifd] || {};
      if (v === '') delete ex[f.ifd][f.tag];
      else ex[f.ifd][f.tag] = f.type === 'date' ? inputToExif(v) : utf8Bin(v);
    }
    if (tg.gps) ex.GPS = {};
    if (tg.thumb) { ex.thumbnail = null; ex['1st'] = {}; }
    out = binToBytes(piexif.insert(piexif.dump(ex), bin));
  }
  return { bytes: out };
}

/* ============================== PNG ============================== */
const PNG_SIG = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
function pngChunks(u8) {
  const out = [];
  let p = 8;
  while (p + 12 <= u8.length) {
    const len = ((u8[p] << 24) | (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3]) >>> 0;
    const type = String.fromCharCode(u8[p + 4], u8[p + 5], u8[p + 6], u8[p + 7]);
    if (p + 12 + len > u8.length) break;
    out.push({ type, start: p, end: p + 12 + len, ds: p + 8, len });
    p += 12 + len;
    if (type === 'IEND') break;
  }
  return out;
}
const latin1 = u8 => bytesToBin(u8);
async function pngRead(u8) {
  const ch = pngChunks(u8);
  const toggles = [], infoRows = [], notes = [];
  const pv = {};
  const texts = ch.filter(c => ['tEXt', 'zTXt', 'iTXt'].includes(c.type));
  for (const c of texts) {
    const d = u8.subarray(c.ds, c.ds + c.len), z = d.indexOf(0);
    const key = latin1(d.subarray(0, z < 0 ? d.length : z));
    let val = '(comprimido)';
    if (c.type === 'tEXt') val = latin1(d.subarray(z + 1));
    else if (c.type === 'iTXt' && d[z + 1] === 0) {
      let q = z + 3; for (let n = 0; n < 2 && q < d.length; q++) if (d[q] === 0) n++;
      val = TD.decode(d.subarray(q));
    }
    if (PN.some(f => f.k === key) && !(key in pv) && val !== '(comprimido)') pv[key] = val.replace(/\0/g, '');
    else infoRows.push([key, trunc(val.replace(/\0/g, ' '), 300)]);
  }
  if (texts.length) toggles.push({ id: 'text', label: 'Quitar el texto incrustado', disables: PN.map(f => f.id), detail: texts.map(c => { const d = u8.subarray(c.ds, c.ds + c.len), z = d.indexOf(0); return latin1(d.subarray(0, z < 0 ? d.length : z)); }).join(', ') });
  const ex = ch.find(c => c.type === 'eXIf');
  if (ex) toggles.push({ id: 'exif', label: 'Quitar el EXIF', detail: 'Puede incluir cámara, fecha y ubicación.' });
  const tm = ch.find(c => c.type === 'tIME');
  if (tm) {
    const d = u8.subarray(tm.ds, tm.ds + 7), p2 = n => String(n).padStart(2, '0');
    const when = `${(d[0] << 8) | d[1]}-${p2(d[2])}-${p2(d[3])} ${p2(d[4])}:${p2(d[5])}:${p2(d[6])} UTC`;
    toggles.push({ id: 'time', label: 'Quitar la fecha de última modificación', detail: when });
    infoRows.push(['Última modificación (tIME)', when]);
  }
  const cx = ch.find(c => c.type === 'caBX');
  if (cx) toggles.push({ id: 'c2pa', label: 'Quitar las credenciales de contenido (C2PA)', detail: 'Sello que declara si la imagen la creó o editó una IA.' });
  let pblob = '';
  for (const c of ch) if (['tEXt', 'iTXt', 'caBX'].includes(c.type)) pblob += latin1(u8.subarray(c.start, Math.min(c.end, c.start + 200000))) + '\n';
  notes.push({ level: 'info', text: 'En PNG puedes editar título, autor, descripción, copyright y más, y quitar los datos incrustados.' });
  return { kind: 'Imagen PNG', fields: PN.map(f => ({ ...f, value: pv[f.k] || '' })), toggles, infoRows, notes, internal: {}, findings: [...imageFindings(!!cx, aiMarkers(pblob), 'La imagen'), NO_CLEAN], limits: ['La imagen no se vuelve a comprimir.'] };
}
async function pngWrite(u8, model, ch, tg) {
  const rm = [];
  if (tg.text) rm.push('tEXt', 'zTXt', 'iTXt');
  if (tg.exif) rm.push('eXIf');
  if (tg.time) rm.push('tIME');
  if (tg.c2pa) rm.push('caBX');
  let out = rm.length ? pngStrip(u8, rm) : u8;
  const pairs = tg.text ? [] : PN.filter(f => f.id in ch).map(f => [f.k, ch[f.id]]);
  if (pairs.length) out = pngSetText(out, pairs);
  return { bytes: out };
}
function pngStrip(u8, types) {
  const rm = new Set(types);
  const parts = [], chunks = pngChunks(u8);
  let cur = 0;
  for (const c of chunks) {
    if (!rm.has(c.type)) continue;
    parts.push(u8.subarray(cur, c.start)); cur = c.end;
  }
  parts.push(u8.subarray(cur));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/* ============================== edición de texto: PNG · GIF · WebP ============================== */
const u32be = n => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const u32le = n => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24]);
const PN = [
  { id: 'title', k: 'Title', label: 'Título', group: 'Contenido' },
  { id: 'description', k: 'Description', label: 'Descripción', group: 'Contenido', long: true },
  { id: 'comment', k: 'Comment', label: 'Comentario', group: 'Contenido', long: true },
  { id: 'author', k: 'Author', label: 'Autor', group: 'Autoría' },
  { id: 'copyright', k: 'Copyright', label: 'Copyright', group: 'Autoría' },
  { id: 'software', k: 'Software', label: 'Programa', group: 'Programa' },
  { id: 'created', k: 'Creation Time', label: 'Fecha de creación (texto)', group: 'Fechas' },
];
const PNG_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const pngCrc = u => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = PNG_CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function pngSetText(u8, pairs) {            // pairs: [[palabra clave, valor]]; valor vacío = solo borrar
  const keys = new Set(pairs.map(p => p[0])), parts = [];
  let cur = 0;
  for (const c of pngChunks(u8)) {
    if (!['tEXt', 'zTXt', 'iTXt'].includes(c.type)) continue;
    const d = u8.subarray(c.ds, c.ds + c.len), z = d.indexOf(0);
    if (keys.has(latin1(d.subarray(0, z < 0 ? d.length : z)))) { parts.push(u8.subarray(cur, c.start)); cur = c.end; }
  }
  parts.push(u8.subarray(cur));
  const base = concatBytes(parts), idat = pngChunks(base).find(c => c.type === 'IDAT');
  if (!idat) throw new Error('Este PNG no tiene datos de imagen.');
  const add = pairs.filter(p => p[1]).map(([k, v]) => {
    const body = concatBytes([TE.encode(k), new Uint8Array(5), TE.encode(v)]), head = concatBytes([TE.encode('iTXt'), body]);
    return concatBytes([u32be(body.length), head, u32be(pngCrc(head))]);
  });
  return concatBytes([base.subarray(0, idat.start), ...add, base.subarray(idat.start)]);
}
function gifSetComment(u8, text) {
  const parts = []; let cur = 0;
  for (const b of gifBlocks(u8)) if (b.kind === 'comment') { parts.push(u8.subarray(cur, b.start)); cur = b.end; }
  parts.push(u8.subarray(cur));
  const base = concatBytes(parts);
  if (!text) return base;
  let p = 13; if (base[10] & 0x80) p += 3 * (1 << ((base[10] & 7) + 1));
  const t = TE.encode(text), blk = [0x21, 0xFE];
  for (let i = 0; i < t.length; i += 255) { const x = t.subarray(i, i + 255); blk.push(x.length, ...x); }
  blk.push(0);
  return concatBytes([base.subarray(0, p), new Uint8Array(blk), base.subarray(p)]);
}
function webpFields(exd) {
  const ex = exd ? loadExif('Exif\0\0' + bytesToBin(exd).replace(/^Exif\0\0/, '')) : null;
  return JP.map(f => {
    let v = ex && ex[f.ifd] && ex[f.ifd][f.tag] != null ? binUtf8(String(ex[f.ifd][f.tag])).replace(/\0+$/, '') : '';
    if (f.type === 'date') v = exifToInput(v);
    return { ...f, value: v };
  });
}
function webpSetExif(u8, ch) {
  const cs = webpChunks(u8), old = cs.find(c => c.type === 'EXIF');
  const bin = old ? 'Exif\0\0' + bytesToBin(u8.subarray(old.ds, old.ds + old.len)).replace(/^Exif\0\0/, '') : '';
  const ex = (bin && loadExif(bin)) || { '0th': {}, Exif: {}, GPS: {}, '1st': {}, Interop: {}, thumbnail: null };
  for (const f of JP) {
    if (!(f.id in ch)) continue;
    ex[f.ifd] = ex[f.ifd] || {};
    if (ch[f.id] === '') delete ex[f.ifd][f.tag]; else ex[f.ifd][f.tag] = f.type === 'date' ? inputToExif(ch[f.id]) : utf8Bin(ch[f.id]);
  }
  const tiff = binToBytes(piexif.dump(ex)).subarray(6);
  const chunk = concatBytes([TE.encode('EXIF'), u32le(tiff.length), tiff, new Uint8Array(tiff.length & 1)]);
  const parts = [u8.subarray(0, 12)]; let placed = false;
  for (const c of cs) {
    if (c.type === 'EXIF') { if (!placed) { parts.push(chunk); placed = true; } continue; }
    if (c.type === 'XMP ' && !placed) { parts.push(chunk); placed = true; }
    const x = u8.slice(c.start, c.end);
    if (c.type === 'VP8X') x[8] |= 0x08;
    parts.push(x);
  }
  if (!placed) parts.push(chunk);
  const out = concatBytes(parts);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}

/* ============================== Video MP4 / MOV ============================== */
const MP4_EPOCH = 2082844800;
const mp4Dt = n => (n ? new Date((n - MP4_EPOCH) * 1000).toISOString().slice(0, 19) : '');
const dtMp4 = v => (v ? Math.max(0, Math.floor(Date.parse(v + 'Z') / 1000) + MP4_EPOCH) : 0);
const fourcc = (u, p) => String.fromCharCode(u[p], u[p + 1], u[p + 2], u[p + 3]);
const isMp4 = u => u.length > 12 && ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(fourcc(u, 4));
const mkBox = (type, ...kids) => { const body = concatBytes(kids); return concatBytes([u32be(body.length + 8), binToBytes(type), body]); };
function mp4Boxes(u8, s, e) {
  const out = [], dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let p = s;
  while (p + 8 <= e) {
    let sz = dv.getUint32(p), hs = 8;
    if (sz === 1) { if (p + 16 > e) break; sz = Number(dv.getBigUint64(p + 8)); hs = 16; } else if (sz === 0) sz = e - p;
    if (sz < hs || p + sz > e) break;
    out.push({ type: fourcc(u8, p + 4), start: p, end: p + sz, hs });
    p += sz;
  }
  return out;
}
function mp4Walk(u8, s, e, fn) { for (const b of mp4Boxes(u8, s, e)) { fn(b); if (['trak', 'mdia', 'minf', 'stbl'].includes(b.type)) mp4Walk(u8, b.start + b.hs, b.end, fn); } }
const mp4Meta = (u8, m) => mp4Boxes(u8, m.start + m.hs + (fourcc(u8, m.start + m.hs + 4) === 'hdlr' ? 4 : 0), m.end);
const MP4_XMP = 'be7acfcb97a942e89c71999491e3afac', MP4_C2PA = 'd8fec3d61b0e483c92975828877ec481';
function mp4Uuid(u8, b) {
  if (b.type !== 'uuid') return null;
  const hex = [...u8.subarray(b.start + b.hs, b.start + b.hs + 16)].map(x => x.toString(16).padStart(2, '0')).join('');
  return hex === MP4_XMP ? 'xmp' : hex === MP4_C2PA ? 'c2pa' : null;
}
const MV = [
  { id: 'title', k: '\u00A9nam', label: 'Título', group: 'Contenido' },
  { id: 'comment', k: '\u00A9cmt', label: 'Comentario', group: 'Contenido', long: true },
  { id: 'artist', k: '\u00A9ART', label: 'Autor / artista', group: 'Autoría' },
  { id: 'album', k: '\u00A9alb', label: 'Álbum', group: 'Autoría' },
  { id: 'copyright', k: 'cprt', label: 'Copyright', group: 'Autoría' },
  { id: 'software', k: '\u00A9too', label: 'Programa que lo codificó', group: 'Programa' },
  { id: 'location', k: '\u00A9xyz', label: 'Ubicación GPS (ISO 6709)', group: 'Ubicación', help: 'Formato +LAT+LON/, por ejemplo +06.2442-075.5736/. Vacío = sin ubicación.' },
  { id: 'created', t: 0, label: 'Fecha de creación', group: 'Fechas', type: 'date', help: 'Hora UTC, tal como la guarda el video.' },
  { id: 'modified', t: 1, label: 'Fecha de modificación', group: 'Fechas', type: 'date' },
];
const ILST_NAMES = { '\u00A9gen': 'Género', desc: 'Descripción', '\u00A9wrt': 'Compositor', covr: 'Carátula', aART: 'Artista del álbum', '\u00A9day': 'Fecha', '\u00A9grp': 'Grupo', ldes: 'Descripción larga', '\u00A9mak': 'Marca', '\u00A9mod': 'Modelo', '\u00A9swr': 'Software' };
function ilstText(u8, it) {
  const d = mp4Boxes(u8, it.start + it.hs, it.end).find(b => b.type === 'data');
  if (!d) return null;
  const p = d.start + d.hs, fl = (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3];
  if (fl === 13 || fl === 14) return '[imagen]';
  return fl === 1 ? TD.decode(u8.subarray(p + 8, d.end)) : null;
}
function mp4Text(u8, b) {
  const p = b.start + b.hs;
  if (b.type === 'cprt') return TD.decode(u8.subarray(p + 6, b.end));
  const n = (u8[p] << 8) | u8[p + 1];
  return TD.decode(u8.subarray(p + 4, Math.min(p + 4 + n, b.end)));
}
function mp4Parse(u8) {
  const top = mp4Boxes(u8, 0, u8.length), moov = top.find(b => b.type === 'moov');
  if (!moov) throw new Error('No encuentro la información del video (moov). ¿El archivo está completo?');
  const mk = mp4Boxes(u8, moov.start + moov.hs, moov.end), udta = mk.find(b => b.type === 'udta');
  const uk = udta ? mp4Boxes(u8, udta.start + udta.hs, udta.end) : [], meta = uk.find(b => b.type === 'meta');
  const ilst = meta ? mp4Meta(u8, meta).find(b => b.type === 'ilst') : null;
  return { top, moov, mk, udta, uk, items: ilst ? mp4Boxes(u8, ilst.start + ilst.hs, ilst.end) : [], mmeta: mk.find(b => b.type === 'meta') };
}
function mp4Value(u8, P, f) {
  const it = P.items.find(i => i.type === f.k), t = it ? ilstText(u8, it) : null;
  if (t != null) return t.replace(/\0+$/g, '');
  const a = P.uk.find(b => b.type === f.k);
  return a ? mp4Text(u8, a).replace(/\0+$/g, '') : '';
}
function mdtaRows(u8, mm) {
  const ks = mp4Meta(u8, mm), keys = ks.find(b => b.type === 'keys'), il = ks.find(b => b.type === 'ilst'), names = [], rows = [];
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (keys) for (let p = keys.start + keys.hs + 8; p + 8 <= keys.end;) { const z = dv.getUint32(p); if (z < 8) break; names.push(TD.decode(u8.subarray(p + 8, p + z))); p += z; }
  if (il) for (const it of mp4Boxes(u8, il.start + il.hs, il.end)) {
    const idx = dv.getUint32(it.start + 4), t = ilstText(u8, it);
    rows.push([(names[idx - 1] || '#' + idx).replace('com.apple.quicktime.', ''), trunc(t == null ? '[datos]' : t, 200)]);
  }
  return rows;
}
/* El video (mdat) NO se carga en memoria: solo se leen las cajas pequeñas (ftyp, moov, uuid…) y la copia
   se arma uniendo trozos del archivo original (Blob.slice no copia nada). Así editar un video de 1 GB
   usa unos pocos MB de RAM, y los datos de imagen y sonido pasan intactos, byte por byte. */
const MP4_HOLE = 4 << 20;
async function mp4Mini(src) {
  if (!(src instanceof Blob)) src = new Blob([src]);
  const size = src.size, rd = async (a, b) => new Uint8Array(await src.slice(a, Math.min(b, size)).arrayBuffer());
  const parts = [], lay = [];
  let p = 0, m = 0;
  while (p + 8 <= size) {
    const h = await rd(p, p + 16), dv = new DataView(h.buffer);
    let sz = dv.getUint32(0), hs = 8;
    if (sz === 1) { if (h.length < 16) break; sz = Number(dv.getBigUint64(8)); hs = 16; } else if (sz === 0) sz = size - p;
    if (sz < hs || p + sz > size) break;
    const type = fourcc(h, 4), hole = type !== 'moov' && type !== 'uuid' && (type === 'mdat' || sz > MP4_HOLE);
    const bytes = hole ? concatBytes([u32be(8), h.subarray(4, 8)]) : await rd(p, p + sz);   // hueco = caja vacía del mismo tipo
    lay.push({ m, o: p, len: sz }); parts.push(bytes); m += bytes.length; p += sz;
  }
  return { mini: concatBytes(parts), lay };
}
async function mp4Read(src) {
  const u8 = (await mp4Mini(src)).mini;
  const P = mp4Parse(u8), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const brand = P.top[0] && P.top[0].type === 'ftyp' ? fourcc(u8, P.top[0].start + P.top[0].hs) : '';
  const mvhd = P.mk.find(b => b.type === 'mvhd'), tm = [0, 0], infoRows = [], toggles = [], notes = [];
  let dur = 0;
  if (mvhd) {
    const p = mvhd.start + mvhd.hs, v1 = u8[p] === 1, ts = dv.getUint32(p + (v1 ? 20 : 12));
    tm[0] = v1 ? Number(dv.getBigUint64(p + 4)) : dv.getUint32(p + 4);
    tm[1] = v1 ? Number(dv.getBigUint64(p + 12)) : dv.getUint32(p + 8);
    dur = ts ? (v1 ? Number(dv.getBigUint64(p + 24)) : dv.getUint32(p + 16)) / ts : 0;
  }
  const fields = MV.map(f => ({ ...f, value: f.t != null ? mp4Dt(tm[f.t]) : mp4Value(u8, P, f) }));
  let w = 0, hh = 0;
  mp4Walk(u8, P.moov.start + P.moov.hs, P.moov.end, b => { if (b.type === 'tkhd' && !w) { const W = dv.getUint32(b.end - 8) >>> 16, H = dv.getUint32(b.end - 4) >>> 16; if (W && H) { w = W; hh = H; } } });
  if (dur) infoRows.push(['Duración', dur >= 60 ? `${Math.floor(dur / 60)} min ${Math.round(dur % 60)} s` : `${dur.toFixed(1)} s`]);
  if (w) infoRows.push(['Resolución', `${w} × ${hh} px`]);
  for (const it of P.items) if (!MV.some(f => f.k === it.type)) { const t = ilstText(u8, it); infoRows.push([ILST_NAMES[it.type] || it.type, trunc(t == null ? '[datos]' : t, 200)]); }
  let blob = '', c2pa = false;
  for (const b of P.top) { const k = mp4Uuid(u8, b); if (!k) continue; blob += bytesToBin(u8.subarray(b.start, Math.min(b.end, b.start + 200000))) + '\n'; if (k === 'xmp' && !toggles.some(t => t.id === 'xmp')) toggles.push({ id: 'xmp', label: 'Quitar el bloque XMP', detail: 'Metadatos extendidos (los guardan programas de edición y generadores de video).' }); if (k === 'c2pa') { c2pa = true; if (!toggles.some(t => t.id === 'c2pa')) toggles.push({ id: 'c2pa', label: 'Quitar las credenciales de contenido (C2PA)', detail: 'Sello que declara si el video lo creó o editó una IA.' }); } }
  if (P.mmeta) {
    const rows = mdtaRows(u8, P.mmeta); infoRows.push(...rows);
    toggles.push({ id: 'mdta', label: 'Quitar los datos del dispositivo', detail: rows.length ? rows.map(r => r[0]).join(', ') : 'Bloque «meta» del teléfono o cámara.' });
  }
  const ids = MV.filter(f => f.k).map(f => f.id);
  if (P.udta || P.mmeta) toggles.push({ id: 'allUser', label: 'Quitar todos los metadatos de usuario', detail: 'Título, autor, ubicación y datos del dispositivo (udta y meta).', viewDetail: 'Título, autor, ubicación y otros datos del usuario', disables: ids });
  notes.push({ level: 'info', text: 'En videos MP4 y MOV editas los metadatos del contenedor sin recodificar: es casi instantáneo y no pierde calidad.' });
  return { kind: 'Video ' + (brand === 'qt  ' ? 'MOV (QuickTime)' : /^3g/.test(brand) ? '3GP' : 'MP4'), fields, toggles, infoRows, notes, internal: {},
    findings: imageFindings(c2pa, aiMarkers(blob), 'El video'),
    limits: ['La imagen y el sonido no se vuelven a codificar ni se tocan.', 'Los datos que el video lleva como pistas (por ejemplo, el GPS de algunas cámaras de acción o de coche) o dentro de los subtítulos no se tocan.', 'Si el teléfono guardó la ubicación en el bloque del dispositivo, se quita con «Quitar los datos del dispositivo», no con el campo de ubicación.'] };
}
async function mp4Write(src, model, ch, tg) {
  const { mini: u8, lay } = await mp4Mini(src);      // u8 = solo las cajas pequeñas; lay = dónde estaba cada una en el archivo original
  const og = b => { const x = lay.find(l => l.m === b.start); return { start: x.o, end: x.o + x.len }; };
  const P = mp4Parse(u8), moov = P.moov, m = u8.slice(moov.start, moov.end), dvm = new DataView(m.buffer, m.byteOffset, m.byteLength);
  if ('created' in ch || 'modified' in ch) mp4Walk(m, moov.hs, m.length, b => {
    if (!['mvhd', 'tkhd', 'mdhd'].includes(b.type)) return;
    const p = b.start + b.hs, v1 = m[p] === 1;
    for (const [id, o0, o1] of [['created', 4, 4], ['modified', 8, 12]]) if (id in ch) { const t = dtMp4(ch[id]); if (v1) dvm.setBigUint64(p + o1, BigInt(t)); else dvm.setUint32(p + o0, Math.min(t, 0xFFFFFFFF)); }
  });
  const textEdit = MV.some(f => f.k && f.id in ch), rebuild = textEdit || !!tg.allUser || (!!tg.xmp && P.uk.some(b => b.type === 'XMP_'));
  const kids = [];
  for (const b of mp4Boxes(m, moov.hs, m.length)) {
    if ((b.type === 'udta' && rebuild) || (b.type === 'meta' && (tg.mdta || tg.allUser))) continue;
    kids.push(m.subarray(b.start, b.end));
  }
  if (rebuild && !tg.allUser) {
    const MAN = new Set(MV.filter(f => f.k).map(f => f.k)), qt = [], it = [];
    for (const f of MV) {
      if (!f.k) continue;
      const v = f.id in ch ? ch[f.id] : mp4Value(u8, P, f);
      if (!v) continue;
      const t = TE.encode(v).subarray(0, 65535);
      if (f.k !== 'cprt') qt.push(mkBox(f.k, new Uint8Array([t.length >> 8, t.length & 255, 0x15, 0xC7]), t));
      it.push(mkBox(f.k, mkBox('data', new Uint8Array([0, 0, 0, 1, 0, 0, 0, 0]), t)));
    }
    const keep = P.uk.filter(b => b.type !== 'meta' && !MAN.has(b.type) && !(tg.xmp && b.type === 'XMP_')).map(b => u8.subarray(b.start, b.end));
    const old = P.items.filter(i => !MAN.has(i.type)).map(i => u8.subarray(i.start, i.end));
    const hdlr = mkBox('hdlr', new Uint8Array(8), binToBytes('mdir'), binToBytes('appl'), new Uint8Array(9));
    const meta = old.length || it.length ? [mkBox('meta', new Uint8Array(4), hdlr, mkBox('ilst', ...old, ...it))] : [];
    const all = [...keep, ...qt, ...meta];
    if (all.length) kids.push(mkBox('udta', ...all));
  }
  const nm = mkBox('moov', ...kids), edits = [{ ...og(moov), bytes: nm }];
  for (const b of P.top) { const k = mp4Uuid(u8, b); if ((k === 'xmp' && tg.xmp) || (k === 'c2pa' && tg.c2pa)) edits.push({ ...og(b), bytes: new Uint8Array(0) }); }
  edits.sort((a, b) => a.start - b.start);
  const map = off => off + edits.reduce((n, e) => n + (e.end <= off ? e.bytes.length - (e.end - e.start) : 0), 0);
  const dvn = new DataView(nm.buffer, nm.byteOffset, nm.byteLength);
  mp4Walk(nm, 8, nm.length, b => {          // las posiciones de los datos cambian si el moov cambia de tamaño
    if (b.type !== 'stco' && b.type !== 'co64') return;
    const p = b.start + b.hs, n = dvn.getUint32(p + 4), w = b.type === 'stco' ? 4 : 8;
    for (let i = 0; i < n; i++) { const o = p + 8 + i * w; if (w === 4) dvn.setUint32(o, map(dvn.getUint32(o))); else dvn.setBigUint64(o, BigInt(map(Number(dvn.getBigUint64(o))))); }
  });
  const parts = []; let cur = 0;
  for (const e of edits) { parts.push(src.slice(cur, e.start), e.bytes); cur = e.end; }
  parts.push(src.slice(cur));
  return { bytes: new Blob(parts) };   // Blob perezoso: el video original no se copia
}

/* ============================== detección ============================== */
const MIME = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', svgz: 'image/svg+xml', mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', '3gp': 'video/3gpp',
  odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet', odp: 'application/vnd.oasis.opendocument.presentation',
};
const HANDLERS = {
  ooxml: { read: ooxmlRead, write: ooxmlWrite },
  odf: { read: odfRead, write: odfWrite },
  pdf: { read: pdfRead, write: pdfWrite },
  jpeg: { read: jpegRead, write: jpegWrite },
  png: { read: pngRead, write: pngWrite },
  webp: { read: webpRead, write: webpWrite },
  gif: { read: gifRead, write: gifWrite },
  mp4: { read: mp4Read, write: mp4Write },
};
async function analyze(file, password) {
  if (!file.size) throw new Error('El archivo está vacío.');
  if (isMp4(new Uint8Array(await file.slice(0, 16).arrayBuffer()))) return { u8: file, handler: HANDLERS.mp4, model: await HANDLERS.mp4.read(file) };   // video: sin cargarlo entero
  const u8 = new Uint8Array(await file.arrayBuffer());
  if (!u8.length) throw new Error('El archivo está vacío.');
  const ext = extOf(file.name);
  let handler = null, zip = null;
  if (TD.decode(u8.subarray(0, 1024)).includes('%PDF-')) handler = HANDLERS.pdf;
  else if (u8[0] === 0xFF && u8[1] === 0xD8) handler = HANDLERS.jpeg;
  else if (PNG_SIG.every((b, i) => u8[i] === b)) handler = HANDLERS.png;
  else if (isWebp(u8)) handler = HANDLERS.webp;
  else if (isGif(u8)) handler = HANDLERS.gif;
  else if (isMp4(u8)) handler = HANDLERS.mp4;
  else if (u8[0] === 0x50 && u8[1] === 0x4B) {
    try { zip = await JSZip.loadAsync(u8); } catch (e) { throw new Error('El archivo ZIP está dañado o no se puede leer.'); }
    if (zip.file('[Content_Types].xml')) handler = HANDLERS.ooxml;
    else if (zip.file('mimetype') && (await zip.file('mimetype').async('string')).startsWith('application/vnd.oasis.opendocument.')) handler = HANDLERS.odf;
    else throw new Error('Es un ZIP, pero no un documento de Office ni de OpenDocument.');
  } else if (u8[0] === 0xD0 && u8[1] === 0xCF && u8[2] === 0x11 && u8[3] === 0xE0) {
    throw new Error('Este es un formato antiguo de Office (.doc, .xls, .ppt). Ábrelo y guárdalo como .docx, .xlsx o .pptx para poder editarlo aquí.');
  } else throw new Error(`Todavía no leo este formato${ext ? ' (.' + ext + ')' : ''}. Funciona con PDF, Word, Excel, PowerPoint, OpenDocument, JPG, PNG, WebP, GIF y video MP4 o MOV.`);
  const model = await handler.read(u8, zip, { password });
  return { u8, handler, model };
}

/* ============================== interfaz ============================== */
let S = null;                 // archivo abierto
let pending = null;           // PDF que espera contraseña
let fieldEls = {}, toggleEls = {};
const form = $('#form'), statusEl = $('#status');

function show(which) {
  $('#intro').hidden = which !== 'intro';
  $('#pw').hidden = which !== 'pw';
  $('#work').hidden = which !== 'work';
  $('#bar').hidden = which !== 'work';
}
function showAlert(kind, text) {
  const box = $('#alert');
  box.replaceChildren();
  if (text) box.append(h('p', { class: 'alert ' + kind }, text));
}

async function openFile(file, password) {
  Cracker.stop();
  showAlert('', '');
  try {
    const { u8, handler, model } = await analyze(file, password);
    pending = null;
    S = { file, u8, handler, model, mode: 'view', autoDone: false, base: { u8, model }, history: [], dirty: false, live: null };
    render(); offerMore();
    /* Si el PDF estaba cifrado pero se abrió sin que el usuario escribiera ninguna
       contraseña, es que solo traía restricciones de permisos (owner password), no
       una contraseña de apertura real: no hizo falta adivinar nada, así que se avisa
       claramente en vez de dejarlo mezclado entre los metadatos. */
    if (model.internal && model.internal.encrypted && !password) {
      showAlert('ok', 'Este PDF no tenía una contraseña de apertura: solo traía restricciones de uso (como no copiar, no imprimir o no editar). Por eso se abrió solo, sin necesidad de adivinar ninguna contraseña ni usar fuerza bruta. La copia que descargues ya no tendrá esas restricciones.');
    }
  } catch (e) {
    if (e && e.needPassword) { askPassword(file, e.wrong); return; }
    console.error(e);
    showAlert('err', e.message || 'No pude leer este archivo.');
    show(S ? 'work' : 'intro');
  }
}

/* pasar el archivo abierto a otra pestaña sin volver a subirlo */
const AUDIO_EXT = /^(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba|amr)$/;
function offerMore() {
  const box = $('#alsoact'), f = S.file, ext = extOf(f.name), mp4 = /MP4|MOV|3GP/.test(S.model.kind);
  const isPdf = /PDF/.test(S.model.kind), isImg = /^Imagen/.test(S.model.kind);
  const cur = () => (S.dirty ? new File([S.u8], f.name, { type: MIME[ext] || f.type }) : f);
  const acts = [];
  if (isImg || mp4) acts.push(['Ver calidad y comparar', () => { $('#m-qual').click(); window.__qual.load('A', cur()); }]);
  if (isPdf || isImg) acts.push([isPdf ? 'Usar en Herramientas PDF' : 'Convertir a PDF', () => { $('#m-tools').click(); window.__tools.add([cur()]); }]);
  acts.push(['Añadir al lote de limpieza', () => { $('#m-batch').click(); window.__batch.add([cur()]); }]);
  box.replaceChildren(h('span', null, 'Con este mismo archivo:'), ...acts.map(([t, fn]) => h('button', { type: 'button', class: 'btn', onclick: fn }, t)));
  if (S.dirty) box.append(h('span', { class: 'help', style: 'flex-basis:100%;margin:0' }, 'Se enviará la versión con tus cambios aplicados, no el original.'));
  box.hidden = false;
}
function askPassword(file, wrong) {
  Cracker.stop();
  Cracker.reset();
  pending = file;
  $('#pwname').textContent = file.name;
  $('#pwerr').textContent = wrong ? 'La contraseña no es correcta. Inténtalo de nuevo.' : '';
  $('#pwinput').value = '';
  show('pw');
  $('#pwinput').focus();
}
$('#pwform').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('#pwinput').value;
  if (pending && v) openFile(pending, v);
});
$('#pwcancel').addEventListener('click', () => { Cracker.stop(); pending = null; $('#pwinput').value = ''; showAlert('', ''); show(S ? 'work' : 'intro'); });

/* ============================== intentar recuperar la contraseña ============================== */
/* Prueba muchas contraseñas en paralelo, en Web Workers, enteramente en el navegador. */
const COMMON_PASSWORDS = (
  '123456,password,123456789,12345678,12345,qwerty,abc123,111111,123123,admin,letmein,welcome,monkey,dragon,'
  + '1234567,1234567890,000000,iloveyou,1q2w3e4r,qwertyuiop,123321,654321,666666,7777777,121212,1234,12345678910,'
  + 'password1,qwerty123,zaq12wsx,1qaz2wsx,abcd1234,asdfghjkl,qazwsx,password123,admin123,root,toor,master,'
  + 'michael,jennifer,hunter2,shadow,superman,princess,sunshine,football,baseball,basketball,soccer,'
  + 'trustno1,freedom,whatever,qwerty1,1qaz2wsx3edc,passw0rd,p@ssw0rd,letmein1,login,starwars,pokemon,'
  + 'contraseña,contrasena,clave,clave123,123456a,abcdef,a1b2c3,qweasd,asdasd,qwaszx,159357,987654321,'
  + '112233,1qaz@WSX,1234qwer,test123,test1234,changeme,default,guest,temp123,demo123,user123,'
  + 'universidad,estudiante,colombia,bogota,medellin,familia,amor1234,te_amo,mipassword,12341234,'
  + '11111111,88888888,99999999,00000000,696969,asdf1234,zxcvbnm,qazxsw2,1a2b3c4d,aaaaaa,abcabc,'
  + '123abc,1a2b3c,a12345,a123456,q1w2e3r4,qwer1234,1234qwerty,iloveyou1,iloveyou2,sweetheart,'
  + 'lovely,angel,summer,winter,spring,autumn,august,september,october,november,december,january,'
  + 'nicole,jessica,amanda,ashley,michelle,daniel,joshua,andrew,matthew,chris,charlie,thomas,'
  + 'maggie,jordan,hannah,taylor,hockey,killer,george,sophie,maria,jose,carlos,juan,pedro,luis,'
  + 'ana,laura,andrea,camila,valentina,santiago,sebastian,mateo,samuel,gabriel,alejandro,fernando,'
  + 'claveclave,12qwaszx,qwerty12,qwerty1234,1qazxsw2,zxcvbn,asdzxc,poiuyt,mnbvcx,plokij,'
  + 'nopassword,nopass,sinclave,sinpassword,mypassword,mypass123,passpass,secreto,secret,secret123'
).split(',');

const CHARSETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz'.split(''),
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
  digit: '0123456789'.split(''),
  sym: '!@#$%&*-_.'.split(''),
};
const BRUTE_CAP = 200000000n; /* tope duro de combinaciones a intentar en fuerza bruta */

/* Código que corre DENTRO del worker. Se concatena con el texto fuente de pdf-lib
   (tomado del <script id="lib-pdflib">) para formar un Blob que se ejecuta como script del worker;
   así PDFLib ya está definido como global cuando este código corre. */
const CRACK_WORKER_SRC = `
let fileBytes = null;
function idxToPassword(i, length, charset) {
  const C = BigInt(charset.length), chars = new Array(length);
  for (let pos = length - 1; pos >= 0; pos--) { chars[pos] = charset[Number(i % C)]; i = i / C; }
  return chars.join('');
}
async function tryOne(pwd) {
  try { await PDFLib.PDFDocument.load(fileBytes, { password: pwd, updateMetadata: false }); return true; }
  catch (e) { return false; }
}
onmessage = async (ev) => {
  const m = ev.data;
  if (m.type === 'init') { fileBytes = m.bytes; return; }
  if (m.type === 'words') {
    for (const w of m.words) {
      if (await tryOne(w)) { postMessage({ type: 'found', password: w }); return; }
    }
    postMessage({ type: 'done', count: m.words.length });
    return;
  }
  if (m.type === 'range') {
    let i = BigInt(m.start);
    for (let k = 0; k < m.count; k++, i++) {
      const pwd = idxToPassword(i, m.length, m.charset);
      if (await tryOne(pwd)) { postMessage({ type: 'found', password: pwd }); return; }
    }
    postMessage({ type: 'done', count: m.count });
  }
};
`;

const Cracker = (() => {
  let workers = [], blobUrl = null, running = false, tried = 0, startTime = 0, total = null, foundPw = null;
  let mode = null, wordQueue = [], wordChunk = 20, bruteLen = 1, bruteEnd = 1, bruteCharset = [], bruteIdx = 0n, bruteLenTotal = 0n;
  let tickTimer = null, idleCount = 0;

  function fmtInt(n) { return (typeof n === 'bigint' ? n : BigInt(Math.floor(n))).toLocaleString('es-CO'); }
  function fmtSecs(s) {
    if (!isFinite(s) || s < 0) return '—';
    if (s < 60) return Math.ceil(s) + ' s';
    if (s < 3600) return Math.round(s / 60) + ' min';
    if (s < 86400) return Math.round(s / 3600) + ' h';
    return Math.round(s / 86400) + ' días';
  }

  function makeWorker() {
    if (!blobUrl) {
      const libSrc = document.getElementById('lib-pdflib').textContent;
      blobUrl = URL.createObjectURL(new Blob([libSrc, ';\n', CRACK_WORKER_SRC], { type: 'text/javascript' }));
    }
    const w = new Worker(blobUrl);
    w.onmessage = onWorkerMessage;
    w.onerror = () => { /* se ignora: ese hilo deja de recibir más trabajo */ };
    return w;
  }

  function onWorkerMessage(ev) {
    const m = ev.data;
    if (!running) return;
    if (m.type === 'found') { finish(m.password); return; }
    if (m.type === 'done') { tried += m.count; feed(ev.target); }
  }

  /* Le da más trabajo a un worker concreto; si ya no queda nada para nadie, se acabó sin encontrarla */
  function feed(w) {
    if (!running) return;
    if (mode === 'dict') {
      if (!wordQueue.length) { markIdle(); return; }
      const batch = wordQueue.splice(0, wordChunk);
      w.postMessage({ type: 'words', words: batch });
    } else {
      while (bruteIdx >= bruteLenTotal && bruteLen <= bruteEnd) {
        bruteLen++;
        bruteIdx = 0n;
        bruteLenTotal = bruteLen <= bruteEnd ? BigInt(bruteCharset.length) ** BigInt(bruteLen) : 0n;
      }
      if (bruteLen > bruteEnd) { markIdle(); return; }
      const count = Number(bruteLenTotal - bruteIdx < 10n ? bruteLenTotal - bruteIdx : 10n);
      w.postMessage({ type: 'range', start: bruteIdx.toString(), count, length: bruteLen, charset: bruteCharset });
      bruteIdx += BigInt(count);
    }
  }
  function markIdle() {
    idleCount++;
    if (idleCount >= workers.length) exhausted();
  }
  function exhausted() {
    if (!running) return;
    running = false;
    clearInterval(tickTimer);
    for (const w of workers) w.terminate();
    workers = [];
    $('#crackstop').hidden = true;
    $('#crackstart').hidden = false;
    $('#crackstatus').textContent += ' · Ninguna coincidió. Prueba con otra lista o amplía la fuerza bruta.';
  }

  function finish(password) {
    running = false;
    foundPw = password;
    clearInterval(tickTimer);
    for (const w of workers) w.terminate();
    workers = [];
    $('#crackstop').hidden = true;
    $('#crackstart').hidden = false;
    $('#crackstart').textContent = 'Empezar a probar';
    $('#crackfound').hidden = false;
    $('#crackfound').textContent = `¡Contraseña encontrada! «${password}». Abriendo el archivo…`;
    $('#pwinput').value = password;
    $('#pwerr').textContent = '';
    setTimeout(async () => {
      if (!pending) return;
      await openFile(pending, password);
      /* openFile limpia el aviso al abrir; lo ponemos después para que la contraseña
         encontrada quede visible y no se pierda al pasar a la vista de edición. */
      showAlert('ok', `La contraseña de este archivo es: «${password}». Anótala en un lugar seguro: el archivo original la sigue pidiendo, aunque la copia que descargues de aquí ya no.`);
    }, 900);
  }

  function tick() {
    if (!running) return;
    const secs = (Date.now() - startTime) / 1000;
    const speed = secs > 0 ? tried / secs : 0;
    const prog = $('#crackprog'), bar = $('#crackbar'), status = $('#crackstatus');
    prog.hidden = false;
    if (mode === 'dict' && total != null) {
      const pct = total ? Math.min(100, (tried / total) * 100) : 0;
      bar.style.width = pct.toFixed(1) + '%';
      const left = total - tried;
      status.textContent = `Probadas ${fmtInt(tried)} de ${fmtInt(total)} (${pct.toFixed(0)} %) · ${fmtInt(Math.round(speed))}/seg`
        + (speed > 0 ? ` · quedan ~${fmtSecs(left / speed)}` : '');
    } else {
      const pct = total && total > 0n ? Math.min(100, Number((BigInt(tried) * 1000n) / total) / 10) : 0;
      bar.style.width = pct + '%';
      const remaining = total != null ? Number(total) - tried : null;
      status.textContent = `Probadas ${fmtInt(tried)} de ${total != null ? fmtInt(total) : '…'} combinaciones`
        + ` (longitud actual: ${Math.min(bruteLen, bruteEnd)}) · ${fmtInt(Math.round(speed))}/seg`
        + (speed > 0 && remaining != null ? ` · quedan ~${fmtSecs(remaining / speed)}` : '');
    }
  }

  function startWith(numWorkers) {
    running = true; tried = 0; startTime = Date.now(); foundPw = null; idleCount = 0;
    $('#crackfound').hidden = true;
    $('#crackstart').hidden = true;
    $('#crackstop').hidden = false;
    $('#crackprog').hidden = false;
    $('#pwerr').textContent = '';
    workers = [];
    (async () => {
      const bytes = new Uint8Array(await pending.arrayBuffer());
      for (let i = 0; i < numWorkers; i++) {
        const w = makeWorker();
        w.postMessage({ type: 'init', bytes }); /* postMessage clona el Uint8Array: cada worker recibe su propia copia */
        workers.push(w);
      }
      if (!running) return; /* se detuvo mientras se leía el archivo */
      workers.forEach(w => feed(w));
      tickTimer = setInterval(tick, 300);
      tick();
    })();
  }

  function numWorkers() { return Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4))); }

  return {
    reset() {
      running = false; tried = 0; total = null; foundPw = null;
      $('#crackprog').hidden = true; $('#crackfound').hidden = true;
      $('#crackstop').hidden = true; $('#crackstart').hidden = false;
      $('#crackstart').disabled = false; $('#crackstart').textContent = 'Empezar a probar';
    },
    stop() {
      if (!running && !workers.length) return;
      running = false;
      clearInterval(tickTimer);
      for (const w of workers) w.terminate();
      workers = [];
      $('#crackstop').hidden = true;
      $('#crackstart').hidden = false;
    },
    isRunning() { return running; },
    startDictionary(words) {
      mode = 'dict';
      wordQueue = words.slice();
      total = wordQueue.length;
      startWith(Math.min(numWorkers(), Math.max(1, Math.ceil(total / 20))));
    },
    startBrute(charset, minLen, maxLen) {
      mode = 'brute';
      bruteCharset = charset; bruteLen = minLen; bruteEnd = maxLen; bruteIdx = 0n;
      bruteLenTotal = BigInt(charset.length) ** BigInt(bruteLen);
      total = 0n;
      for (let L = minLen; L <= maxLen; L++) total += BigInt(charset.length) ** BigInt(L);
      startWith(numWorkers());
    },
  };
})();

/* ---------- pestañas y controles del panel de recuperación ---------- */
function setCrackTab(which) {
  $('#tab-dict').setAttribute('aria-pressed', String(which === 'dict'));
  $('#tab-brute').setAttribute('aria-pressed', String(which === 'brute'));
  $('#mode-dict').hidden = which !== 'dict';
  $('#mode-brute').hidden = which !== 'brute';
  updateCrackEstimate();
}
$('#tab-dict').addEventListener('click', () => setCrackTab('dict'));
$('#tab-brute').addEventListener('click', () => setCrackTab('brute'));

async function readWordlist() {
  const words = new Set();
  if ($('#commonpw').checked) for (const w of COMMON_PASSWORDS) words.add(w);
  const f = $('#wordfile').files[0];
  if (f) {
    const text = await f.text();
    for (let line of text.split(/\r\n|\r|\n/)) { line = line.trim(); if (line) words.add(line); }
  }
  return [...words];
}
function activeCharset() {
  let cs = [];
  if ($('#cs-lower').checked) cs = cs.concat(CHARSETS.lower);
  if ($('#cs-upper').checked) cs = cs.concat(CHARSETS.upper);
  if ($('#cs-digit').checked) cs = cs.concat(CHARSETS.digit);
  if ($('#cs-sym').checked) cs = cs.concat(CHARSETS.sym);
  return cs;
}
function bruteTotal(cs, min, max) {
  let t = 0n;
  for (let L = min; L <= max; L++) t += BigInt(cs.length) ** BigInt(L);
  return t;
}
async function updateCrackEstimate() {
  const dict = $('#tab-dict').getAttribute('aria-pressed') === 'true';
  if (dict) {
    const n = (await readWordlist()).length;
    $('#dictcount').textContent = n ? `Se probarán ${n.toLocaleString('es-CO')} contraseñas.` : 'Selecciona un archivo o deja marcada la lista común para empezar.';
    $('#crackstart').disabled = n === 0;
  } else {
    const cs = activeCharset();
    const min = Math.max(1, parseInt($('#len-min').value, 10) || 1);
    const max = Math.max(min, parseInt($('#len-max').value, 10) || min);
    if (!cs.length) { $('#brutecount').textContent = 'Marca al menos un tipo de carácter.'; $('#crackstart').disabled = true; return; }
    const t = bruteTotal(cs, min, max);
    const human = t.toLocaleString('es-CO');
    if (t > BRUTE_CAP) {
      $('#brutecount').innerHTML = `Son <b>${human}</b> combinaciones: demasiadas para probarlas todas aquí. Reduce la longitud máxima, usa menos tipos de carácter, o prueba con una lista de palabras.`;
      $('#crackstart').disabled = true;
    } else {
      $('#brutecount').innerHTML = `Se probarán hasta <b>${human}</b> combinaciones (longitud ${min} a ${max}).`;
      $('#crackstart').disabled = false;
    }
  }
}
for (const id of ['wordfile', 'commonpw']) $('#' + id).addEventListener('change', updateCrackEstimate);
for (const id of ['cs-lower', 'cs-upper', 'cs-digit', 'cs-sym', 'len-min', 'len-max']) $('#' + id).addEventListener('input', updateCrackEstimate);
updateCrackEstimate();

$('#crackstart').addEventListener('click', async () => {
  const dict = $('#tab-dict').getAttribute('aria-pressed') === 'true';
  if (dict) {
    const words = await readWordlist();
    if (!words.length) return;
    Cracker.startDictionary(words);
  } else {
    const cs = activeCharset();
    const min = Math.max(1, parseInt($('#len-min').value, 10) || 1);
    const max = Math.max(min, parseInt($('#len-max').value, 10) || min);
    if (!cs.length || bruteTotal(cs, min, max) > BRUTE_CAP) return;
    Cracker.startBrute(cs, min, max);
  }
});
$('#crackstop').addEventListener('click', () => {
  Cracker.stop();
  $('#crackstatus').textContent += ' · Detenido.';
});

/* ---------- nombres para la vista de solo lectura ---------- */
const VIEW_NAMES = {
  totalTime: 'Tiempo total de edición', duration: 'Tiempo total de edición', authors: 'Nombres en comentarios y cambios',
  thumb: 'Miniatura de vista previa', template: 'Plantilla enlazada', printed: 'Datos de impresión', xmp: 'Bloque XMP',
  gps: 'Ubicación GPS', iptc: 'Datos IPTC / Photoshop', comment: 'Comentarios JPEG', text: 'Texto incrustado',
  exif: 'EXIF', time: 'Fecha de última modificación', invisible: 'Caracteres invisibles en el texto', utm: 'Rastros de seguimiento en los enlaces',
  rsid: 'Identificadores de sesiones de edición', annotAuthors: 'Autores de las anotaciones', media: 'Metadatos de imágenes incrustadas', c2pa: 'Credenciales de contenido (C2PA)',
};
function viewName(t) {
  if (/^(custom|ud):/.test(t.id)) return 'Propiedad personalizada «' + t.id.replace(/^[a-z]+:/, '') + '»';
  if (t.id.startsWith('extra:')) return 'Campo adicional «' + t.id.slice(6) + '»';
  if (t.sub === 'xmp') return 'Propiedad XMP «' + t.xmpName + '»';
  return VIEW_NAMES[t.id] || t.label;
}
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function fmtDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(v || '');
  return m ? `${+m[3]} ${MESES[+m[2] - 1]} ${m[1]}, ${m[4]}:${m[5]}:${m[6]}` : v;
}
function viewItem(label, value, wide, help) {
  const empty = value == null || value === '';
  return h('div', { class: 'item' + (wide ? ' wide' : '') },
    h('dt', {}, label),
    h('dd', { class: empty ? 'empty' : '' }, empty ? 'Sin metadatos' : value),
    !empty && help ? h('p', { class: 'help' }, help) : null);
}

/* ---------- vista de solo lectura ---------- */
function renderView(m) {
  const box = $('#view');
  box.replaceChildren();
  const order = [];
  for (const f of m.fields) if (!order.includes(f.group)) order.push(f.group);
  for (const g of order)
    box.append(h('section', { class: 'group' }, h('h2', {}, g),
      h('dl', { class: 'grid' }, m.fields.filter(f => f.group === g).map(f =>
        viewItem(f.label, f.type === 'date' ? fmtDate(f.value) : f.value, f.long, f.type === 'date' ? f.help : null)))));
  const hidden = m.toggles.filter(t => t.id !== 'exifAll' && !t.sub);
  const xp = m.toggles.filter(t => t.sub === 'xmp');
  box.append(h('section', { class: 'group' }, h('h2', {}, 'Datos ocultos'),
    hidden.length
      ? h('dl', { class: 'grid' }, hidden.map(t => viewItem(viewName(t), t.viewDetail || t.detail || 'Presente', true)))
      : h('p', { class: 'empty-note' }, 'No se encontraron datos ocultos adicionales.')));
  if (xp.length) box.append(h('section', { class: 'group' }, h('h2', {}, 'Propiedades del XMP (' + xp.length + ')'),
    h('p', { class: 'help' }, 'Cada dato que guarda el bloque XMP. Con «Editar» puedes quitarlos uno a uno.'),
    h('dl', { class: 'grid' }, xp.map(t => viewItem(t.label, t.detail, true)))));
}

/* ---------- formulario de edición ---------- */
function fieldNode(f) {
  const id = 'f-' + f.id;
  const input = f.long ? h('textarea', { id, rows: 3 }) : h('input', { id, type: f.type === 'date' ? 'datetime-local' : f.type === 'number' ? 'number' : 'text' });
  if (f.type === 'date') input.step = 1;
  if (f.type === 'number') { input.min = 0; input.step = 1; }
  input.value = f.value;
  input.placeholder = 'Sin metadatos';
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('spellcheck', 'false');
  fieldEls[f.id] = input;
  return h('div', { class: 'field' + (f.long ? ' wide' : ''), 'data-id': f.id }, h('label', { for: id }, f.label), input, f.help && h('p', { class: 'help' }, f.help), f.id === 'totalTime' ? h('p', { class: 'help', id: 'tt-warn', hidden: true }) : null);
}
function toggleNode(t) {
  const cb = h('input', { type: 'checkbox', id: 't-' + t.id });
  toggleEls[t.id] = cb;
  cb.addEventListener('change', () => {
    for (const id of t.disables || []) if (fieldEls[id]) fieldEls[id].disabled = cb.checked;
  });
  return h('label', { class: 'check' }, cb, h('span', {}, h('strong', {}, t.label), t.detail ? h('small', {}, trunc(t.detail, 260)) : null));
}
function protectFieldset() {
  const already = S.model.internal && S.model.internal.encrypted;
  const on = h('input', { type: 'checkbox', id: 'protect-on' });
  const pw1 = h('input', { type: 'password', id: 'protect-pw', autocomplete: 'new-password' });
  const pw2 = h('input', { type: 'password', id: 'protect-pw2', autocomplete: 'new-password' });
  const wrap = h('div', { class: 'grid', id: 'protect-fields', hidden: true },
    h('div', { class: 'field' }, h('label', { for: 'protect-pw' }, 'Nueva contraseña'), pw1),
    h('div', { class: 'field' }, h('label', { for: 'protect-pw2' }, 'Repetirla'), pw2));
  on.addEventListener('change', () => { wrap.hidden = !on.checked; if (!on.checked) { pw1.value = ''; pw2.value = ''; } refresh(); });
  pw1.addEventListener('input', refresh);
  pw2.addEventListener('input', refresh);
  return h('fieldset', { class: 'group' },
    h('legend', {}, 'Contraseña del PDF'),
    h('label', { class: 'check' }, on, h('span', {},
      h('strong', {}, already ? 'Reemplazar lo que tenía por una contraseña nueva' : 'Ponerle una contraseña de apertura'),
      h('small', {}, 'El PDF que descargues pedirá esta contraseña para abrirse. Si la pierdes, nadie —ni esta página— podrá volver a abrir esa copia.'))),
    wrap);
}
function addFieldRow(m, grid) {
  const inp = h('input', { type: 'text', id: 'newfield', placeholder: 'Nombre del campo (p. ej. Departamento)', maxLength: 64, autocomplete: 'off', spellcheck: false });
  const msg = h('p', { class: 'help', role: 'status' });
  const add = () => {
    const name = inp.value.trim().replace(/\s+/g, ' ');
    const taken = new Set(PDF_INFO.map(f => f.key.toLowerCase()).concat(m.fields.filter(f => f.extra).map(f => f.key.toLowerCase())));
    if (!name) { msg.textContent = 'Escribe un nombre para el campo.'; inp.focus(); return; }
    if (!PDF_KEY_OK.test(name)) { msg.textContent = 'Usa solo letras sin tilde, números, espacios, guiones, puntos o «_» (máximo 64).'; inp.focus(); return; }
    if (taken.has(name.toLowerCase())) { msg.textContent = 'Ya existe un campo con ese nombre.'; inp.focus(); return; }
    const f = { id: 'x:' + name, key: name, label: name, group: PDF_EXTRA_GROUP, extra: true, added: true, value: '' };
    m.fields.push(f); grid.append(fieldNode(f)); inp.value = ''; msg.textContent = 'Campo «' + name + '» añadido: escribe su valor.';
    fieldEls[f.id].focus();
  };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  return h('div', { class: 'addfield' }, h('label', { for: 'newfield' }, 'Añadir un campo nuevo'),
    h('div', { class: 'addrow' }, inp, h('button', { type: 'button', class: 'btn', onclick: add }, 'Añadir campo')), msg,
    h('p', { class: 'help' }, 'Para quitar un campo, déjalo vacío.'));
}
function renderEdit(m) {
  form.replaceChildren();
  const pdf = m.kind === 'Documento PDF';
  m.fields = m.fields.filter(f => !f.added || f.value);                 // los añadidos y no guardados se descartan al volver a dibujar
  const order = [];
  for (const f of m.fields) if (!order.includes(f.group)) order.push(f.group);
  if (pdf && !order.includes(PDF_EXTRA_GROUP)) order.push(PDF_EXTRA_GROUP);
  for (const g of order) {
    const grid = h('div', { class: 'grid' }, m.fields.filter(f => f.group === g).map(fieldNode));
    form.append(h('fieldset', { class: 'group' }, h('legend', {}, g),
      pdf && g === PDF_EXTRA_GROUP ? h('p', { class: 'help' }, 'Campos propios del documento, fuera de los estándar. Puedes cambiarlos, vaciarlos para quitarlos o crear otros.') : null,
      grid, pdf && g === PDF_EXTRA_GROUP ? addFieldRow(m, grid) : null));
  }
  const main = m.toggles.filter(t => !t.sub), xp = m.toggles.filter(t => t.sub === 'xmp');
  const checks = main.map(t => {
    const node = toggleNode(t);
    if (t.id !== 'xmp' || !xp.length) return node;
    const box = h('div', { class: 'checks subchecks' }, xp.map(toggleNode));
    const det = h('details', { class: 'xmpprops' }, h('summary', {}, 'O quitar solo algunas propiedades del XMP (' + xp.length + ')'), box);
    toggleEls.xmp.addEventListener('change', () => { for (const s of xp) { toggleEls[s.id].disabled = toggleEls.xmp.checked; } det.classList.toggle('off', toggleEls.xmp.checked); });
    return [node, det];
  }).flat();
  form.append(h('fieldset', { class: 'group' }, h('legend', {}, 'Datos ocultos que puedes quitar'),
    m.toggles.length ? h('div', { class: 'checks' }, checks) : h('p', { class: 'empty-note' }, 'No hay datos ocultos adicionales que quitar.')));
  if (m.kind === 'Documento PDF') form.append(protectFieldset());
}

/* ---------- datos técnicos y límites ---------- */
function renderExtra(m, edit) {
  const extra = $('#extra');
  extra.replaceChildren();
  const blocks = m.infoBlocks || [];
  if (m.infoRows.length || blocks.length) {
    extra.append(h('details', { class: 'box', open: !edit }, h('summary', {}, edit ? 'Ver todo lo que contiene (solo lectura)' : 'Todos los datos técnicos del archivo'), h('div', { class: 'inner' },
      m.infoRows.length ? h('dl', { class: 'rows' }, m.infoRows.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])) : null,
      blocks.map(b => h('div', {}, h('p', {}, h('strong', {}, b.title)), h('pre', { class: 'raw' }, trunc(b.pre, 20000)))))));
  } else if (!edit) extra.append(h('p', { class: 'empty-note' }, 'No hay más datos técnicos en este archivo.'));
  if (edit && m.limits && m.limits.length)
    extra.append(h('details', { class: 'box limits' }, h('summary', {}, 'Qué no se modifica'), h('div', { class: 'inner' }, h('ul', {}, m.limits.map(l => h('li', {}, l))))));
}

function render() {
  const m = S.model, edit = S.mode === 'edit';
  fieldEls = {}; toggleEls = {};
  $('#kind').textContent = m.kind;
  $('#fname').textContent = S.file.name;
  $('#fsize').textContent = fmtSize(byteLen(S.u8)) + (S.dirty ? ' · con cambios aplicados' : '');
  $('#notes').replaceChildren(...[...m.notes, ...(m.hint ? [{ level: 'info', text: m.hint }] : [])].map(n => h('p', { class: 'note ' + n.level }, n.text)));
  $('#view').hidden = edit;
  form.hidden = !edit;
  if (edit) renderEdit(m); else renderView(m);
  renderExtra(m, edit);
  renderTraces(m, edit);
  show('work');
  updateBar();
  window.scrollTo({ top: 0 });
}

function updateTtHelp() {
  const box = $('#tt-warn'), el = fieldEls.totalTime;
  if (!box || !el) return;
  const norm = id => (fieldEls[id] && !fieldEls[id].disabled ? normDT(fieldEls[id].value) : '');
  const c = norm('created'), m = norm('modified');
  const span = c && m ? Math.round((Date.parse(m + 'Z') - Date.parse(c + 'Z')) / 60000) : null;
  const t = el.disabled || el.value.trim() === '' ? null : Math.round(Number(el.value));
  let msg = '', bad = false;
  if (span != null && span >= 0) msg = `Entre la creación y la última modificación pasaron ${fmtSpan(span)}: ese es el techo realista del tiempo de edición.`;
  if (span != null && span < 0) { msg = 'La última modificación es anterior a la creación: revisa las fechas.'; bad = true; }
  else if (t != null && span != null && t > span + 1) { msg = `Ojo: ${fmtSpan(t)} de edición no cabe entre la creación y la última modificación (${fmtSpan(span)}). Es una incoherencia que quien revise el archivo puede notar. Ajusta el tiempo o las fechas.`; bad = true; }
  box.hidden = !msg; box.textContent = msg; box.classList.toggle('warnline', bad);
}
function focusField(id) {
  const el = fieldEls[id];
  if (!el) return;
  const box = el.closest('.field');
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.focus({ preventScroll: true });
  if (box) { box.classList.add('flash'); setTimeout(() => box.classList.remove('flash'), 2200); }
}
function renderTraces(m, edit) {
  const box = $('#traces');
  box.replaceChildren();
  const live = edit && S.live ? S.live : null;
  const list = (live ? live.findings : m.findings) || [];
  if (!list.length) return;
  const LBL = { flag: 'Delata', hint: 'Posible pista', info: 'Dato', ok: 'Sin rastro' };
  const rank = { flag: 0, hint: 1, info: 2, ok: 3 };
  const sorted = list.map((f, i) => [f, i]).sort((a, b) => rank[a[0].level] - rank[b[0].level] || a[1] - b[1]).map(x => x[0]);
  const bad = l => (l || []).filter(f => f.level === 'flag' || f.level === 'hint');
  const baseTitles = new Set(bad(m.findings).map(f => f.title));
  const nowTitles = new Set(bad(list).map(f => f.title));
  const resolved = live ? bad(m.findings).filter(f => !nowTitles.has(f.title)) : [];
  box.append(h('section', { class: 'group traces' },
    h('h2', {}, 'Rastros de origen'),
    h('p', { class: 'help lead' }, '¿Se nota que lo hizo un programa o una IA? Estas son las pistas que alguien podría usar para deducirlo. Son indicios, no pruebas: un archivo normal también puede tener alguna. «Delata» pesa más que «Posible pista».'),
    edit ? h('p', { class: 'livenote' }, live ? 'Esta lista ya incluye tus cambios pendientes: se actualiza sola mientras editas.' : 'Cuando edites un campo o marques una opción, esta lista se actualiza sola para mostrar cómo quedaría.') : null,
    resolved.length ? h('div', { class: 'resolved', role: 'status' }, h('strong', {}, resolved.length === 1 ? 'Con tus cambios se resuelve 1 rastro:' : `Con tus cambios se resuelven ${resolved.length} rastros:`), h('ul', {}, resolved.map(f => h('li', {}, trunc(f.title, 120))))) : null,
    h('ul', { class: 'tracelist' }, sorted.map(f => {
      const cb = f.fix && toggleEls[f.fix];
      let btn = null;
      if (cb) {
        btn = h('button', { type: 'button', class: 'linkbtn' });
        const sync = () => { btn.textContent = cb.checked ? 'Marcado: se quitará (clic para desmarcar)' : 'Marcar para quitarlo'; };
        btn.addEventListener('click', () => { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change', { bubbles: true })); sync(); });
        sync();
      }
      const fld = f.field || ((m.fields.find(x => f.title.includes('«' + x.label + '»')) || {}).id);
      const go = edit && fld && fieldEls[fld] ? h('button', { type: 'button', class: 'linkbtn gofield', onclick: () => focusField(fld) }, 'Ir al campo «' + (m.fields.find(x => x.id === fld) || {}).label + '»') : null;
      const isNew = live && (f.level === 'flag' || f.level === 'hint') && !baseTitles.has(f.title);
      return h('li', { class: 'trace ' + f.level },
        h('span', { class: 'chip' }, LBL[f.level]),
        h('div', { class: 'tb' },
          h('strong', {}, f.title, isNew ? h('span', { class: 'newtag' }, 'Nuevo') : null),
          f.text ? h('p', {}, f.text) : null,
          f.sample ? h('p', {}, h('span', { class: 'sample' }, f.sample)) : null,
          f.todo && f.level !== 'ok' && f.level !== 'info' ? h('p', { class: 'todo' }, h('b', {}, 'Qué hacer: '), f.todo) : null,
          (btn && edit) || go ? h('p', {}, edit ? btn : null, go) : null,
          f.fix && !edit ? h('p', {}, 'Pulsa «Editar» para poder quitarlo.') : null,
          !f.fix && !fld && !edit && f.todo && (f.level === 'flag' || f.level === 'hint') ? h('p', {}, 'Pulsa «Editar» para poder cambiarlo.') : null));
    }))));
}
function updateBar() {
  const edit = S.mode === 'edit';
  $('#btns-view').hidden = edit;
  $('#btns-edit').hidden = !edit;
  $('#foot').hidden = !edit;
  if (edit) refresh();
  else { statusEl.classList.remove('bad'); statusEl.textContent = 'Solo lectura. Pulsa «Editar» si quieres cambiar algo.'; }
}

/* Lee el formulario y devuelve solo lo que cambió */
function collect() {
  const changes = {}, toggles = {}, errors = [];
  for (const f of S.model.fields) {
    const el = fieldEls[f.id];
    if (!el || el.disabled) continue;
    if (el.validity && (el.validity.badInput || el.validity.rangeUnderflow || el.validity.stepMismatch)) { errors.push(f.label); continue; }
    const raw = el.value;
    if (f.type === 'date') {
      if (normDT(raw) === normDT(f.value)) continue;
      changes[f.id] = normDT(raw);
    } else if (f.type === 'number') {
      const nv = raw.trim() === '' ? '' : String(Math.round(Number(raw)));
      if (nv === String(f.value || '').trim()) continue;
      changes[f.id] = nv;
    } else {
      if (nl(raw) === nl(f.value)) continue;
      changes[f.id] = cleanText(raw).trim();
    }
  }
  for (const t of S.model.toggles) if (toggleEls[t.id] && toggleEls[t.id].checked && !toggleEls[t.id].disabled) toggles[t.id] = true;
  return { changes, toggles, errors };
}
function collectProtect() {
  const on = $('#protect-on');
  if (!on || !on.checked) return { enabled: false };
  const pw1 = $('#protect-pw').value, pw2 = $('#protect-pw2').value;
  if (!pw1) return { enabled: true, password: '', error: 'Escribe la nueva contraseña del PDF.' };
  if (pw1 !== pw2) return { enabled: true, password: '', error: 'Las dos contraseñas no coinciden.' };
  return { enabled: true, password: pw1 };
}
function pendingCount() {
  if (!S || S.mode !== 'edit') return 0;
  const { changes, toggles } = collect();
  const protect = collectProtect();
  return Object.keys(changes).length + Object.keys(toggles).length + (protect.enabled && protect.password ? 1 : 0);
}
const confirmDiscard = async () => (pendingCount() === 0 && !(S && S.dirty)) || Visor.ui.confirm('Tienes cambios sin descargar. ¿Descartarlos?', { ok: 'Descartar', danger: true });

function refresh() {
  if (!S || S.mode !== 'edit') return;
  updateTtHelp();
  const { changes, toggles, errors } = collect();
  const protect = collectProtect();
  for (const f of S.model.fields) {
    const box = form.querySelector(`.field[data-id="${f.id}"]`);
    if (box) box.classList.toggle('changed', f.id in changes);
  }
  if (protect.error) errors.push('contraseña nueva');
  const n = Object.keys(changes).length + Object.keys(toggles).length + (protect.enabled && protect.password ? 1 : 0);
  statusEl.classList.toggle('bad', errors.length > 0);
  statusEl.textContent = protect.error ? protect.error
    : errors.length ? `Revisa «${errors[0]}»: el valor no es válido.`
    : n === 0 ? (S.dirty ? 'Cambios aplicados; falta descargar la copia' : 'Sin cambios todavía') : n === 1 ? '1 cambio pendiente' : `${n} cambios pendientes`;
  $('#dl').disabled = (n === 0 && !S.dirty) || errors.length > 0;
  $('#apply').disabled = n === 0 || errors.length > 0 || !!protect.error;
  if (n === 0 || errors.length) { if (S.live) { S.live = null; renderTraces(S.model, true); } previewSeq++; }
  else schedulePreview();
}

/* Vista previa en vivo: genera la copia en memoria con los cambios pendientes, la vuelve a leer
   y muestra sus rastros. No descarga nada ni modifica S.u8. */
let previewSeq = 0, previewTimer = null;
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(runPreview, 450);
}
async function runPreview() {
  if (!S || S.mode !== 'edit') return;
  const { changes, toggles, errors } = collect();
  if (errors.length || (!Object.keys(changes).length && !Object.keys(toggles).length)) return;
  const my = ++previewSeq;
  try {
    const out = await S.handler.write(S.u8, S.model, changes, toggles, { enabled: false });
    const chk = await S.handler.read(out.bytes, null);
    if (my !== previewSeq || !S || S.mode !== 'edit') return;
    S.live = { findings: chk.findings || [] };
    renderTraces(S.model, true);
  } catch (e) {
    if (my === previewSeq) { S.live = null; renderTraces(S.model, true); }
  }
}

form.addEventListener('input', e => {
  if (S && S.model.autoToggle && !S.autoDone && e.target.closest('.field') && !e.target.closest('.addfield')) {
    const cb = toggleEls[S.model.autoToggle];
    if (cb) { cb.checked = true; S.autoDone = true; }
  }
  refresh();
});
form.addEventListener('change', refresh);

$('#edit').addEventListener('click', () => {
  showAlert('', '');
  S.mode = 'edit';
  S.autoDone = false;
  render();
  const first = form.querySelector('input:not([type=checkbox]),textarea');
  if (first) first.focus({ preventScroll: true });
});
$('#cancel').addEventListener('click', async () => {
  if (!(await confirmDiscard())) return;
  showAlert('', '');
  S.mode = 'view';
  render();
});
$('#wipe').addEventListener('click', () => {
  for (const f of S.model.fields) fieldEls[f.id].value = '';
  for (const t of S.model.toggles) { toggleEls[t.id].checked = true; for (const id of t.disables || []) if (fieldEls[id]) fieldEls[id].disabled = true; }
  if (toggleEls.xmp) toggleEls.xmp.dispatchEvent(new Event('change'));
  S.autoDone = true;
  refresh();
  statusEl.textContent += ' · Ojo: un archivo sin ningún dato también se nota; revisa los «Rastros de origen» abajo.';
});
$('#aionly').addEventListener('click', () => {
  const ids = ['invisible', 'utm', 'rsid', 'media', 'c2pa', 'thumb', 'annotAuthors'];
  let n = 0;
  for (const t of S.model.toggles) if (ids.includes(t.id) && toggleEls[t.id]) { toggleEls[t.id].checked = true; n++; }
  refresh();
  statusEl.textContent += n ? ` · Marqué ${n} ${n === 1 ? 'opción' : 'opciones'} de limpieza de rastros de IA.` : ' · No encontré rastros de IA que se puedan quitar con esta opción.';
});

async function sha256(bytes) {
  try { if (typeof Blob !== 'undefined' && bytes instanceof Blob) { if (bytes.size > 64e6) return ''; bytes = await bytes.arrayBuffer(); }
    const d = await crypto.subtle.digest('SHA-256', bytes); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join(''); } catch (e) { return ''; }
}
const LVL = { flag: 'DELATA', hint: 'POSIBLE PISTA', info: 'DATO', ok: 'SIN RASTRO' };
async function buildReport({ name, outName, changes, toggles, chk, inBytes, outBytes }) {
  const L = [];
  const when = new Date().toLocaleString('es');
  L.push('INFORME DE LIMPIEZA DE METADATOS', '='.repeat(34), '', `Fecha: ${when}`, `Archivo original: ${name} (${fmtSize(byteLen(inBytes))})`, `Copia generada: ${outName} (${fmtSize(byteLen(outBytes))})`);
  const h1 = await sha256(inBytes), h2 = await sha256(outBytes);
  if (h1) L.push(`SHA-256 original: ${h1}`, `SHA-256 copia:    ${h2}`);
  else if (byteLen(inBytes) > 64e6) L.push('SHA-256: omitido por el tamaño del archivo (así no se satura la memoria del teléfono).');
  if (S.history && S.history.length) { L.push('', 'CAMBIOS APLICADOS ANTES DE DESCARGAR'); for (const x of S.history) L.push('  - ' + x); }
  L.push('', 'CAMPOS CAMBIADOS EN ESTA DESCARGA');
  const ids = Object.keys(changes);
  if (!ids.length) L.push('  (ninguno)');
  for (const id of ids) {
    const f = S.model.fields.find(x => x.id === id);
    L.push(`  - ${f ? f.label : id}: «${f && f.value ? f.value : '(vacío)'}» → «${changes[id] === '' ? '(vacío)' : changes[id]}»`);
  }
  L.push('', 'DATOS OCULTOS QUITADOS');
  const tids = Object.keys(toggles);
  if (!tids.length) L.push('  (ninguno)');
  for (const id of tids) { const t = S.model.toggles.find(x => x.id === id); if (t) L.push(`  - ${viewName(t)}${t.detail ? ': ' + trunc(t.detail, 160) : ''}`); }
  const show = list => (list || []).filter(f => f.level === 'flag' || f.level === 'hint');
  L.push('', 'RASTROS DE ORIGEN ANTES');
  const b = show((S.base || S).model.findings); if (!b.length) L.push('  (ninguno)');
  for (const f of b) L.push(`  - [${LVL[f.level]}] ${f.title}`);
  L.push('', 'RASTROS DE ORIGEN QUE SIGUEN EN LA COPIA');
  const a = show(chk.findings); if (!a.length) L.push('  (ninguno)');
  for (const f of a) L.push(`  - [${LVL[f.level]}] ${f.title}`);
  L.push('', 'NOTA', '  Los rastros son indicios, no pruebas. Ninguna herramienta puede quitar marcas de agua invisibles ni el estilo del texto.', '  Este informe se generó en tu navegador; no salió de tu equipo.');
  return L.join('\n');
}
function download(bytes, name, mime) {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 180000);
}
const normKw = s => s.split(/[,;]/).map(x => x.trim()).filter(Boolean).join(',');

$('#apply').addEventListener('click', async () => {
  const { changes, toggles } = collect();
  const protect = collectProtect();
  if (!Object.keys(changes).length && !Object.keys(toggles).length) return;
  const btns = [$('#apply'), $('#dl'), $('#wipe'), $('#cancel')];
  btns.forEach(b => (b.disabled = true));
  statusEl.textContent = 'Aplicando cambios…';
  showAlert('', '');
  try {
    clearTimeout(previewTimer); previewSeq++;
    const out = await S.handler.write(S.u8, S.model, changes, toggles, { enabled: false });
    const chk = await S.handler.read(out.bytes, null);
    const bad = [];
    for (const [id, v] of Object.entries(changes)) {
      const f = chk.fields.find(x => x.id === id);
      if (!f) continue;
      const got = f.type === 'date' ? normDT(f.value) : f.multi || id === 'keywords' ? normKw(f.value) : nl(f.value);
      const want = f.type === 'date' ? v : f.multi || id === 'keywords' ? normKw(v) : nl(v);
      if (got !== want) bad.push(f.label);
    }
    for (const id of Object.keys(toggles)) if (chk.toggles.some(t => t.id === id)) bad.push(S.model.toggles.find(t => t.id === id).label);
    if (bad.length) throw new Error('No se pudo aplicar: ' + bad.join('; ') + '. No cambié nada.');
    for (const id of Object.keys(changes)) { const f = S.model.fields.find(x => x.id === id); S.history.push(`${f ? f.label : id}: «${f && f.value ? f.value : '(vacío)'}» → «${changes[id] === '' ? '(vacío)' : changes[id]}»`); }
    for (const id of Object.keys(toggles)) { const t = S.model.toggles.find(x => x.id === id); if (t) S.history.push('Quitado: ' + viewName(t)); }
    S.u8 = out.bytes; S.model = chk; S.dirty = true; S.live = null; S.autoDone = true;
    render();
    const left = (chk.findings || []).filter(f => f.level === 'flag' || f.level === 'hint').length;
    showAlert('ok', `Cambios aplicados dentro de la página (todavía no descargaste nada). ${left ? `Quedan ${left} rastro${left === 1 ? '' : 's'} en la lista de abajo.` : 'Ya no quedan rastros marcados como «Delata» o «Posible pista».'}${protect.enabled && protect.password ? ' La contraseña del PDF se aplicará cuando descargues.' : ''} Pulsa «Descargar copia» cuando quieras bajar el archivo.`);
  } catch (e) {
    console.error(e);
    showAlert('err', e.message || 'No se pudieron aplicar los cambios.');
    $('#wipe').disabled = false; $('#cancel').disabled = false;
    refresh();
    return;
  }
  $('#wipe').disabled = false; $('#cancel').disabled = false;
  refresh();
});

$('#dl').addEventListener('click', async () => {
  const { changes, toggles } = collect();
  const protect = collectProtect();
  const btns = [$('#dl'), $('#wipe'), $('#cancel')];
  btns.forEach(b => (b.disabled = true));
  statusEl.textContent = 'Preparando la copia…';
  showAlert('', '');
  try {
    clearTimeout(previewTimer); previewSeq++;
    const nothingPending = !Object.keys(changes).length && !Object.keys(toggles).length && !(protect.enabled && protect.password);
    const out = nothingPending ? { bytes: S.u8 } : await S.handler.write(S.u8, S.model, changes, toggles, protect);
    /* Comprobación: volvemos a abrir la copia y confirmamos que quedó lo pedido.
       Si le pusimos una contraseña nueva, hay que usarla para poder reabrirla. */
    const verifyPw = protect.enabled && protect.password ? protect.password : null;
    const chk = await S.handler.read(out.bytes, null, verifyPw ? { password: verifyPw } : undefined);
    const bad = [];
    for (const [id, v] of Object.entries(changes)) {
      const f = chk.fields.find(x => x.id === id);
      if (!f) continue;
      const got = f.type === 'date' ? normDT(f.value) : f.multi || id === 'keywords' ? normKw(f.value) : nl(f.value);
      const want = f.type === 'date' ? v : f.multi || id === 'keywords' ? normKw(v) : nl(v);
      if (got !== want) bad.push(f.label);
    }
    for (const id of Object.keys(toggles)) if (chk.toggles.some(t => t.id === id)) bad.push(S.model.toggles.find(t => t.id === id).label);
    if (bad.length) throw new Error('La comprobación final detectó que no se aplicó: ' + bad.join('; ') + '. No descargué nada para no darte un archivo a medias.');
    const ext = extOf(S.file.name), base = S.file.name.replace(/\.[^.]+$/, '');
    const name = `${base}-editado${ext ? '.' + ext : ''}`;
    if (window.Visor && Visor.save) await Visor.save(new Blob([out.bytes], { type: MIME[ext] || 'application/octet-stream' }), name, { src: S.file });   // con el ajuste «.zip con la fecha original», conserva la fecha del archivo
    else download(out.bytes, name, MIME[ext] || 'application/octet-stream');
    const report = await buildReport({ name: S.file.name, outName: name, changes, toggles, chk, inBytes: S.base.u8, outBytes: out.bytes });
    S.dirty = false;
    const nowProtected = protect.enabled && protect.password;
    const unprotected = !nowProtected && S.model.internal && S.model.internal.encrypted;
    let msg = `Listo: descargué «${name}» y comprobé que se abre bien con los cambios aplicados. El original no se tocó.`;
    if (nowProtected) msg += ' Esta copia ahora pide la contraseña nueva que escribiste para poder abrirse: guárdala bien, nadie podrá recuperarla si la pierdes.';
    else if (unprotected) msg += ' Ojo: esta copia ya no tiene contraseña ni restricciones.';
    showAlert('ok', msg);
    $('#alert').append(h('button', { type: 'button', class: 'linkbtn', onclick: () => download(report, `${base}-informe.txt`, 'text/plain;charset=utf-8') }, 'Descargar informe de lo que cambió (.txt)'));
  } catch (e) {
    console.error(e);
    showAlert('err', e.message || 'Algo salió mal al preparar la copia.');
  }
  $('#wipe').disabled = false; $('#cancel').disabled = false;
  refresh();
});

/* elegir / arrastrar */
const fileInput = $('#file'), drop = $('#drop');
/* toda carga (elegir, arrastrar, «Elegir otro archivo») entra al espacio de trabajo; el shell decide qué mostrar */
function tryOpen(file, all) { Visor.shell.ingest(all && all.length ? all : file ? [file] : []); }
drop.addEventListener('click', () => fileInput.click());
$('#another').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => { tryOpen(fileInput.files[0], [...fileInput.files]); fileInput.value = ''; });
let depth = 0;
addEventListener('dragenter', e => { e.preventDefault(); depth++; drop.classList.add('over'); });
addEventListener('dragleave', e => { e.preventDefault(); if (--depth <= 0) { depth = 0; drop.classList.remove('over'); } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  e.preventDefault(); depth = 0; drop.classList.remove('over');
  tryOpen(e.dataTransfer && e.dataTransfer.files[0], e.dataTransfer && [...e.dataTransfer.files]);
});
