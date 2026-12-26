/* Comparador unificado: cabecera con modos, escenario, transporte y panel de datos. */
import { h, icon, mount } from '../../../shared/dom.js';
import * as fmt from '../../../shared/format.js';
import { measureFps, waitFor } from '../analysis/probe.js';
import { sameMoment, needsMoment } from '../analysis/moment.js';
import { removeItems } from '../library.js';
import { measure, qualityTable } from '../quality-view.js';
import { similarity } from '../analysis/quality/image.js';
import { createStage, letter } from './stage.js';
import { createPlayer } from './player.js';
import { frameIndex } from './sync-math.js';
import { hasAudio, frameTimes, averageFps } from '../analysis/tracks.js';
import { fillPanel } from './panel.js';

const MODES = [['side', 'Lado a lado'], ['curtain', 'Cortina'], ['flip', 'Alternar'], ['diff', 'Diferencia']];
const HINTS = { diff: 'Lo negro es idéntico; lo que brilla es distinto.', side: '', curtain: 'Arrastra el divisor.', flip: 'Toca la imagen para cambiar de archivo.' };
const SURE = .97, GOOD = .9;   // parecido mínimo para fiarse de un desfase
const stamp = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0').replace('.', ',')}`;
const wide = () => matchMedia('(min-width: 800px)').matches;

