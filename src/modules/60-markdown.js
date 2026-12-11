/* Acción: leer archivos Markdown (.md) con formato. Todo local: el texto se escapa
   y solo se generan etiquetas seguras; las imágenes externas no se cargan (la página no se conecta). */
(() => {
  'use strict';
  Visor.kinds.register({ id: 'markdown', label: 'Markdown', order: 60,
    test: f => f.type === 'text/markdown' || /^(md|markdown|mdown|mkd|mkdn|mdwn)$/.test(Visor.ext(f.name)) });

  /* ---------- lectura: detecta UTF-8 / UTF-16 y, si no, Windows-1252 (tildes y eñes bien) ---------- */
  async function readText(file) {
    const b = new Uint8Array(await file.arrayBuffer());
    if (b[0] === 0xFF && b[1] === 0xFE) return { text: new TextDecoder('utf-16le').decode(b.subarray(2)), enc: 'UTF-16' };
    if (b[0] === 0xFE && b[1] === 0xFF) return { text: new TextDecoder('utf-16be').decode(b.subarray(2)), enc: 'UTF-16' };
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(b), enc: 'UTF-8' }; }
    catch (e) { return { text: new TextDecoder('windows-1252').decode(b), enc: 'Windows-1252' }; }
  }

  /* ---------- utilidades ---------- */
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = s => 'md-' + (s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/<[^>]*>/g, '').replace(/&[a-z#0-9]+;/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-') || 'seccion');
  function urlKind(u) {
    const s = u.replace(/[\u0000-\u0020]/g, '');
    if (/^#/.test(s)) return 'anchor';
    if (/^(https?:|mailto:)/i.test(s)) return 'web';
    if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(s)) return 'data';
    if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return 'bad';
    return 'relative';
  }

  /* ---------- en línea ---------- */
  function inline(src) {
    const hold = [];
    const put = html => '\u0000' + (hold.push(html) - 1) + '\u0000';
    let s = src;
    s = s.replace(/\\([\\`*_{}\[\]()#+\-.!|~<>])/g, (m, c) => put(esc(c)));                 // escapes con barra
    s = s.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (m, t, c) => put('<code>' + esc(c.replace(/^ (.+) $/, '$1')) + '</code>'));
    s = s.replace(/<!--[\s\S]*?-->/g, '');                                                       // comentarios HTML
    s = s.replace(/<((?:https?:\/\/|mailto:)[^\s>]+)>/gi, (m, u) => put(link(u, esc(u))));
    s = s.replace(/!\[([^\]]*)\]\(\s*<?((?:[^\s()<>]|\([^\s()]*\))+)>?(?:\s+["'(]([^"')]*)["')])?\s*\)/g, (m, alt, u, t) => put(image(alt, u, t)));
    s = s.replace(/\[((?:[^\[\]]|\[[^\]]*\])*)\]\(\s*<?((?:[^\s()<>]|\([^\s()]*\))*)>?(?:\s+["'(]([^"')]*)["')])?\s*\)/g, (m, txt, u, t) => put(link(u, inline(txt), t)));
    s = s.replace(/\bhttps?:\/\/[^\s<>\u0000]*[^\s<>\u0000.,;:!?)\]'"*_]/g, u => put(link(u, esc(u))));
    s = s.replace(/<br\s*\/?>/gi, () => put('<br>'));
    s = esc(s);
    s = s.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '<strong>$2</strong>');
    s = s.replace(/\*(?=[^\s*])([^*]*?[^\s*])\*/g, '<em>$1</em>').replace(/\*(?=[^\s*])([^*])\*/g, '<em>$1</em>');
    s = s.replace(/(^|[^\w])_(?=\S)([^_]*?\S)_(?!\w)/g, '$1<em>$2</em>');
    s = s.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>');
    s = s.replace(/==(?=\S)([^=]*?\S)==/g, '<mark>$1</mark>');
    s = s.replace(/( {2,}|\\)\n/g, '<br>\n');
    for (let i = 0; i < 3 && /\u0000\d+\u0000/.test(s); i++) s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => hold[+i]);
    return s;
  }
  function link(u, html, title) {
    const k = urlKind(u), t = title ? ' title="' + esc(title) + '"' : '';
    if (k === 'web') return '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer"' + t + '>' + html + '</a>';
    if (k === 'anchor') return '<a href="' + esc(u) + '" data-anchor' + t + '>' + html + '</a>';
    return '<span class="md-deadlink" title="' + esc('Enlace a «' + u + '» (no disponible aquí)') + '">' + html + '</span>';
  }
  function image(alt, u, title) {
    if (urlKind(u) === 'data') return '<img src="' + esc(u) + '" alt="' + esc(alt) + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>';
    return '<span class="md-imgoff" title="' + esc(u) + '">Imagen: ' + esc(alt || u) + ' <small>(no se carga: la página no se conecta a internet)</small></span>';
  }

  /* ---------- bloques ---------- */
  const RX = {
    fence: /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)[^`]*$/,
    head: /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/,
    hr: /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/,
    quote: /^ {0,3}> ?/,
    item: /^( *)([-*+]|\d{1,9}[.)])(?:[ \t]+(.*)|$)/,
    tdelim: /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/,
    html: /^ {0,3}<\/?(div|p|details|summary|center|span|section|article|table|img|a|h[1-6]|br|hr)\b[^>]*>\s*$/i,
  };
  const isBlank = l => !l.trim();
  const startsBlock = l => RX.fence.test(l) || RX.head.test(l) || RX.hr.test(l) || RX.quote.test(l) || RX.item.test(l);
  const cells = row => {
    let r = row.trim(); if (r.startsWith('|')) r = r.slice(1); if (r.endsWith('|') && !r.endsWith('\\|')) r = r.slice(0, -1);
    const out = []; let cur = '', code = false;
    for (let i = 0; i < r.length; i++) {
      const c = r[i];
      if (c === '\\' && r[i + 1] === '|') { cur += '|'; i++; continue; }
      if (c === '`') code = !code;
      if (c === '|' && !code) { out.push(cur.trim()); cur = ''; } else cur += c;
    }
    out.push(cur.trim()); return out;
  };

  function blocks(lines, tight) {
    let out = '', i = 0;
    const para = t => tight ? inline(t) + '\n' : '<p>' + inline(t) + '</p>\n';
    while (i < lines.length) {
      const l = lines[i];
      if (isBlank(l)) { i++; continue; }
      let m;
      if ((m = l.match(RX.fence))) {                                                   // ``` código ```
        const f = m[1], lang = m[2], ind = l.match(/^ */)[0].length, code = []; i++;
        while (i < lines.length && !new RegExp('^ {0,3}' + f[0] + '{' + f.length + ',}\\s*$').test(lines[i])) code.push(lines[i++].replace(new RegExp('^ {0,' + ind + '}'), ''));
        i++;
        out += '<pre class="md-code"' + (lang ? ' data-lang="' + esc(lang) + '"' : '') + '><code>' + esc(code.join('\n')) + '</code></pre>\n';
        continue;
      }
      if ((m = l.match(RX.head))) { const t = (m[2] || '').trim(), n = m[1].length; out += '<h' + n + ' id="' + slug(t) + '">' + inline(t) + '</h' + n + '>\n'; i++; continue; }
      if (RX.hr.test(l)) { out += '<hr>\n'; i++; continue; }
      if (RX.quote.test(l)) {                                                           // > cita
        const q = [];
        while (i < lines.length && !isBlank(lines[i]) && (RX.quote.test(lines[i]) || (q.length && !startsBlock(lines[i])))) q.push(lines[i++].replace(RX.quote, ''));
        const callout = q[0] && q[0].match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i);
        if (callout) { q.shift(); const lab = { NOTE: 'Nota', TIP: 'Consejo', IMPORTANT: 'Importante', WARNING: 'Atención', CAUTION: 'Cuidado' }[callout[1].toUpperCase()]; out += '<blockquote class="md-callout md-' + callout[1].toLowerCase() + '"><p class="md-callout-t">' + lab + '</p>' + blocks(q) + '</blockquote>\n'; }
        else out += '<blockquote>' + blocks(q) + '</blockquote>\n';
        continue;
      }
      if ((m = l.match(RX.item))) { const r = list(lines, i); out += r.html; i = r.end; continue; }
      if (/^( {4}|\t)/.test(l)) {                                                       // código con sangría
        const code = [];
        while (i < lines.length && (/^( {4}|\t)/.test(lines[i]) || isBlank(lines[i]))) code.push(lines[i++].replace(/^( {4}|\t)/, ''));
        while (code.length && isBlank(code[code.length - 1])) code.pop();
        out += '<pre class="md-code"><code>' + esc(code.join('\n')) + '</code></pre>\n'; continue;
      }
      if (l.includes('|') && i + 1 < lines.length && RX.tdelim.test(lines[i + 1]) && lines[i + 1].includes('-')) {   // tabla
        const head = cells(l), al = cells(lines[i + 1]).map(c => /^:-+:$/.test(c) ? 'center' : /-+:$/.test(c) ? 'right' : /^:-/.test(c) ? 'left' : '');
        const st = j => al[j] ? ' style="text-align:' + al[j] + '"' : '';
        let t = '<div class="md-tablewrap"><table><thead><tr>' + head.map((c, j) => '<th' + st(j) + '>' + inline(c) + '</th>').join('') + '</tr></thead><tbody>';
        i += 2;
        while (i < lines.length && !isBlank(lines[i]) && lines[i].includes('|')) { const r = cells(lines[i++]); t += '<tr>' + head.map((_, j) => '<td' + st(j) + '>' + inline(r[j] || '') + '</td>').join('') + '</tr>'; }
        out += t + '</tbody></table></div>\n'; continue;
      }
      if (RX.html.test(l)) { i++; continue; }                                           // etiqueta HTML suelta: se omite
      const p = [l]; i++;                                                               // párrafo
      while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines[i]) && !(lines[i].includes('|') && lines[i + 1] && RX.tdelim.test(lines[i + 1]))) {
        if (/^ {0,3}=+\s*$/.test(lines[i])) { out += '<h1 id="' + slug(p.join(' ')) + '">' + inline(p.join('\n')) + '</h1>\n'; p.length = 0; i++; break; }
        p.push(lines[i++]);
      }
      if (p.length && i < lines.length && /^ {0,3}-+\s*$/.test(lines[i]) && !isBlank(p[p.length - 1])) { out += '<h2 id="' + slug(p.join(' ')) + '">' + inline(p.join('\n')) + '</h2>\n'; i++; continue; }
      if (p.length) out += para(p.join('\n').replace(/^ +/gm, ''));
    }
    return out;
  }

  function list(lines, i) {
    const first = lines[i].match(RX.item), base = first[1].length, ordered = /\d/.test(first[2]), start = ordered ? parseInt(first[2], 10) : 1;
    const items = []; let loose = false, sawBlank = false;
    while (i < lines.length) {
      const m = lines[i].match(RX.item);
      if (!m || m[1].length > base + 1 || /\d/.test(m[2]) !== ordered) break;
      const content = m[1].length + m[2].length + 1, cut = Math.min(content, base + 2);
      const body = [m[3] || '']; i++;
      while (i < lines.length) {
        const l = lines[i];
        if (isBlank(l)) { body.push(''); i++; continue; }
        const ind = l.match(/^ */)[0].length;
        if (ind >= cut) { body.push(l.slice(Math.min(ind, content))); i++; continue; }
        if (!isBlank(body[body.length - 1]) && !startsBlock(l)) { body.push(l.trim()); i++; continue; }   // continuación perezosa
        break;
      }
      while (body.length && isBlank(body[body.length - 1])) { body.pop(); sawBlank = true; }
      if (body.some((b, j) => isBlank(b) && j > 0 && !RX.item.test(body[j + 1] || '') && !/^\s/.test(body[j + 1] || ''))) loose = true;
      items.push(body);
      const nx = i < lines.length && lines[i].match(RX.item);
      if (sawBlank && nx && nx[1].length <= base + 1 && /\d/.test(nx[2]) === ordered) loose = true;
      sawBlank = false;
      if (i < lines.length && !RX.item.test(lines[i])) break;
    }
    const tag = ordered ? 'ol' : 'ul';
    let html = '<' + tag + (ordered && start !== 1 ? ' start="' + start + '"' : '') + '>';
    for (const body of items) {
      const task = body[0].match(/^\[([ xX])\]\s+(.*)$/);
      if (task) body[0] = task[2];
      html += '<li' + (task ? ' class="md-task"' : '') + '>' + (task ? '<input type="checkbox" disabled' + (task[1] !== ' ' ? ' checked' : '') + '> ' : '') + blocks(body, !loose) + '</li>';
    }
    return { html: html + '</' + tag + '>\n', end: i };
  }

  /* ---------- encabezado YAML (front matter): metadatos que el archivo lleva escondidos ---------- */
  function splitFront(text) {
    const m = text.match(/^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/);
    if (!m) return { front: null, body: text };
    const pairs = [];
    for (const l of m[1].split('\n')) { const p = l.match(/^([A-Za-z0-9_\-. ]+):\s*(.*)$/); if (p) pairs.push([p[1].trim(), p[2].replace(/^["']|["']$/g, '')]); else if (pairs.length && l.trim()) pairs[pairs.length - 1][1] += (pairs[pairs.length - 1][1] ? ' ' : '') + l.trim().replace(/^- /, '· '); }
    return { front: { raw: m[1], pairs }, body: text.slice(m[0].length) };
  }

  function render(text) {
    const lines = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
    return blocks(lines);
  }
  window.__md = { render, readText };   // por si otra función lo quiere usar

  /* ---------- acción ---------- */
  Visor.actions.register({
    id: 'markdown', order: 15,
    label: 'Leer Markdown', desc: 'Muestra el archivo .md con su formato: títulos, listas, tablas, código.',
    title: 'Leer Markdown',
    lede: 'Lee tus archivos .md con formato, sin conexión. Si el archivo trae un encabezado con datos (autor, fecha…), también lo verás.',
    accepts: es => Visor.all(es, 'markdown'),
    async render(host, files) {
      const t = (tag, props, ...kids) => { const e = document.createElement(tag); Object.assign(e, props || {}); e.append(...kids); return e; };
      let mode = 'view', cur = null;
      const bar = t('div', { className: 'md-bar' });
      const pick = files.length > 1 ? t('select') : null;
      if (pick) pick.setAttribute('aria-label', 'Archivo');
      if (pick) { files.forEach((f, i) => pick.append(new Option(f.name, i))); pick.onchange = () => show(files[+pick.value]); }
      const bView = t('button', { type: 'button', className: 'btn', textContent: 'Con formato' });
      const bSrc = t('button', { type: 'button', className: 'btn', textContent: 'Texto original' });
      const tog = t('div', { className: 'btns md-tog' }, bView, bSrc);
      if (pick) bar.append(pick); bar.append(tog);
      const info = t('p', { className: 'md-info' }), front = t('div'), page = t('div', { className: 'tpanel md-page' });
      host.append(bar, info, front, page);
      const setMode = m => { mode = m; bView.setAttribute('aria-pressed', String(m === 'view')); bSrc.setAttribute('aria-pressed', String(m === 'src')); draw(); };
      bView.onclick = () => setMode('view'); bSrc.onclick = () => setMode('src');

      page.addEventListener('click', e => {
        const a = e.target.closest && e.target.closest('a[data-anchor]'); if (!a) return;
        e.preventDefault();
        const id = slug(decodeURIComponent(a.getAttribute('href').slice(1)).replace(/-/g, ' '));
        const el = page.querySelector('#' + CSS.escape(id)) || page.querySelector('#' + CSS.escape('md-' + a.getAttribute('href').slice(1).toLowerCase()));
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });

      function draw() {
        if (!cur) return;
        if (mode === 'src') { page.replaceChildren(t('pre', { className: 'md-src', textContent: cur.text })); return; }
        page.innerHTML = '<article class="md-body">' + (render(cur.parts.body) || '<p class="md-empty">El archivo está vacío.</p>') + '</article>';
      }
      async function show(f) {
        info.textContent = 'Leyendo…'; front.replaceChildren(); page.replaceChildren();
        try {
          if (f.size > 25 * 2 ** 20) throw new Error('es demasiado grande para mostrarlo (más de 25 MB).');
          const { text, enc } = await readText(f);
          cur = { text, parts: splitFront(text.replace(/\r\n?/g, '\n')) };
          const words = (cur.parts.body.match(/[\p{L}\p{N}]+/gu) || []).length;
          info.textContent = f.name + ' · ' + words.toLocaleString('es') + ' palabras · codificación ' + enc + (enc === 'Windows-1252' ? ' (no era UTF-8; se leyó como Latin-1 para mostrar bien las tildes)' : '');
          const fm = cur.parts.front;
          if (fm) {
            const tb = t('tbody');
            (fm.pairs.length ? fm.pairs : [['(sin formato)', fm.raw]]).forEach(([k, v]) => tb.append(t('tr', null, t('th', { textContent: k }), t('td', { textContent: v }))));
            const clean = t('button', { type: 'button', className: 'btn', textContent: 'Descargar sin encabezado' });
            clean.onclick = () => {
              const url = URL.createObjectURL(new Blob([cur.parts.body.replace(/^\n+/, '')], { type: 'text/markdown;charset=utf-8' }));
              const a = t('a', { href: url, download: f.name.replace(/(\.[^.]+)?$/, '-limpio$1') }); document.body.append(a); a.click(); a.remove();
              setTimeout(() => URL.revokeObjectURL(url), 4000);
            };
            front.append(t('div', { className: 'tpanel md-front' }, t('h2', { textContent: 'Datos del encabezado' }),
              t('p', { className: 'md-info', textContent: 'Este archivo empieza con un bloque de datos (front matter) que no se ve al leerlo, pero viaja con él.' }),
              t('table', { className: 'hashtable' }, tb), t('div', { className: 'btns', style: 'margin-top:12px' }, clean)));
          }
          draw();
        } catch (e) { info.textContent = ''; page.replaceChildren(t('p', { className: 'alert err', textContent: 'No pude leer «' + f.name + '»: ' + (e.message || e) })); }
      }
      setMode('view'); await show(files[0]);
    },
  });
})();
