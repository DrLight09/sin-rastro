/* Acción: convertir video a MP4 (H.264 + AAC) conservando la calidad.
   Analiza el archivo con ffprobe y elige la estrategia menos destructiva:
     1) remux:  solo cambia el contenedor (video y audio se copian bit a bit);
     2) audio:  video copiado, solo el audio pasa a AAC;
     3) completo: recodifica a H.264 (CRF 18) + AAC, con resolución, FPS, proporción y orientación originales.
   Motor: FFmpeg compilado a WebAssembly (docs/ffmpeg/), cargado bajo demanda y ejecutado en un Web Worker.
   Todo ocurre en el navegador; el archivo original solo se lee. */
(() => {
  'use strict';
  const CORE_URL = 'ffmpeg/ffmpeg-core.js', WASM_URL = 'ffmpeg/ffmpeg-core.wasm', WASM_BYTES = 32232419;   // solo para la barra de descarga; si cambias el motor, actualízalo
  const EXTS = /\.(wmv|asf|avi|mkv|mov|mp4|m4v|webm|flv|f4v|3gp|3g2|mpe?g|m2ts|mts|ts|vob|ogv|divx|mxf)$/i;
  const BIG_FILE = 600 * 2 ** 20;            // por encima de esto no se usa faststart (reescribe todo el MP4 en memoria)

  /* ---------- 1. Worker (se serializa con toString: no puede usar nada de fuera) ---------- */
  function workerMain() {
    let core = null, logs = [], inPath = '/in/input';
    const post = (m, tr) => self.postMessage(m, tr || []);
    const lines = t => logs.filter(m => m.type === t).map(m => m.message);
    self.onmessage = async ({ data: d }) => {
      try {
        if (d.type === 'load') {
          importScripts(d.coreURL);
          core = await self.createFFmpegCore({ wasmBinary: d.wasm, mainScriptUrlOrBlob: d.coreURL + '#' + btoa(JSON.stringify({ wasmURL: d.coreURL.replace(/\.js$/, '.wasm'), workerURL: '' })) });
          core.setLogger(m => { logs.push(m); if (logs.length > 600) logs.splice(0, 200); });
          core.setProgress(p => post({ type: 'progress', p: p.progress }));
          post({ type: 'loaded' });
        } else if (d.type === 'open') {
          try {                                            // sin copiar el archivo a memoria
            core.FS.mkdir('/in');
            core.FS.mount(core.FS.filesystems.WORKERFS, { blobs: [{ name: 'input', data: d.file }] }, '/in'); inPath = '/in/input';
          } catch (e) {                                    // alternativa: copia en memoria
            inPath = '/input'; core.FS.writeFile(inPath, new Uint8Array(await d.file.arrayBuffer()));
          }
          post({ type: 'opened' });
        } else if (d.type === 'probe') {
          logs = []; core.setTimeout(-1);
          core.ffprobe('-v', 'error', '-show_format', '-show_streams', '-of', 'json', inPath);
          const ret = core.ret; core.reset();
          post({ type: 'probed', ret, out: lines('stdout').join('\n'), err: lines('stderr').slice(-8) });
        } else if (d.type === 'run') {
          logs = []; core.setTimeout(-1);
          core.exec('-hide_banner', '-y', ...d.args.map(a => a === '$IN' ? inPath : a), 'out.mp4');
          const ret = core.ret; core.reset();
          if (ret === 0) { const data = core.FS.readFile('out.mp4'); try { core.FS.unlink('out.mp4'); } catch (e) {} post({ type: 'done', data }, [data.buffer]); }
          else { try { core.FS.unlink('out.mp4'); } catch (e) {} post({ type: 'failed', ret, err: lines('stderr').slice(-10) }); }
        }
      } catch (e) { post({ type: 'error', message: String((e && e.message) || e) }); }
    };
  }

  /* ---------- 2. Motor: un worker a la vez, una petición a la vez ---------- */
  const Engine = (() => {
    let w = null, cur = null, onProg = null, busy = false;
    const send = (msg, transfer) => new Promise((res, rej) => { cur = { res, rej }; w.postMessage(msg, transfer || []); });
    async function download(onPct) {                       // el motor pesa ~32 MB; la primera vez se baja, luego sale del caché
      const r = await fetch(WASM_URL);
      if (!r.ok) throw new Error('No pude cargar el motor de conversión (' + r.status + ').');
      const rd = r.body && r.body.getReader();
      if (!rd) return new Uint8Array(await r.arrayBuffer());
      const parts = []; let n = 0;
      for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onPct(Math.min(1, n / WASM_BYTES)); }
      const out = new Uint8Array(n); let o = 0;                // tamaño exacto: WebAssembly no admite bytes sobrantes
      for (const c of parts) { out.set(c, o); o += c.length; }
      return out;
    }
    return {
      get busy() { return busy; },
      get alive() { return !!w; },
      dispose() { if (w) { w.onmessage = w.onerror = null; w.terminate(); w = null; } if (cur) { cur.rej(new Error('cancelado')); cur = null; } busy = false; },
      async load(onPct) {
        this.dispose();
        const bin = await download(onPct);
        const url = URL.createObjectURL(new Blob(['(' + workerMain.toString() + ')()'], { type: 'text/javascript' }));
        w = new Worker(url); URL.revokeObjectURL(url);
        w.onmessage = ({ data: d }) => {
          if (d.type === 'progress') { if (onProg) onProg(d.p); return; }
          const c = cur; cur = null; if (!c) return;
          d.type === 'error' ? c.rej(new Error(d.message)) : c.res(d);
        };
        w.onerror = e => { const c = cur; cur = null; if (c) c.rej(new Error(e.message || 'El motor se detuvo.')); };
        await send({ type: 'load', coreURL: new URL(CORE_URL, location.href).href, wasm: bin.buffer }, [bin.buffer]);
      },
      open: file => send({ type: 'open', file }),
      probe: () => send({ type: 'probe' }),
      async run(args, onProgress) { busy = true; onProg = onProgress; try { return await send({ type: 'run', args }); } finally { busy = false; onProg = null; } },
    };
  })();

  /* ---------- 3. Análisis: interpreta la salida de ffprobe ---------- */
  const num = x => { x = parseFloat(x); return isFinite(x) ? x : 0; };
  const ratio = s => { const m = /^(\d+)\/(\d+)$/.exec(s || ''); return m && +m[2] ? +m[1] / +m[2] : num(s); };
  function parseProbe(j) {
    const f = j.format || {}, S = j.streams || [];
    const v = S.find(s => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
    const a = S.find(s => s.codec_type === 'audio');
    if (!v) return null;
    const side = (v.side_data_list || []).find(x => x.rotation != null);
    const rot = side ? ((Math.round(-side.rotation) % 360) + 360) % 360 : ((Math.round(num(v.tags && v.tags.rotate)) % 360) + 360) % 360;
    const abr = a ? num(a.bit_rate) : 0, tot = num(f.bit_rate), dur = num(f.duration) || num(v.duration);
    const m = /(\d+)(?:le|be)?$/.exec(v.pix_fmt || '');
    return {
      container: f.format_name || '', size: num(f.size), duration: dur,
      v: { codec: v.codec_name, profile: v.profile, w: v.width, h: v.height, rot, pix: v.pix_fmt || '', bits: num(v.bits_per_raw_sample) || (/(10|12|14|16)(le|be)/.test(v.pix_fmt || '') ? +m[1] : 8),
           fps: ratio(v.avg_frame_rate) || ratio(v.r_frame_rate), br: num(v.bit_rate) || (tot ? Math.max(0, tot - abr) : 0),
           transfer: v.color_transfer || '', primaries: v.color_primaries || '' },
      a: a ? { codec: a.codec_name, ch: a.channels || 2, rate: num(a.sample_rate), br: abr, layout: a.channel_layout || '' } : null,
    };
  }

  /* ---------- 4. Estrategia ---------- */
  const NAMES = { h264: 'H.264 (AVC)', hevc: 'H.265 (HEVC)', wmv1: 'WMV 7', wmv2: 'WMV 8', wmv3: 'WMV 9', vc1: 'VC-1', msmpeg4v3: 'MS MPEG-4 v3', msmpeg4v2: 'MS MPEG-4 v2', mpeg4: 'MPEG-4 Parte 2', mpeg2video: 'MPEG-2', vp8: 'VP8', vp9: 'VP9', av1: 'AV1', theora: 'Theora', mjpeg: 'Motion JPEG', h263: 'H.263', flv1: 'Sorenson (FLV)',
    aac: 'AAC', mp3: 'MP3', wmav1: 'WMA 1', wmav2: 'WMA 2', wmapro: 'WMA Pro', ac3: 'Dolby AC-3', eac3: 'Dolby E-AC-3', opus: 'Opus', vorbis: 'Vorbis', flac: 'FLAC', mp2: 'MP2', amr_nb: 'AMR', alac: 'ALAC' };
  const CONT = { asf: 'WMV / ASF', avi: 'AVI', flv: 'FLV', mpegts: 'MPEG-TS', mpeg: 'MPEG-PS', ogg: 'Ogg', 'matroska,webm': 'Matroska / WebM', 'mov,mp4,m4a,3gp,3g2,mj2': 'MP4 / MOV / 3GP' };
  const codecName = c => NAMES[c] || (/^pcm_/.test(c || '') ? 'PCM (sin compresión)' : (c || 'desconocido'));
  const odd = n => n % 2 === 1;

  function plan(info, opts = {}) {
    const { v, a } = info;
    const vCopy = !opts.forceVideo && ((v.codec === 'h264' && /^yuvj?420p$/.test(v.pix)) || (v.codec === 'hevc' && /^yuv420p(10le)?$/.test(v.pix)));
    const aCopy = !a || a.codec === 'aac' || a.codec === 'mp3';
    const notes = [];
    // Estimación de tiempo en el navegador (un hilo): calibrada con un celular real, ≈0,25× tiempo real a 1360×680.
    const estSec = vCopy ? 0 : (info.duration || 0) * 4 * (v.w * v.h) / (1360 * 680);
    const preset = estSec > 600 && info.size <= 600 * 2 ** 20 ? 'superfast' : 'veryfast';   // más rápido, archivo algo mayor; no en archivos enormes (memoria)
    const heavy = !vCopy && (estSec > 1200 || info.size > 1.5 * 2 ** 30);
    const args = ['-i', '$IN', '-map', '0:v:0', ...(a ? ['-map', '0:a:0?'] : []), '-sn', '-dn', '-map_chapters', '-1'];
    if (vCopy) args.push('-c:v', 'copy', ...(v.codec === 'hevc' ? ['-tag:v', 'hvc1'] : []));
    else {
      args.push('-c:v', 'libx264', '-preset', preset, '-crf', '18', '-pix_fmt', 'yuv420p', '-profile:v', 'high');
      if (odd(v.w) || odd(v.h)) { args.push('-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2'); notes.push('El ancho o el alto es impar; H.264 necesita medidas pares, así que se recorta 1 píxel en ese lado.'); }
    }
    if (!a) args.push('-an');
    else if (aCopy) args.push('-c:a', 'copy');
    else {
      const ch = a.ch || 2, lo = ch === 1 ? 96e3 : ch === 2 ? 128e3 : 64e3 * ch, hi = ch === 1 ? 160e3 : ch === 2 ? 256e3 : 96e3 * ch;
      args.push('-c:a', 'aac', '-b:a', String(Math.round(Math.min(hi, Math.max(lo, a.br || 192e3 * ch / 2)) / 1000) * 1000));
    }
    if (info.size <= BIG_FILE) args.push('-movflags', '+faststart');
    else notes.push('El archivo es muy grande: se omite la optimización para streaming (faststart) para no agotar la memoria.');

    const hdr = /smpte2084|arib-std-b67/.test(v.transfer);
    if (!vCopy && hdr) notes.push('El video es HDR. Al recodificar a H.264 de 8 bits los colores pueden verse apagados.');
    if (!vCopy && v.bits > 8) notes.push('El video es de ' + v.bits + ' bits; se reduce a 8 bits para que lo reproduzca cualquier app.');
    if (!vCopy && v.w * v.h > 1920 * 1080) notes.push('Resolución superior a Full HD: recodificar en el navegador puede tardar mucho y usar bastante memoria.');
    if (vCopy && v.codec === 'hevc') notes.push('H.265 se copia tal cual. Si alguna app no lo reconoce, usa «Forzar H.264».');
    if (info.incomplete) notes.push('FFmpeg reportó avisos al leer el archivo (puede ser inofensivo, pero si la conversión falla o queda cortada, el archivo podría estar incompleto).');
    if (!vCopy && estSec >= 60 && !heavy) notes.push('Tiempo estimado en el navegador: unos ' + fmtEta(estSec) + ' (varía según tu equipo).');
    const mode = vCopy && aCopy ? 'remux' : vCopy ? 'audio' : 'full';
    const why = vCopy || opts.forceVideo ? '' : (v.codec === 'h264' || v.codec === 'hevc')
      ? 'El video es ' + codecName(v.codec) + ' en formato ' + (v.pix || 'desconocido') + ', un perfil que muchas apps (Telegram incluido) no reproducen bien, así que se recodifica a H.264 estándar de 8 bits.'
      : 'El video está en ' + codecName(v.codec) + ', un códec que no se puede guardar en un MP4 compatible, así que hay que recodificarlo.';
    const summary = {
      remux: 'Solo se cambia el contenedor a MP4: el video y el audio se copian tal cual, sin recodificar. No hay pérdida de calidad y es muy rápido.',
      audio: 'El video se copia sin tocarlo (sin pérdida). Solo el audio (' + codecName(a && a.codec) + ') se pasa a AAC, que es el que MP4 admite.',
      full: (opts.forceVideo ? 'Recodificación forzada a H.264. ' : why + ' ') + 'Se usa H.264 con CRF 18 (calidad visual casi idéntica) y se mantienen resolución, FPS, proporción y orientación.' + (aCopy ? ' El audio se copia sin tocar.' : ' El audio se pasa a AAC.') + ' Toda recodificación introduce una pérdida pequeña, inevitable en este caso.',
    }[mode];
    return { mode, args, notes, summary, estSec, heavy, preset, reencodes: mode !== 'remux', outV: vCopy ? 'copia' : 'H.264', outA: !a ? '—' : aCopy ? 'copia' : 'AAC' };
  }

  /* ---------- 5. Utilidades de presentación ---------- */
  const fmtBytes = n => n >= 2 ** 30 ? (n / 2 ** 30).toFixed(2) + ' GB' : n >= 2 ** 20 ? (n / 2 ** 20).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const fmtBr = b => b ? (b >= 1e6 ? (b / 1e6).toFixed(2) + ' Mb/s' : Math.round(b / 1e3) + ' kb/s') : 'no informado';
  const fmtDur = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
  const fmtEta = s => s < 90 ? Math.round(s) + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : (s / 3600).toFixed(1).replace('.0', '') + ' h';
  const q = a => /^[\w./:=+,%@-]+$/.test(a) ? a : '"' + a.replace(/(["\\$`])/g, '\\$1') + '"';
  function nativeCmd(file, pl) {                          // mismo trabajo con FFmpeg nativo (PC o Termux): multinúcleo, mucho más rápido
    const a = [];
    for (let i = 0; i < pl.args.length; i++) { const x = pl.args[i]; if (x === '-movflags') { i++; continue; } a.push(x === '$IN' ? file.name : x === 'superfast' ? 'veryfast' : x); }
    a.push('-movflags', '+faststart');
    return 'ffmpeg ' + a.map(q).join(' ') + ' ' + q(outName(file.name));
  }
  const outName = name => name.replace(/\.[^.]+$/, '') + (/\.mp4$/i.test(name) ? '-convertido' : '') + '.mp4';
  function friendly(e, log) {
    const t = (e && e.message || String(e)) + ' ' + (log || []).join(' ');
    if (/cancelado/.test(t)) return null;
    if (/Invalid data found|moov atom not found|could not find codec|Cannot determine format|ended prematurely|Invalid argument.*input/i.test(t)) return 'El archivo parece dañado o incompleto, y no se pudo leer lo suficiente para convertirlo.';
    if (/out of memory|OOM|Cannot enlarge|Memory\.grow|memory access out of bounds|RangeError|allocation failed/i.test(t))     // «Aborted()» aparece en cualquier fallo de FFmpeg: no indica falta de memoria
      return 'Se agotó la memoria del navegador con este archivo. Prueba con un computador, cierra otras pestañas, o usa un archivo más corto.';
    if (/Failed to fetch|NetworkError|cargar el motor|404/i.test(t)) return 'No pude cargar el motor de conversión. Abre la página desde su dirección web (no como archivo local) y comprueba tu conexión la primera vez.';
    return 'No se pudo convertir: ' + ((log && log.length ? log[log.length - 1] : '') || e.message || e);
  }

  /* ---------- 6. Pantalla ---------- */
  let session = 0, current = null;                          // current = { file, url } del trabajo abierto
  Visor.on('change', () => { if (current && !Engine.busy && !Visor.workspace.entries.some(e => e.file === current.file)) { Engine.dispose(); current = null; } });

  Visor.actions.register({
    id: 'video-mp4', order: 25,
    label: 'Convertir a MP4', desc: 'Analiza el video y lo pasa a MP4 sin perder calidad cuando es posible.',
    title: 'Convertir a MP4',
    lede: 'Elige la mejor forma de convertirlo: primero intenta solo cambiar el contenedor (sin recodificar); si no se puede, usa H.264 y AAC con alta calidad.',
    accepts: es => es.length === 1 && (Visor.is(es[0], 'video') || EXTS.test(es[0].name)),
    confirmLeave: () => !Engine.busy || Visor.ui.confirm('Hay una conversión en curso. Si sales, se cancela. ¿Salir?', { ok: 'Salir', danger: true }),
    async render(host, files) {
      const file = files[0], my = ++session, live = () => my === session && host.isConnected;
      if (current && current.url) URL.revokeObjectURL(current.url);
      Engine.dispose(); current = { file, url: null };
      const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
      const panel = el('div', null, 'tpanel vc'), status = el('p', '', 'vc-status'), bar = el('progress', null, 'vc-bar'), body = el('div'), btns = el('div', null, 'btns'), out = el('div');
      status.setAttribute('aria-live', 'polite'); bar.max = 1; bar.hidden = true; btns.style.marginTop = '14px';
      panel.append(el('h2', file.name), status, bar, body, btns, out); host.append(panel);
      const say = (t, p) => { status.textContent = t; status.className = 'vc-status'; if (p == null) bar.hidden = true; else { bar.hidden = false; p < 0 ? bar.removeAttribute('value') : (bar.value = p); } };
      const fail = (m) => { bar.hidden = true; status.className = 'alert err'; status.textContent = m; };
      const button = (label, fn, primary) => { const b = el('button', label, 'btn' + (primary ? ' primary' : '')); b.type = 'button'; b.onclick = fn; return b; };

      let info = null, pl = null;
      async function start() {
        btns.replaceChildren(); body.replaceChildren(); out.replaceChildren();
        try {
          say('Preparando el motor' + (Engine.alive ? '…' : ' (≈32 MB; solo se descarga la primera vez)…'), 0);
          await Engine.load(p => live() && say('Descargando el motor… ' + Math.round(p * 100) + ' %', p));
          if (!live()) return Engine.dispose();
          say('Analizando el archivo…', -1);
          await Engine.open(file);
          const pr = await Engine.probe();
          let j = null; try { j = JSON.parse(pr.out); } catch (e) { /* salida vacía */ }
          if (!live()) return;
          info = j && parseProbe(j); if (info && pr.ret) info.incomplete = true;
          if (!info) return fail(pr.ret ? 'El archivo parece dañado o no es un video que se pueda leer.' : 'Este archivo no contiene una pista de video.');
          showPlan();
        } catch (e) { console.error('[convertir-video]', e); if (live()) { const m = friendly(e); if (m) fail(m); Engine.dispose(); btns.replaceChildren(button('Reintentar', start)); } }
      }
      function showPlan(force) {
        pl = plan(info, { forceVideo: force });
        const v = info.v, a = info.a, rows = [
          ['Contenedor', CONT[info.container] || info.container || '—'],
          ['Video', codecName(v.codec) + (v.profile ? ' · ' + v.profile : '')],
          ['Resolución', v.w + ' × ' + v.h + (v.rot ? ' (girado ' + v.rot + '°)' : '')],
          ['FPS', v.fps ? +v.fps.toFixed(3) + ' fps' : 'no informado'],
          ['Bitrate de video', fmtBr(v.br)],
          ['Color', v.bits + ' bits' + (v.pix ? ' · ' + v.pix : '')],
          ['Audio', a ? codecName(a.codec) + ' · ' + (a.ch === 1 ? 'mono' : a.ch === 2 ? 'estéreo' : a.ch + ' canales') + (a.rate ? ' · ' + Math.round(a.rate / 1000 * 10) / 10 + ' kHz' : '') : 'sin audio'],
          ['Bitrate de audio', a ? fmtBr(a.br) : '—'],
          ['Duración · tamaño', (info.duration ? fmtDur(info.duration) : '—') + ' · ' + fmtBytes(file.size)],
        ];
        const dl = el('dl', null, 'vc-info'); rows.forEach(([k, t]) => dl.append(el('dt', k), el('dd', t)));
        const box = el('div', null, 'alert' + (pl.mode === 'full' ? '' : ' ok')); box.style.marginTop = '14px';
        const st = el('strong', pl.mode === 'remux' ? 'Sin recodificar · sin pérdida' : pl.mode === 'audio' ? 'Video intacto · solo cambia el audio' : 'Se recodifica · pérdida mínima');
        box.append(st, el('p', pl.summary)); box.lastChild.style.margin = '6px 0 0';
        pl.notes.forEach(n => { const p = el('p', '• ' + n); p.style.margin = '6px 0 0'; box.append(p); });
        body.replaceChildren(el('h3', 'Archivo original', 'vc-h'), dl, box);
        if (pl.heavy) {
          const cmd = nativeCmd(file, pl), h = el('div', null, 'alert'); h.style.marginTop = '10px';
          const t = el('p', 'En el navegador esto puede tardar unas ' + fmtEta(pl.estSec) + ' (estimación) y el resultado debe caber en la memoria del navegador. Con FFmpeg nativo suele ser mucho más rápido. Comando para pegar en una terminal (PC o Termux), en la carpeta del video:');
          t.style.margin = '6px 0'; const code = el('code', cmd); code.style.cssText = 'display:block;overflow-wrap:anywhere;user-select:all;font-size:.8125rem;margin-bottom:8px';
          const cp = button('Copiar comando', async () => { try { await navigator.clipboard.writeText(cmd); cp.textContent = 'Copiado'; } catch (e) { cp.textContent = 'Selecciona el texto y cópialo'; } });
          h.append(el('strong', 'Este video es pesado para el navegador: conviene convertirlo en PC o con Termux'), t, code, cp); body.append(h);
        }
        say('Listo para convertir.', null);
        btns.replaceChildren(button(pl.heavy ? 'Convertir aquí de todos modos' : 'Convertir a MP4', () => convert(force), true));
        if (pl.outV === 'copia' && !force) btns.append(button('Forzar H.264', () => showPlan(true)));
        if (force) btns.append(button('Volver a la opción sin pérdida', () => showPlan(false)));
      }
      async function convert(force) {
        const t0 = Date.now(); let used = pl;
        btns.replaceChildren(button('Cancelar', () => { Engine.dispose(); say('Conversión cancelada.', null); start(); }));
        out.replaceChildren();
        const prog = p => {
          if (!live()) return; p = Math.max(0, Math.min(1, p)); const sec = (Date.now() - t0) / 1000;
          say((used.mode === 'remux' ? 'Copiando… ' : 'Convirtiendo… ') + Math.round(p * 100) + ' %' + (p > 0.01 && sec > 8 ? ' · quedan ~' + fmtEta(sec * (1 - p) / p) : ''), p);
        };
        try {
          say(pl.mode === 'remux' ? 'Copiando…' : 'Convirtiendo…', -1);
          let r = await Engine.run(pl.args, prog);
          if (r.type === 'failed' && !pl.mode.includes('full')) {          // la copia directa falló: se recodifica el video
            used = plan(info, { forceVideo: true }); say('La copia directa no fue posible; recodificando…', -1);
            r = await Engine.run(used.args, prog);
          }
          if (!live()) return Engine.dispose();
          if (r.type !== 'done') { const m = friendly(new Error(''), r.err); fail(m); btns.replaceChildren(button('Reintentar', () => convert(force))); return; }
          const url = URL.createObjectURL(new Blob([r.data], { type: 'video/mp4' })); current.url = url;
          const name = outName(file.name);
          const a = el('a', 'Descargar ' + name, 'btn primary'); a.href = url; a.download = name; a.style.display = 'inline-flex'; a.style.alignItems = 'center'; a.style.textDecoration = 'none';
          const rep = used.mode === 'remux' ? 'Sin recodificar: calidad idéntica.' : used.mode === 'audio' ? 'Video sin cambios; audio convertido a AAC.' : 'Recodificado a H.264 (CRF 18) + AAC.';
          say('Listo en ' + fmtDur((Date.now() - t0) / 1000) + '. ' + rep + ' Tamaño: ' + fmtBytes(r.data.length) + ' (original: ' + fmtBytes(file.size) + '). El original no se modificó.', null);
          status.className = 'alert ok';
          btns.replaceChildren(a, button('Convertir otra vez', () => { current.url = null; URL.revokeObjectURL(url); showPlan(force); }));
          Engine.dispose();                                                  // libera la memoria de WebAssembly
        } catch (e) {
          if (!live()) return;
          console.error('[convertir-video]', e); const m = friendly(e);
          if (m) { Engine.dispose(); fail(m); btns.replaceChildren(button('Reintentar', start)); }      // «cancelado» no entra aquí
        }
      }
      await start();
    },
  });

  Visor.videoConv = { parseProbe, plan, outName, nativeCmd,
    Engine, friendly, fmtBytes, fmtDur, fmtEta };        // los usa 75-comprimir-video; el resto, para pruebas
})();
