/* Acción: comprimir video. Por defecto NO cambia resolución ni FPS y copia el audio bit a bit;
   el usuario decide si quiere reducir algo más. Reutiliza el motor FFmpeg de 70-convertir-video. */
(() => {
  'use strict';
  const C = Visor.videoConv, E = C.Engine;
  const EXTS = /\.(wmv|asf|avi|mkv|mov|mp4|m4v|webm|flv|f4v|3gp|3g2|mpe?g|m2ts|mts|ts|vob|ogv|divx|mxf)$/i;
  const LEVELS = { high: 20, mid: 23, small: 28 };              // CRF de x264. Sin H.265: libx265 se queda colgado en este motor (un hilo)
  const SAMPLE = 5;

  function plan(info, o) {
    const { v, a } = info;
    const copy = a && o.audio === 'copy' && /^(aac|mp3)$/.test(a.codec);
    const aRate = !a || o.audio === 'none' ? 0 : copy ? (a.br || 192e3) : (o.audio === 'copy' ? 192e3 : +o.audio);
    const vf = [];
    if (o.height && Math.min(v.w, v.h) > o.height) vf.push("scale=w='if(gt(iw,ih),-2," + o.height + ")':h='if(gt(iw,ih)," + o.height + ",-2)'");
    else if (v.w % 2 || v.h % 2) vf.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
    if (o.fps && (!v.fps || v.fps > o.fps + 0.5)) vf.push('fps=' + o.fps);
    const args = ['-map', '0:v:0', ...(aRate ? ['-map', '0:a:0?'] : []), '-sn', '-dn',
      '-c:v', 'libx264', '-preset', o.slow ? 'medium' : 'veryfast', '-pix_fmt', 'yuv420p'];
    let vRate = 0;
    if (o.level === 'size') {
      vRate = Math.floor(o.mb * 2 ** 20 * 8 * 0.96 / info.duration - aRate);      // 4 % de margen para el contenedor
      args.push('-b:v', String(vRate), '-maxrate', String(Math.round(vRate * 1.5)), '-bufsize', String(vRate * 2));
    } else args.push('-crf', String(LEVELS[o.level]));
    if (vf.length) args.push('-vf', vf.join(','));
    if (!vf.some(f => f.startsWith('fps='))) args.push('-fps_mode', 'vfr');        // respeta los tiempos originales de cada cuadro
    if (!aRate) args.push('-an');
    else if (copy) args.push('-c:a', 'copy');
    else args.push('-c:a', 'aac', '-b:a', String(aRate));
    args.push('-movflags', '+faststart');
    return { args, vRate, copy };
  }

  /* Comparador de fotogramas. FFmpeg saca los mismos cuadros (por número, no por tiempo) del original y de
     la muestra y los apila en una imagen por lado: no depende del reproductor ni se desincroniza. */
  function compare(el, origUrl, compUrl, n, ratio, step, fps) {
    const stage = el('div', null, 'qstage'), inner = el('div', null, 'qinner'), top = el('div', null, 'qtop'), line = el('i', null, 'qline');
    const strip = src => { const i = el('img', null, 'vc-strip'); i.src = src; i.alt = ''; i.style.height = n * 100 + '%'; return i; };
    const a = strip(origUrl), b = strip(compUrl), under = el('div', null, 'vc-frame');
    top.classList.add('vc-frame'); top.append(a); under.append(b); inner.append(under, top, line); stage.append(inner); stage.style.aspectRatio = ratio;
    const cut = el('input'); cut.type = 'range'; cut.min = 0; cut.max = 100; cut.value = 50;
    const cutL = el('label', 'Divisor: original a la izquierda, comprimido a la derecha', 'vc-range'); cutL.append(cut);
    const zoom = el('select'); [1, 2, 4, 8].forEach(z => { const o = el('option', 'Zoom ' + z + '×'); o.value = z; zoom.append(o); });
    const divide = () => { const z = +zoom.value, edge = (stage.scrollLeft + stage.clientWidth * cut.value / 100) / (stage.clientWidth * z || 1) * 100; top.style.clipPath = 'inset(0 ' + (100 - edge) + '% 0 0)'; line.style.left = edge + '%'; };
    cut.oninput = stage.onscroll = divide; b.onload = divide;
    zoom.onchange = () => { inner.style.width = inner.style.height = zoom.value * 100 + '%'; divide(); };
    const row = el('div', null, 'btns'), picks = [];
    const show = k => { a.style.top = b.style.top = -k * 100 + '%'; picks.forEach((x, i) => { x.className = 'btn' + (i === k ? ' primary' : ''); x.setAttribute('aria-pressed', i === k); }); };
    for (let k = 0; k < n; k++) { const x = el('button', 'Segundo ' + (k * step / fps).toFixed(0)); x.type = 'button'; x.onclick = () => show(k); picks.push(x); row.append(x); }
    row.append(zoom); show(0);
    const box = el('div'); box.append(row, stage, cutL);
    return box;
  }

  /* Lee del índice MP4/MOV cuánto pesa cada cuadro (sin leer el video entero) y ordena los tramos
     de 5 s por peso: el más pesado, el del medio y uno ligero. Devuelve null en otros formatos. */
  async function scan(file, dur) {
    try {
      const u = (await mp4Mini(file)).mini, dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
      const kids = b => mp4Boxes(u, b.start + b.hs, b.end), find = (b, t) => kids(b).find(x => x.type === t);
      const moov = mp4Boxes(u, 0, u.length).find(b => b.type === 'moov');
      for (const tr of kids(moov).filter(b => b.type === 'trak')) {
        const mdia = find(tr, 'mdia'), hd = find(mdia, 'hdlr');
        if (fourcc(u, hd.start + hd.hs + 8) !== 'vide') continue;
        const md = find(mdia, 'mdhd'), stbl = find(find(mdia, 'minf'), 'stbl'), stts = find(stbl, 'stts'), sz = find(stbl, 'stsz');
        const m = md.start + md.hs, ts = dv.getUint32(m + (u[m] === 1 ? 20 : 12));
        const q = sz.start + sz.hs + 4, fixed = dv.getUint32(q), count = dv.getUint32(q + 4);
        const secs = new Float64Array(Math.ceil(dur) + 1);
        let i = 0, t = 0;
        for (let e = 0, p = stts.start + stts.hs + 8; e < dv.getUint32(stts.start + stts.hs + 4); e++, p += 8) {
          const n = dv.getUint32(p), delta = dv.getUint32(p + 4);
          for (let k = 0; k < n && i < count; k++, i++, t += delta) secs[Math.min(secs.length - 1, Math.floor(t / ts))] += fixed || dv.getUint32(q + 8 + 4 * i);
        }
        const wins = [];
        for (let a = 0; a + SAMPLE <= dur; a++) { let sum = 0; for (let k = 0; k < SAMPLE; k++) sum += secs[a + k]; wins.push([sum, a]); }
        if (!wins.length || !i) return null;
        wins.sort((x, y) => x[0] - y[0]);
        const pick = f => wins[Math.round(f * (wins.length - 1))];
        const sums = []; wins.forEach(([sum, a]) => { sums[a] = sum; });
        return { sums, peak: pick(1)[1], mid: pick(0.5)[1], low: pick(0.15)[1], peakRate: pick(1)[0] * 8 / SAMPLE, midRate: pick(0.5)[0] * 8 / SAMPLE };
      }
    } catch (e) { console.warn('[comprimir-video] sin índice de cuadros', e); }
    return null;
  }

  let session = 0, job = 0, urls = [];
  const freeUrls = () => { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; };
  const mkUrl = b => { const u = URL.createObjectURL(b); urls.push(u); return u; };

  Visor.actions.register({
    id: 'video-compress', order: 26,
    label: 'Comprimir video', desc: 'Reduce el peso conservando resolución, FPS y audio originales.',
    title: 'Comprimir video',
    lede: 'Por defecto no cambia la resolución ni los FPS y el audio se copia sin tocar. Tú decides cuánto comprimir.',
    accepts: es => es.length === 1 && (Visor.is(es[0], 'video') || EXTS.test(es[0].name)),
    confirmLeave: () => !E.busy || Visor.ui.confirm('Hay una compresión en curso. Si sales, se cancela. ¿Salir?', { ok: 'Salir', danger: true }),
    async render(host, files) {
      const file = files[0], my = ++session, live = () => my === session && host.isConnected;
      freeUrls(); E.dispose();
      const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
      const panel = el('div', null, 'tpanel vc'), status = el('p', '', 'vc-status'), bar = el('progress', null, 'vc-bar'),
        form = el('fieldset', null, 'vc-form'), btns = el('div', null, 'btns'), out = el('div');
      status.setAttribute('aria-live', 'polite'); bar.max = 1;
      panel.append(el('h2', file.name), form, btns, status, bar, out); host.append(panel);
      const say = (t, p, cls) => { status.textContent = t; status.className = cls || 'vc-status'; bar.hidden = p == null; if (p != null) p < 0 ? bar.removeAttribute('value') : (bar.value = p); };
      const button = (label, fn, primary) => { const b = el('button', label, 'btn' + (primary ? ' primary' : '')); b.type = 'button'; b.onclick = fn; return b; };
      const fail = (e, log) => { const m = C.friendly(e, log); if (m) say(m, null, 'alert err'); };
      async function ready() {
        say('Preparando el motor (≈32 MB la primera vez)…', -1);
        await E.load(p => live() && say('Descargando el motor… ' + Math.round(p * 100) + ' %', p));
        await E.open(file);
      }

      let info;
      for (;;) try {   // si el análisis falla, espera a que se pulse «Reintentar»
        await ready(); say('Analizando el video…', -1);
        const pr = await E.probe();
        info = C.parseProbe(JSON.parse(pr.out));
        E.dispose();
        if (!live()) return;
        if (!info) return say('Este archivo no contiene una pista de video.', null, 'alert err');
        break;
      } catch (e) {
        console.error('[comprimir-video]', e); E.dispose(); if (!live()) return;
        fail(e); await new Promise(go => btns.replaceChildren(button('Reintentar', go)));
        btns.replaceChildren(); if (!live()) return;
      }

      const { v, a } = info, fields = {};
      const select = (key, label, opts) => {
        const l = el('label', label), s = el('select');
        opts.forEach(([val, t]) => { const op = el('option', t); op.value = val; s.append(op); });
        fields[key] = s; l.append(s); return l;
      };
      const side = Math.min(v.w, v.h);
      const adv = el('details'), advBox = el('div', null, 'vc-grid');
      adv.append(el('summary', 'Reducir también resolución, FPS o audio (opcional)'), advBox);
      advBox.append(
        select('height', 'Resolución', [['0', 'Original (' + v.w + ' × ' + v.h + ')'], ...[1080, 720, 480].filter(h => h < side).map(h => [h, h + 'p'])]),
        select('fps', 'FPS', [['0', 'Originales' + (v.fps ? ' (' + +v.fps.toFixed(2) + ')' : '')], ...[30, 24].filter(f => !v.fps || f < v.fps - 0.5).map(f => [f, f + ' fps'])]),
        select('audio', 'Audio', a ? [['copy', /^(aac|mp3)$/.test(a.codec) ? 'Original, sin tocar' : 'AAC 192 kb/s (el original no cabe en MP4)'], ['128000', 'AAC 128 kb/s'], ['96000', 'AAC 96 kb/s'], ['none', 'Quitar el audio']] : [['none', 'El video no tiene audio']]));
      const mb = el('input'); mb.type = 'number'; mb.min = 1; mb.step = 'any'; mb.value = Math.max(1, Math.round(file.size / 2 ** 20 / 2));
      const mbL = el('label', 'Tamaño deseado (MB)'); mbL.append(mb); fields.mb = mb;
      const slow = el('input'); slow.type = 'checkbox'; const slowL = el('label', null, 'vc-check'); slowL.append(slow, ' Comprimir más a fondo (tarda bastante más)');
      const main = el('div', null, 'vc-grid');
      main.append(
        select('level', 'Cuánto comprimir', [['high', 'Sin diferencia visible (recomendado)'], ['mid', 'Equilibrado'], ['small', 'Mucho más liviano (se puede notar)'], ['size', 'Yo elijo el tamaño']]),
        mbL);
      const hot = await scan(file, info.duration);
      if (!live()) return;
      const at = el('input'), atT = el('span'), atL = el('label', null, 'vc-range');
      at.type = 'range'; at.min = 0; at.max = Math.max(0, info.duration - SAMPLE); at.step = 1; at.value = hot ? hot.peak : Math.floor(at.max / 2);
      const atShow = () => { atT.textContent = 'Probar desde ' + C.fmtDur(+at.value) + (hot && +at.value === hot.peak ? ' (el tramo más pesado del original)' : ' (elegido por ti)'); };
      at.oninput = atShow; atShow(); atL.append(atT, at);
      if (hot) atL.append(el('small', 'Bitrate del original: ' + (hot.midRate / 1e6).toFixed(1) + ' Mb/s normalmente y ' + (hot.peakRate / 1e6).toFixed(1) + ' Mb/s en el tramo más pesado.'));
      form.append(main, slowL, adv, atL);
      const sync = () => { mbL.hidden = fields.level.value !== 'size'; out.replaceChildren(); say(note, null); };
      const note = 'Original: ' + C.fmtBytes(file.size) + (info.duration ? ' · ' + C.fmtDur(info.duration) : '') +
        '. Comprimir el video siempre pierde algo de detalle; prueba una muestra antes para compararlo.' +
        (v.bits > 8 || /smpte2084|arib-std-b67/.test(v.transfer) ? ' Aviso: es un video HDR o de 10 bits y saldrá en 8 bits, así que los colores pueden cambiar.' : '');
      form.onchange = sync; sync();

      // bytes del original en un tramo (video + audio); con ellos se sabe cuánto se redujo ese tramo
      const origBytes = start => hot.sums[Math.floor(start)] + (a && a.br ? a.br / 8 * SAMPLE : 0);
      async function work(isSample, first) {      // first: muestra ya hecha; entonces solo se promedian 2 tramos más
        const o = { level: fields.level.value, height: +fields.height.value, fps: +fields.fps.value, audio: fields.audio.value, mb: parseFloat(mb.value), slow: slow.checked };
        if (o.level === 'size' && !(o.mb > 0 && info.duration)) return say('Escribe un tamaño en MB (y el video debe informar su duración).', null, 'alert err');
        const pl = plan(info, o);
        if (o.level === 'size' && pl.vRate < 100e3) return say('Ese tamaño es demasiado pequeño para ' + C.fmtDur(info.duration) + ' de video. Pide más MB o reduce el audio.', null, 'alert err');
        const dur = info.duration, from = isSample ? +at.value : 0;
        const args = [...(isSample ? ['-ss', String(from), '-t', String(SAMPLE)] : []), '-i', '$IN', ...pl.args];
        const me = ++job; let t0 = Date.now(), timer = 0; form.disabled = true; if (!first) out.replaceChildren();
        const saved = [...btns.childNodes];
        const restore = () => { clearInterval(timer); form.disabled = false; btns.replaceChildren(...saved); };
        btns.replaceChildren(button('Cancelar', () => { job++; E.dispose(); restore(); say('Cancelado.', null); }));
        try {
          await ready();
          if (me !== job || !live()) return E.dispose();
          say(isSample ? 'Creando la muestra…' : 'Comprimiendo…', -1);
          t0 = Date.now();
          if (isSample) timer = setInterval(() => say('Comprimiendo solo ' + SAMPLE + ' segundos… llevo ' + C.fmtDur((Date.now() - t0) / 1000), -1), 1000);
          if (first) {
            const rates = [first.rate]; let comp = first.rate * SAMPLE, orig = origBytes(first.from);
            for (const start of [hot.mid, hot.low]) {
              const x = await E.run(['-ss', String(start), '-t', String(SAMPLE), '-i', '$IN', ...pl.args], () => {});
              if (me !== job || !live()) return E.dispose();
              if (x.type !== 'done') { E.dispose(); restore(); return fail(new Error(''), x.err); }
              rates.push(x.data.length / SAMPLE); comp += x.data.length; orig += origBytes(start);
            }
            E.dispose(); restore(); first.button.remove();
            return say('Peso final estimado: ~' + C.fmtBytes(file.size * comp / orig) + ' (con 3 tramos). Tope pesimista, si todo fuera como el tramo más exigente: ~' + C.fmtBytes(Math.max(...rates) * dur) + '.', null);
          }
          const r = await E.run(args, p => {
            if (!live()) return E.dispose();
            if (isSample) return;
            p = Math.max(0, Math.min(1, p)); const s = (Date.now() - t0) / 1000;
            say('Comprimiendo… ' + Math.round(p * 100) + ' %' + (p > 0.01 && s > 8 ? ' · quedan ~' + C.fmtEta(s * (1 - p) / p) : ''), p);
          });
          let shots = null;
          if (isSample && r.type === 'done' && me === job && live()) {
            const fps = o.fps && (!v.fps || v.fps > o.fps + 0.5) ? o.fps : (v.fps || 30);
            const n = v.w * v.h > 1920 * 1080 ? 3 : 5, len = dur ? Math.min(SAMPLE, dur - from) : SAMPLE;
            const step = Math.max(1, Math.floor(len * fps / n));
            const still = pre => E.run([...pre.input, '-map', '0:v:0', '-an', '-vf', [...pre.vf, 'select=not(mod(n\\,' + step + '))', 'format=rgb24', 'tile=1x' + n].join(','),
              '-frames:v', '1', '-c:v', 'png', '-compression_level', '1', '-f', 'image2', '-update', '1'], () => {});
            clearInterval(timer); say('Sacando los fotogramas para comparar…', -1);
            const x = await still({ input: ['-ss', String(from), '-t', String(SAMPLE), '-i', '$IN'], vf: o.fps && fps === o.fps ? ['fps=' + fps] : [] });
            await E.load(() => {}); await E.open(new File([r.data], 'muestra.mp4'));
            const y = await still({ input: ['-i', '$IN'], vf: [] });
            if (x.type === 'done' && y.type === 'done') shots = { x: x.data, y: y.data, n, step, fps };
          }
          E.dispose();
          if (!live()) return;
          restore();
          if (r.type !== 'done') return fail(new Error(''), r.err);
          const blob = new Blob([r.data], { type: 'video/mp4' }), url = mkUrl(blob);
          const player = src => { const p = el('video'); p.controls = true; p.playsInline = true; p.src = src; return p; };
          if (isSample) {
            const len = dur ? Math.min(SAMPLE, dur - from) : SAMPLE, ratio = (dur || len) / len;
            const est = hot ? file.size * blob.size / origBytes(from) : blob.size * ratio, total = (Date.now() - t0) / 1000 * ratio;
            const movie = player(url);
            if (shots) {
              const png = d => mkUrl(new Blob([d], { type: 'image/png' }));
              movie.onloadedmetadata = () => movie.before(compare(el, png(shots.x), png(shots.y), shots.n, movie.videoWidth + ' / ' + movie.videoHeight, shots.step, shots.fps));
              out.append(el('p', 'Compara la nitidez en los fotogramas. Debajo puedes reproducir la muestra para juzgar el movimiento.'), movie);
            } else out.append(el('p', 'No pude sacar los fotogramas para comparar (puede faltar memoria). Aquí está la muestra comprimida.', 'alert'), movie);
            if (hot && dur >= SAMPLE * 3) {
              const avg = button('Promediar con 2 tramos más', () => work(true, { rate: blob.size / len, from, button: avg }));
              out.append(avg);
            }
            const rate = n => (n * 8 / 1e6).toFixed(1) + ' Mb/s';
            say('Peso final estimado: ~' + C.fmtBytes(est) + ' (original ' + C.fmtBytes(file.size) + (dur ? ', de ' + rate(file.size / dur) + ' a ' + rate(blob.size / len) : '') +
              '). Comprimir todo tardaría ~' + C.fmtEta(total) + '. Es una estimación a partir de un solo tramo.' + (est >= file.size ? ' Con este ajuste no ahorrarías espacio: elige más compresión o quédate con el original.' : ''), null);
            if (total > 1200) {
              const code = el('code', C.nativeCmd(file, { args: ['-i', '$IN', ...pl.args] }), 'vc-cmd');
              out.append(el('p', 'Es mucho para el navegador. En un computador con FFmpeg este comando suele ser bastante más rápido:'), code);
            }
            return;
          }
          if (blob.size >= file.size) return say('El resultado pesa ' + C.fmtBytes(blob.size) + ', no menos que el original: ya estaba bien comprimido. Quédate con el original o elige más compresión.', null, 'alert');
          const link = el('a', 'Descargar video comprimido', 'btn primary'); link.href = url; link.download = file.name.replace(/\.[^.]+$/, '') + '-comprimido.mp4';
          out.append(player(url), link);
          say('Listo en ' + C.fmtDur((Date.now() - t0) / 1000) + ': de ' + C.fmtBytes(file.size) + ' a ' + C.fmtBytes(blob.size) + ' (' + Math.round((1 - blob.size / file.size) * 100) + ' % menos). El original no se modificó.', null, 'alert ok');
        } catch (e) { console.error('[comprimir-video]', e); E.dispose(); if (live()) { restore(); fail(e); } }
      }
      btns.replaceChildren(button('Comprimir video', () => work(false), true), button('Probar con 5 segundos', () => work(true)));
    },
  });
})();
