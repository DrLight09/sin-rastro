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

  let session = 0, urls = [];
  const freeUrls = () => { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; };
  const mkUrl = b => { const u = URL.createObjectURL(b); urls.push(u); return u; };

  Visor.actions.register({
    id: 'video-compress', order: 26,
    label: 'Comprimir video', desc: 'Reduce el peso conservando resolución, FPS y audio originales.',
    title: 'Comprimir video',
    lede: 'Por defecto no cambia la resolución ni los FPS y el audio se copia sin tocar. Tú decides cuánto comprimir.',
    accepts: es => es.length === 1 && (Visor.is(es[0], 'video') || EXTS.test(es[0].name)),
    confirmLeave: () => !E.busy || confirm('Hay una compresión en curso. Si sales, se cancela. ¿Salir?'),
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
      try {
        await ready(); say('Analizando el video…', -1);
        const pr = await E.probe();
        info = C.parseProbe(JSON.parse(pr.out));
        E.dispose();
        if (!live()) return;
        if (!info) return say('Este archivo no contiene una pista de video.', null, 'alert err');
      } catch (e) { console.error('[comprimir-video]', e); E.dispose(); if (live()) fail(e); return; }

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
      form.append(main, slowL, adv);
      const sync = () => { mbL.hidden = fields.level.value !== 'size'; out.replaceChildren(); say(note, null); };
      const note = 'Original: ' + C.fmtBytes(file.size) + (info.duration ? ' · ' + C.fmtDur(info.duration) : '') +
        '. Comprimir el video siempre pierde algo de detalle; prueba una muestra antes para compararlo.' +
        (v.bits > 8 || /smpte2084|arib-std-b67/.test(v.transfer) ? ' Aviso: es un video HDR o de 10 bits y saldrá en 8 bits, así que los colores pueden cambiar.' : '');
      form.onchange = sync; sync();

      async function work(isSample) {
        const o = { level: fields.level.value, height: +fields.height.value, fps: +fields.fps.value, audio: fields.audio.value, mb: parseFloat(mb.value), slow: slow.checked };
        if (o.level === 'size' && !(o.mb > 0 && info.duration)) return say('Escribe un tamaño en MB (y el video debe informar su duración).', null, 'alert err');
        const pl = plan(info, o);
        if (o.level === 'size' && pl.vRate < 100e3) return say('Ese tamaño es demasiado pequeño para ' + C.fmtDur(info.duration) + ' de video. Pide más MB o reduce el audio.', null, 'alert err');
        const dur = info.duration, from = isSample ? Math.max(0, dur / 2 - SAMPLE / 2) : 0;
        const args = [...(isSample ? ['-ss', String(from), '-t', String(SAMPLE)] : []), '-i', '$IN', ...pl.args];
        const t0 = Date.now(); form.disabled = true; out.replaceChildren();
        const saved = [...btns.childNodes];
        const restore = () => { form.disabled = false; btns.replaceChildren(...saved); };
        btns.replaceChildren(button('Cancelar', () => { E.dispose(); restore(); say('Cancelado.', null); }));
        try {
          await ready();
          say(isSample ? 'Creando la muestra…' : 'Comprimiendo…', -1);
          const r = await E.run(args, p => {
            if (!live()) return E.dispose();
            if (isSample) return;
            p = Math.max(0, Math.min(1, p)); const s = (Date.now() - t0) / 1000;
            say('Comprimiendo… ' + Math.round(p * 100) + ' %' + (p > 0.01 && s > 8 ? ' · quedan ~' + C.fmtEta(s * (1 - p) / p) : ''), p);
          });
          E.dispose();
          if (!live()) return;
          restore();
          if (r.type !== 'done') return fail(new Error(''), r.err);
          const blob = new Blob([r.data], { type: 'video/mp4' }), url = mkUrl(blob);
          const player = src => { const p = el('video'); p.controls = true; p.playsInline = true; p.src = src; return p; };
          if (isSample) {
            const len = Math.min(SAMPLE, dur || SAMPLE), est = blob.size * (dur || len) / len;
            const fig = (t, p) => { const f = el('figure'); f.append(el('figcaption', t), p); return f; };
            const cmp = el('div', null, 'vc-grid'); cmp.append(fig('Original', player(mkUrl(file) + '#t=' + from + ',' + (from + len))), fig('Comprimido', player(url))); out.append(cmp);
            say('Tamaño final estimado: ~' + C.fmtBytes(est) + ' (original ' + C.fmtBytes(file.size) + '). Es una estimación a partir de ' + Math.round(len) + ' segundos; míralos en pantalla completa.', null);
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
