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
  window.__md = { render, readText };
  let live = null;   // la vista abierta: sabe si hay cambios y cómo quitar archivos   // por si otra función lo quiere usar

  /* ---------- acción ---------- */
  Visor.actions.register({
    id: 'markdown', order: 15,
    label: 'Leer y editar Markdown', desc: 'Muestra el .md con formato y edítalo con vista previa al lado.',
    title: 'Markdown',
    lede: 'Lee y edita tus archivos .md con formato, sin conexión. Si el archivo trae un encabezado con datos (autor, fecha…), también lo verás.',
    accepts: es => Visor.all(es, 'markdown'),
    confirmLeave: files => !live || !live.dirty(files) || Visor.ui.confirm(files ? 'Ese archivo tiene cambios sin guardar. ¿Quitarlo y descartarlos?' : 'Tienes cambios sin guardar en el Markdown. ¿Descartarlos?', { ok: 'Descartar', danger: true }),
    update: files => live && live.update(files),
    async render(host, files) {
      const t = (tag, props, ...kids) => { const e = document.createElement(tag); Object.assign(e, props || {}); e.append(...kids); return e; };
      let docs = files.map(f => ({ f, text: null, orig: null, enc: '', handle: null }));   // cada archivo guarda sus cambios
      let mode = 'view', cur = null;
      const dirty = files => document.body.contains(bar) && docs.some(d => d.text != null && d.text !== d.orig && (!files || files.includes(d.f)));
      if (!window.__mdUnload) { window.__mdUnload = true; addEventListener('beforeunload', e => { if (window.__mdDirty && window.__mdDirty()) { e.preventDefault(); e.returnValue = ''; } }); }
      window.__mdDirty = dirty;

      /* barra: archivo, modo y guardar */
      const bar = t('div', { className: 'md-bar' });
      const pick = files.length > 1 ? t('select') : null;
      if (pick) { pick.setAttribute('aria-label', 'Archivo'); files.forEach((f, i) => pick.append(new Option(f.name, i))); pick.onchange = () => show(docs[+pick.value]); bar.append(pick); }
      const mb = (txt, m) => { const b = t('button', { type: 'button', className: 'btn', textContent: txt }); b.onclick = () => setMode(m); b.dataset.m = m; return b; };
      const tog = t('div', { className: 'btns md-tog' }, mb('Con formato', 'view'), mb('Editar', 'edit'), mb('Texto original', 'src'));
      const bSave = t('button', { type: 'button', className: 'btn primary', textContent: 'Descargar .md' });
      const bReset = t('button', { type: 'button', className: 'btn', textContent: 'Deshacer cambios' });
      const acts = t('div', { className: 'btns md-acts' }, bSave, bReset);
      bar.append(tog, acts);
      const info = t('p', { className: 'md-info' }), front = t('div'), page = t('div', { className: 'tpanel md-page' });
      host.append(bar, info, front, page);

      /* editor: barra de formato + texto + vista previa al lado */
      const ta = t('textarea', { className: 'md-ta', spellcheck: true });
      ta.setAttribute('aria-label', 'Texto Markdown');
      const prev = t('article', { className: 'md-body md-prev' });
      const fmt = [['B', 'Negrita', () => wrap('**', '**', 'texto')], ['I', 'Cursiva', () => wrap('*', '*', 'texto')], ['H', 'Título', () => prefix('## ')],
        ['•', 'Lista', () => prefix('- ')], ['1.', 'Lista numerada', () => prefix('1. ')], ['☐', 'Tarea', () => prefix('- [ ] ')], ['❝', 'Cita', () => prefix('> ')],
        ['</>', 'Código', () => ta.value.slice(ta.selectionStart, ta.selectionEnd).includes('\n') ? wrap('```\n', '\n```', 'código') : wrap('`', '`', 'código')],
        ['🔗', 'Enlace', () => wrap('[', '](https://)', 'texto')], ['▦', 'Tabla', () => insert('\n| Columna | Columna |\n|---|---|\n| dato | dato |\n')]];
      const tools = t('div', { className: 'md-tools' }, ...fmt.map(([l, ti, fn]) => { const b = t('button', { type: 'button', textContent: l, title: ti }); b.setAttribute('aria-label', ti); b.onclick = () => { fn(); ta.focus(); }; return b; }));
      const editor = t('div', { className: 'md-edit' }, t('div', { className: 'md-edcol' }, tools, ta), t('div', { className: 'md-prevcol' }, t('div', { className: 'md-prevlbl', textContent: 'Vista previa' }), prev));

      function edit(start, end, txt, selFrom, selTo) {
        ta.focus(); ta.setSelectionRange(start, end);
        if (!document.execCommand || !document.execCommand('insertText', false, txt)) ta.setRangeText(txt, start, end, 'end');   // execCommand conserva Ctrl+Z
        ta.setSelectionRange(selFrom, selTo); changed();
      }
      function wrap(a, b, ph) {
        const s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e) || ph;
        edit(s, e, a + sel + b, s + a.length, s + a.length + sel.length);
      }
      function prefix(p) {
        const v = ta.value, s = v.lastIndexOf('\n', ta.selectionStart - 1) + 1, e0 = v.indexOf('\n', ta.selectionEnd), e = e0 < 0 ? v.length : e0;
        const block = v.slice(s, e).split('\n').map((l, i) => p === '1. ' ? (i + 1) + '. ' + l : l.startsWith(p) ? l.slice(p.length) : p + l).join('\n');
        edit(s, e, block, s, s + block.length);
      }
      function insert(txt) { const s = ta.selectionStart; edit(s, ta.selectionEnd, txt, s + txt.length, s + txt.length); }
      ta.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && !e.altKey) {
          const k = e.key.toLowerCase();
          if (k === 'b') { e.preventDefault(); wrap('**', '**', 'texto'); } else if (k === 'i') { e.preventDefault(); wrap('*', '*', 'texto'); }
          else if (k === 'k') { e.preventDefault(); wrap('[', '](https://)', 'texto'); }
        } else if (e.key === 'Tab' && !e.shiftKey && !e.altKey) { e.preventDefault(); insert('    '); }
        else if (e.key === 'Enter' && !e.shiftKey) {                       // continúa la lista al pulsar Intro
          const v = ta.value, s = v.lastIndexOf('\n', ta.selectionStart - 1) + 1, line = v.slice(s, ta.selectionStart);
          const m = line.match(/^(\s*)([-*+] \[[ xX]\] |[-*+] |(\d+)([.)]) |> )(.*)$/);
          if (!m || ta.selectionStart !== ta.selectionEnd) return;
          e.preventDefault();
          if (!m[5].trim()) { edit(s, ta.selectionStart, '', s, s); return; }   // ítem vacío: termina la lista
          const next = m[3] ? (+m[3] + 1) + m[4] + ' ' : m[2].replace(/\[[xX]\]/, '[ ]');
          insert('\n' + m[1] + next);
        }
      });
      let timer = 0;
      function changed() {
        cur.text = ta.value; status();
        clearTimeout(timer); timer = setTimeout(() => { prev.innerHTML = render(splitFront(cur.text.replace(/\r\n?/g, '\n')).body) || '<p class="md-empty">Escribe a la izquierda para ver el resultado.</p>'; }, 150);
      }
      ta.addEventListener('input', changed);
      window.__mdSave = () => host.contains(bar) && save();
      if (!window.__mdKeys) { window.__mdKeys = true; addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && document.body.classList.contains('mode-host') && document.querySelector('#host-body .tool-view:not([hidden]) .md-bar')) { e.preventDefault(); window.__mdSave(); } }); }

      /* guardar: en Chrome/Edge con selector de archivo (puede sobrescribir el original); si no, descarga */
      async function save() {
        if (!cur) return;
        const blob = new Blob([cur.text], { type: 'text/markdown;charset=utf-8' });
        if (window.showSaveFilePicker) {
          try {
            cur.handle = cur.handle || await showSaveFilePicker({ suggestedName: cur.f.name, types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md', '.markdown'] } }] });
            const w = await cur.handle.createWritable(); await w.write(blob); await w.close();
            cur.orig = cur.text; status('Guardado en «' + cur.handle.name + '».'); return;
          } catch (e) { if (e && e.name === 'AbortError') return; cur.handle = null; }
        }
        const url = URL.createObjectURL(blob), a = t('a', { href: url, download: cur.f.name });
        document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
        cur.orig = cur.text; status('Descargado como «' + cur.f.name + '» (UTF-8).');
      }
      bSave.onclick = save;
      bReset.onclick = async () => { if (!cur || cur.text === cur.orig || !(await Visor.ui.confirm('¿Volver al texto como estaba al abrirlo o guardarlo por última vez?', { ok: 'Restaurar', danger: true }))) return; cur.text = cur.orig; if (mode === 'edit') { ta.value = cur.text; changed(); } draw(); };

      function status(msg) {
        if (!cur) return;
        const ch = cur.text !== cur.orig, words = (splitFront(cur.text).body.match(/[\p{L}\p{N}]+/gu) || []).length;
        bReset.disabled = !ch;
        info.textContent = msg || (cur.f.name + ' · ' + words.toLocaleString('es') + ' palabras · ' + (ch ? 'cambios sin guardar' : 'codificación ' + cur.enc + (cur.enc === 'Windows-1252' ? ' (se guardará en UTF-8)' : '')));
        info.classList.toggle('md-dirty', ch && !msg);
      }

      function setMode(m) { mode = m; tog.querySelectorAll('.btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.m === m))); draw(); }

      function drawFront(parts) {
        front.replaceChildren();
        const fm = parts.front; if (!fm || mode === 'edit') return;
        const tb = t('tbody');
        (fm.pairs.length ? fm.pairs : [['(sin formato)', fm.raw]]).forEach(([k, v]) => tb.append(t('tr', null, t('th', { textContent: k }), t('td', { textContent: v }))));
        const clean = t('button', { type: 'button', className: 'btn', textContent: 'Quitar encabezado' });
        clean.onclick = () => { cur.text = parts.body.replace(/^\n+/, ''); status(); draw(); };
        front.append(t('div', { className: 'tpanel md-front' }, t('h2', { textContent: 'Datos del encabezado' }),
          t('p', { className: 'md-info', textContent: 'Este archivo empieza con un bloque de datos (front matter) que no se ve al leerlo, pero viaja con él. Puedes cambiarlo en «Editar» o quitarlo.' }),
          t('table', { className: 'hashtable' }, tb), t('div', { className: 'btns', style: 'margin-top:12px' }, clean)));
      }
      function draw() {
        if (!cur) return;
        const parts = splitFront(cur.text.replace(/\r\n?/g, '\n'));
        drawFront(parts); page.classList.toggle('editing', mode === 'edit');
        if (mode === 'edit') { if (ta.value !== cur.text) ta.value = cur.text; page.replaceChildren(editor); prev.innerHTML = render(parts.body) || '<p class="md-empty">Escribe a la izquierda para ver el resultado.</p>'; return; }
        if (mode === 'src') { page.replaceChildren(t('pre', { className: 'md-src', textContent: cur.text })); return; }
        page.innerHTML = '<article class="md-body">' + (render(parts.body) || '<p class="md-empty">El archivo está vacío.</p>') + '</article>';
      }
      page.addEventListener('click', e => {
        const a = e.target.closest && e.target.closest('a[data-anchor]'); if (!a) return;
        e.preventDefault();
        const box = a.closest('.md-body') || page, h = a.getAttribute('href').slice(1);
        const el = box.querySelector('#' + CSS.escape(slug(decodeURIComponent(h).replace(/-/g, ' ')))) || box.querySelector('#' + CSS.escape('md-' + h.toLowerCase()));
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });

      async function show(d) {
        cur = d; info.textContent = 'Leyendo…'; front.replaceChildren(); page.replaceChildren();
        try {
          if (d.text == null) {
            if (d.f.size > 25 * 2 ** 20) throw new Error('es demasiado grande para mostrarlo (más de 25 MB).');
            const r = await readText(d.f); d.text = d.orig = r.text; d.enc = r.enc;
          }
          ta.value = d.text; status(); draw();
        } catch (e) { info.textContent = ''; page.replaceChildren(t('p', { className: 'alert err', textContent: 'No pude leer «' + d.f.name + '»: ' + (e.message || e) })); }
      }
      function update(fs) {                         // quitaron archivos de la bandeja
        docs = docs.filter(d => fs.includes(d.f)); if (!docs.length) return;
        if (pick) { pick.replaceChildren(...docs.map((d, i) => new Option(d.f.name, i))); pick.hidden = docs.length < 2; }
        if (!docs.includes(cur)) show(docs[0]); else if (pick) pick.value = String(docs.indexOf(cur));
      }
      live = { dirty, update };
      setMode('view'); await show(docs[0]);
    },
  });
})();