export function createCompare({ onClose }) {
  const root = h('section', { class: 'cmpv', hidden: true });
  let session = null;

  function open(items, options = {}) {
    close();
    const L = items.slice(0, 4);
    let player = null;
    const frames = [];
    const offsetsNow = L.map(() => 0);
    const stage = createStage(L, { offsets: offsetsNow, playing: () => !!player?.playing, busy: () => !!player?.busy }), urls = stage.urls, videos = L.some(i => i.timed);
    const s = session = { L, stage, alive: true, search: 0 };
    player = s.player = createPlayer(L, stage.media, () => tick(), offsetsNow, { frames, onSettled: () => stage.screen.present(true) });

    const btn = (text, onclick, cls = '') => h('button', { type: 'button', class: 'cmpv-btn ' + cls, text, onclick });
    const iconBtn = (name, label, onclick) => h('button', { type: 'button', class: 'vz-dark', 'aria-label': label, title: label, onclick }, icon(name));
    const pick = (label, list, value, onchange) => {
      const el = h('select', { class: 'cmpv-select', 'aria-label': label, onchange: () => onchange(+el.value) }, list.map(([v, t]) => new Option(t, v)));
      el.value = value;
      return el;
    };
    const status = h('p', { class: 'cmpv-status', role: 'status' });
    const say = (text, retry) => {
      status.textContent = text;
      if (retry) status.append(' ', h('button', { type: 'button', class: 'cmpv-btn', text: 'Reintentar', onclick: retry }));
    };

    /* cabecera */
    const tabs = MODES.map(([mode, text]) => btn(text, () => setMode(mode)));
    const panel = h('aside', { class: 'cmpv-panel', 'aria-label': 'Datos de la comparación' });
    const panelBtn = iconBtn('info', 'Datos y acciones (I)', () => showPanel(panel.hidden));
    function showPanel(on) { panel.hidden = !on; panelBtn.setAttribute('aria-pressed', String(on)); }
    const full = document.fullscreenEnabled ? btn('Pantalla completa', () => document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen().catch(() => {}), 'cmpv-full') : null;
    const names = L.map((it, k) => [k, `${letter(k)} · ${it.file.name}`]);
    const pairA = pick('Primer archivo', names, 0, v => setPair(v, stage.view.b));
    const pairB = pick('Segundo archivo', names, 1, v => setPair(stage.view.a, v));
    const pair = h('div', { class: 'cmpv-pair', hidden: true }, pairA, h('span', { text: 'y' }), pairB);

    /* transporte */
    const play = btn('Reproducir', () => player.toggle(), 'cmpv-play');
    const clock = h('span', { class: 'cmpv-clock' });
    const seek = h('input', { type: 'range', class: 'cmpv-seek', min: 0, step: .01, 'aria-label': 'Instante', oninput: () => { const t = +seek.value; player.pause(); player.seek(t); } });   // leer antes: pausar repinta la barra
    const step = dir => player.step(dir);
    const sound = pick('Sonido', [[-1, 'Sin sonido']], -1, k => player.listen(k));
    sound.disabled = true;
    /* solo se ofrece el sonido de lo que de verdad tiene pista de audio */
    Promise.all(L.map(it => it.audio ? true : it.timed ? hasAudio(it.file) : false)).then(list => {
      list.forEach((yes, k) => { if (L[k].timed && yes !== false) sound.add(new Option('Sonido de ' + letter(k), k)); });
      sound.disabled = sound.options.length < 2;
      if (sound.disabled) sound.options[0].text = 'Sin pista de audio';
    });
    const zoom = h('input', { type: 'range', min: 1, max: 8, step: .1, value: 1, 'aria-label': 'Zoom', oninput: () => setZoom(+zoom.value) });
    const zoomTxt = h('span', { class: 'cmpv-clock', text: '1×' });
    function setZoom(z) {
      stage.set(z <= 1.01 ? { zoom: 1, x: 50, y: 50 } : { zoom: z });
      zoom.value = stage.view.zoom; zoomTxt.textContent = stage.view.zoom.toLocaleString('es-CO', { maximumFractionDigits: 1 }) + '×';
    }
    stage.onZoom = setZoom;

    /* desfase */
    const alignable = L[0].video && L.some((it, k) => k && it.video);
    const offsetInputs = [];
    const offsetRows = L.flatMap((it, k) => {
      if (!k || !it.video) return [];
      const input = offsetInputs[k] = h('input', { type: 'number', step: .05, value: 0, class: 'cmpv-num', 'aria-label': 'Desfase de ' + letter(k) + ' en segundos', onchange: () => { touched.add(k); player.setOffset(k, +input.value || 0); } });
      const nudge = d => btn((d > 0 ? '+' : '−') + Math.abs(d), () => { touched.add(k); input.value = Math.round((player.offsets[k] + d) * 100) / 100; player.setOffset(k, +input.value); });
      return [h('div', { class: 'cmpv-offset' }, h('span', { text: `Desfase ${letter(k)} (s)` }), nudge(-.1), input, nudge(.1), btn('Alinear solo', () => autoAlign(k, true)))];
    });
    const offsets = h('div', { class: 'cmpv-offsets', hidden: true }, offsetRows);
    const offsetBtn = alignable ? btn('Desfase', () => { offsets.hidden = !offsets.hidden; offsetBtn.setAttribute('aria-pressed', String(!offsets.hidden)); }) : null;

    const touched = new Set();
    async function autoAlign(k, force) {
      try {
        const name = letter(k);
        say(`Buscando el mismo momento de ${name}…`);
        const r = await sameMoment(L[0], L[k], { force, progress: p => { if (s.alive) say(`Buscando el mismo momento de ${name}… ${Math.round(p * 100)} %`); } });
        if (!s.alive || (!force && touched.has(k))) return;
        if (!r || r.quality < GOOD) return say(`No encontré el mismo momento en ${name}. Puedes reintentar o usar «Desfase».`, () => autoAlign(k, true));
        offsetInputs[k].value = r.offset; player.setOffset(k, r.offset); player.seek(player.start);
        say(`${name} alineado (${r.offset.toLocaleString('es-CO')} s). Se compara solo el tramo común.${r.quality >= SURE ? '' : ' Revísalo a ojo.'}`);
      } catch (e) { if (s.alive) say('No pude alinear: ' + e.message, () => autoAlign(k, true)); }
    }
    async function alignAll() {
      for (let k = 1; k < L.length && s.alive; k++) if (needsMoment(L[0], L[k])) await autoAlign(k);
    }

    function tick() {
      seek.min = player.start; seek.max = player.duration || 1; seek.value = player.time;
      const numbers = frames.flatMap((times, k) => times ? [`${letter(k)} ${frameIndex(times, Math.max(0, player.time + player.offsets[k])) + 1}`] : []).join(', ');
      clock.textContent = player.playing ? `${fmt.duration(Math.floor(player.time - player.start), 'auto')} / ${fmt.duration(player.duration - player.start, 'auto')}`
        : `${stamp(player.time)}${numbers ? `, cuadro ${numbers}` : ''}`;
      play.textContent = player.playing ? 'Pausa' : 'Reproducir';
    }
    /* medidas de calidad, y parecido SSIM/PSNR de los dos elegidos con el desfase que se esté usando */
    const quality = h('div', { class: 'cmpv-quality' });
    const measureBtn = h('button', { type: 'button', class: 'btn primary', text: '¿Cuál tiene mejor calidad?', onclick: () => runQuality() });
    async function fidelity(a, b) {
      const [x, y] = [L[a], L[b]];
      if (x.audio || y.audio || x.unreadable || y.unreadable) return null;
      if (x.video !== y.video) return 'No calculo SSIM entre una imagen y un video.';
      if (Math.abs(x.w / x.h - y.w / y.h) / (x.w / x.h) > .02) return 'No calculo SSIM porque tienen proporciones distintas.';
      const small = x.w * x.h <= y.w * y.h ? x : y, k = Math.min(1, 1280 / Math.max(small.w, small.h));
      const w = Math.max(8, Math.round(small.w * k)), hh = Math.max(8, Math.round(small.h * k));
      const shift = player.offsets[b] - player.offsets[a], res = [];
      const load = async i => {
        const el = h(L[i].video ? 'video' : 'img', { muted: true, preload: 'auto' });
        const ready = waitFor(el, L[i].video ? 'loadeddata' : 'load');
        el.src = urls[i];
        await ready;
        return el;
      };
      const ea = await load(a), eb = await load(b);
      try {
        if (!x.video) res.push(similarity(ea, eb, w, hh));
        else {
          const lo = Math.max(0, -shift), hi = Math.min(x.duration, y.duration - shift);
          if (hi - lo < 1) return 'No comparten un tramo en común: no hay fotogramas que comparar.';
          for (let i = 0; i < 5 && s.alive; i++) {
            const t = lo + (hi - lo) * (i + .5) / 5;
            for (const [el, time] of [[ea, t], [eb, t + shift]]) { const seeked = waitFor(el, 'seeked'); el.currentTime = time; await seeked; }
            res.push({ ...similarity(ea, eb, w, hh), t: t - player.offsets[a] });
          }
        }
      } finally { for (const el of [ea, eb]) { el.removeAttribute('src'); el.load?.(); } }
      if (!res.length) return null;
      const mse = res.reduce((t, r) => t + r.mse, 0) / res.length, ssim = res.reduce((t, r) => t + r.ssim, 0) / res.length;
      const n = (v, d) => v.toLocaleString('es-CO', { maximumFractionDigits: d });
      s.worst = x.video ? res.reduce((m, r) => (r.ssim < m.ssim ? r : m)).t : null;
      return `SSIM ${n(ssim, 4)} (1 = idénticos) y PSNR ${mse ? n(10 * Math.log10(65025 / mse), 1) + ' dB' : 'infinito'} entre ${letter(a)} y ${letter(b)}` +
        (x.video ? `, en 5 momentos${Math.abs(shift) > .04 ? ` con desfase de ${n(shift, 2)} s` : ''}.` : '.');
    }
    async function runQuality() {
      const id = s.measure = (s.measure || 0) + 1, stale = () => !s.alive || id !== s.measure;
      const { a, b } = stage.view;
      measureBtn.disabled = true;
      const line = text => mount(quality, h('p', { role: 'status', text }));
      try {
        line('Midiendo…');
        const reports = [];
        for (const [i, it] of L.entries()) {
          try { reports.push(await measure(it, t => { if (!stale()) line(`${letter(i)}: ${t}`); })); }
          catch (e) { reports.push({ rows: [], notes: [e.message || 'No pude medirlo.'] }); }
          if (stale()) return;
        }
        await alignAll();
        if (stale()) return;
        line('Calculando el parecido…');
        const fid = await fidelity(a, b).catch(() => 'No pude comparar los fotogramas. Toca «Volver a medir» para reintentar.');
        if (stale()) return;
        mount(quality, ...[fid ? h('p', { class: 'cmpv-ssim', text: fid }) : null, fid && s.worst != null ? h('button', { type: 'button', class: 'btn', text: 'Ver el momento más distinto', onclick: () => { player.pause(); player.seek(s.worst); setMode('diff'); } }) : null, qualityTable(reports, L.map((_, i) => letter(i)))]);
      } catch (e) { if (!stale()) line('No pude terminar la medida: ' + (e.message || e)); }
      finally { if (!stale()) { measureBtn.disabled = false; measureBtn.textContent = 'Volver a medir'; } }
    }

    const refill = () => fillPanel(panel, L, stage.view, {
      extra: [h('p', { class: 'cmpv-like', text: 'Análisis opcional y más lento: mide nitidez, ruido, audio y cuánto difieren, para decidir cuál conservar.' }), measureBtn, quality],
      actions: !options.review,
      keep: async it => { player.pause(); if (await removeItems(L.filter(x => x !== it), (L.length - 1) + ' archivos de esta comparación')) onClose(); },
      remove: async it => { player.pause(); if (await removeItems([it], '«' + it.file.name + '»')) onClose(); },
    });
    function setPair(a, b) {
      if (a === b) b = (a + 1) % L.length;
      pairA.value = a; pairB.value = b;
      stage.set({ a, b }); refill();
    }
    function setMode(mode) {
      stage.set({ mode, held: false });
      stage.screen.refresh();
      tabs.forEach((t, i) => t.setAttribute('aria-pressed', String(MODES[i][0] === mode)));
      pair.hidden = L.length === 2 || mode === 'side';
      say(HINTS[mode]);
    }

    /* mantener pulsado avanza cuadro tras cuadro */
    const stepper = (name, label, dir) => {
      let wait, repeat;
      const stop = () => { clearTimeout(wait); clearInterval(repeat); };
      const b = h('button', { type: 'button', class: 'cmpv-btn cmpv-step', onclick: () => step(dir) }, icon(name));
      b.setAttribute('aria-label', label);
      b.addEventListener('pointerdown', () => { wait = setTimeout(() => { repeat = setInterval(() => (s.alive ? step(dir) : stop()), 120); }, 400); });
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
      return b;
    };
    const review = options.review;
    const decide = review ? h('div', { class: 'cmpv-review' },
      h('div', { class: 'cmpv-nav' }, h('button', { type: 'button', class: 'cmpv-btn', onclick: review.prev }, icon('back')), h('strong', { text: review.title }), h('button', { type: 'button', class: 'cmpv-btn', onclick: review.next }, icon('next'))),
      h('span', { class: 'cmpv-space' }),
      h('span', { text: 'Quedarme con' }),
      ...L.map((it, k) => { const b = btn(letter(k), () => { if (!review.keep(it)) onClose(); }, 'cmpv-keep'); b.setAttribute('aria-label', 'Quedarme con ' + letter(k)); return b; }),
      btn(review.total > 2 ? 'Conservar todos' : 'Conservar ambos', () => { if (!review.keepAll()) onClose(); })) : null;
    if (decide) { const [prev, next] = decide.querySelectorAll('.cmpv-btn'); prev.disabled = !review.hasPrev; next.disabled = !review.hasNext; prev.setAttribute('aria-label', 'Grupo anterior'); next.setAttribute('aria-label', 'Grupo siguiente'); }

    mount(root,
      h('header', { class: 'cmpv-bar' }, iconBtn('back', 'Volver', onClose), h('div', { class: 'cmpv-seg', role: 'group', 'aria-label': 'Modo' }, tabs), h('span', { class: 'cmpv-space' }), full, panelBtn),
      decide,
      h('div', { class: 'cmpv-main' },
        h('div', { class: 'cmpv-center' }, pair, stage.root, status, offsets,
          h('div', { class: 'cmpv-transport' },
            videos ? [play, stepper('back', 'Cuadro anterior', -1), stepper('next', 'Cuadro siguiente', 1), h('div', { class: 'cmpv-time' }, seek, clock), sound, offsetBtn] : null,
            h('label', { class: 'cmpv-zoom' }, 'Zoom', zoom, zoomTxt))),
        panel));

    Object.assign(s, { setMode, setZoom, step, showPanel, panel, setHeld: held => { if (stage.view.mode === 'flip') stage.set({ held }); }, refill });
    root.hidden = false;
    setMode('side'); showPanel(wide() || !!options.measure); refill(); tick();
    if (options.measure) runQuality();
    else alignAll();

    (async () => {
      for (const [k, it] of L.entries()) {
        if (!it.video) continue;
        const times = await frameTimes(it.file);
        if (!s.alive) return;
        if (times) { frames[k] = times; it.fps = averageFps(times); }
        else if (it.fps == null) it.fps = await measureFps(it.file);   // formatos que no se pueden leer: paso por frecuencia
        if (!s.alive) return;
      }
      player.refresh(); refill();
    })();
  }

  function close() {
    if (!session) return;
    session.alive = false;
    session.player.destroy();
    session.stage.destroy();
    session = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    root.replaceChildren();
    root.hidden = true;
  }

  return {
    root, open, close,
    refresh() { session?.refill(); },
    pause() { session?.player.pause(); },
    key(e) {
      const s = session;
      if (!s || e.target.matches('input,select,textarea,.cmpv-handle') || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === ' ' && !e.target.matches('button')) s.player.toggle();
      else if (k === 'arrowleft' || k === 'arrowright') { const d = k === 'arrowleft' ? -1 : 1; if (e.shiftKey) s.player.seek(s.player.time + d); else s.step(d); }
      else if ('1234'.includes(k) && k) s.setMode(MODES[+k - 1][0]);
      else if (k === 'b') s.setHeld(true);
      else if (k === 'i') s.showPanel(s.panel.hidden);
      else return;
      e.preventDefault();
    },
    keyup(e) { if (e.key.toLowerCase() === 'b') session?.setHeld(false); },
  };
}
