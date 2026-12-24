/* Comparador unificado: cabecera con modos, escenario, transporte y panel de datos. */
import { h, icon } from '../../../shared/dom.js';
import * as fmt from '../../../shared/format.js';
import { measureFps, waitFor } from '../analysis/probe.js';
import { signatureOf } from '../analysis/signature.js';
import { findOffset } from '../analysis/offset.js';
import { removeItems } from '../library.js';
import { measure, qualityTable } from '../quality-view.js';
import { similarity } from '../analysis/quality/image.js';
import { createStage, letter } from './stage.js';
import { createPlayer } from './player.js';
import { fillPanel } from './panel.js';

const MODES = [['side', 'Lado a lado'], ['curtain', 'Cortina'], ['flip', 'Alternar'], ['diff', 'Diferencia']];
const HINTS = { diff: 'Lo negro es idéntico; lo que brilla es distinto.', side: '', curtain: 'Arrastra el divisor.', flip: 'Mantén pulsada la imagen (o la tecla B) para ver el otro.' };
const SURE = .97, GOOD = .9;   // parecido mínimo para fiarse de un desfase
const stamp = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0').replace('.', ',')}`;
const wide = () => matchMedia('(min-width: 800px)').matches;

/* un video aparte para leer fotogramas sin mover el que se está viendo */
async function sampler(url) {
  const v = h('video', { muted: true, preload: 'auto' });
  const ready = waitFor(v, 'loadeddata');
  v.src = url;
  await ready;
  return {
    async at(t) {
      const time = Math.max(0, Math.min(t, v.duration - .05));
      if (Math.abs(v.currentTime - time) > .001) { const seek = waitFor(v, 'seeked'); v.currentTime = time; await seek; }
      return signatureOf(v);
    },
    free() { v.removeAttribute('src'); v.load(); },
  };
}

export function createCompare({ onClose }) {
  const root = h('section', { class: 'cmpv', hidden: true });
  let session = null;

  function open(items, options = {}) {
    close();
    const L = items.slice(0, 4), urls = L.map(i => URL.createObjectURL(i.file));
    const stage = createStage(L, urls), videos = L.some(i => i.timed);
    const s = session = { L, urls, stage, alive: true, search: 0 };
    const player = s.player = createPlayer(L, stage.media, () => tick());

    const btn = (text, onclick, cls = '') => h('button', { type: 'button', class: 'cmpv-btn ' + cls, text, onclick });
    const iconBtn = (name, label, onclick) => h('button', { type: 'button', class: 'vz-dark', 'aria-label': label, title: label, onclick }, icon(name));
    const pick = (label, list, value, onchange) => {
      const el = h('select', { class: 'cmpv-select', 'aria-label': label, onchange: () => onchange(+el.value) }, list.map(([v, t]) => new Option(t, v)));
      el.value = value;
      return el;
    };
    const status = h('p', { class: 'cmpv-status', role: 'status' });
    const say = text => { status.textContent = text; };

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
    const step = dir => { player.pause(); const f = Math.max(...L.map(i => i.fps || 0)) || 30; player.seek(player.time + dir / f); };
    const sound = pick('Sonido', [[-1, 'Sin sonido'], ...L.flatMap((it, k) => it.timed ? [[k, 'Sonido de ' + letter(k)]] : [])], -1, k => player.listen(k));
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
      const input = offsetInputs[k] = h('input', { type: 'number', step: .05, value: 0, class: 'cmpv-num', 'aria-label': 'Desfase de ' + letter(k) + ' en segundos', onchange: () => player.setOffset(k, +input.value || 0) });
      const nudge = d => btn((d > 0 ? '+' : '−') + Math.abs(d), () => { input.value = Math.round((player.offsets[k] + d) * 100) / 100; player.setOffset(k, +input.value); });
      return [h('div', { class: 'cmpv-offset' }, h('span', { text: `Desfase ${letter(k)} (s)` }), nudge(-.1), input, nudge(.1), btn('Alinear solo', () => autoAlign(k)))];
    });
    const offsets = h('div', { class: 'cmpv-offsets', hidden: true }, offsetRows);
    const offsetBtn = alignable ? btn('Desfase', () => { offsets.hidden = !offsets.hidden; offsetBtn.setAttribute('aria-pressed', String(!offsets.hidden)); }) : null;

    async function autoAlign(k) {
      const id = ++s.search, stale = () => !s.alive || id !== s.search;
      player.pause();
      let a, b;
      try {
        say('Buscando el mismo momento…');
        a = await sampler(urls[0]); b = await sampler(urls[k]);
        /* se prueban varios momentos: el principio de A puede no existir en B */
        const shorter = Math.min(L[0].duration, L[k].duration);
        const moments = [...(player.time > 1 ? [player.time] : []), shorter * .5, shorter * .7, shorter * .3];
        let r = null, flat = true;
        for (const [i, moment] of moments.entries()) {
          const found = await findOffset({
            sampleA: a.at, sampleB: b.at, at: Math.max(0, Math.min(moment, L[0].duration - 4)), durationA: L[0].duration, durationB: L[k].duration,
            cancelled: stale, progress: p => say(`Buscando el mismo momento… ${Math.round((i + p) / moments.length * 100)} %`),
          });
          if (stale()) return;
          if (found.error) continue;
          flat = false;
          if (!r || found.quality > r.quality) r = found;
          if (r.quality >= SURE) break;
        }
        if (flat) return say('La imagen es demasiado lisa para alinear. Ajusta el desfase a mano.');
        if (r.quality < GOOD) return say('No encontré un momento que coincida bien. No cambié el desfase.');
        offsetInputs[k].value = r.offset; player.setOffset(k, r.offset);
        say(`Desfase de ${letter(k)}: ${r.offset.toLocaleString('es-CO')} s. ${r.quality >= SURE ? 'Buen ajuste.' : 'Coincidencia aproximada, revísalo a ojo.'}`);
      } catch (e) { if (!stale()) say('No pude alinear: ' + e.message); }
      finally { a?.free(); b?.free(); }
    }

    function tick() {
      seek.max = player.duration || 1; seek.value = player.time;
      const rate = Math.max(0, ...L.map(i => i.fps || 0));
      clock.textContent = player.playing ? `${fmt.duration(Math.floor(player.time), 'auto')} / ${fmt.duration(player.duration, 'auto')}`
        : `${stamp(player.time)}${rate ? `, cuadro ${Math.floor(player.time * rate + .01)}` : ''}`;
      play.textContent = player.playing ? 'Pausa' : 'Reproducir';
    }
    /* medidas de calidad, y parecido SSIM/PSNR de los dos elegidos con el desfase que se esté usando */
    const quality = h('div', { class: 'cmpv-quality' });
    const measureBtn = h('button', { type: 'button', class: 'btn primary', text: 'Medir calidad y parecido', onclick: () => runQuality() });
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
      const line = text => quality.replaceChildren(h('p', { role: 'status', text }));
      try {
        line('Midiendo…');
        const reports = [];
        for (const [i, it] of L.entries()) {
          try { reports.push(await measure(it, t => { if (!stale()) line(`${letter(i)}: ${t}`); })); }
          catch (e) { reports.push({ rows: [], notes: [e.message || 'No pude medirlo.'] }); }
          if (stale()) return;
        }
        /* versiones de distinta duración: primero se busca el mismo momento */
        if (a === 0 && L[a].video && L[b].video && !L[b].unreadable && !player.offsets[b] && Math.abs(L[a].duration - L[b].duration) > .5) await autoAlign(b);
        if (stale()) return;
        line('Calculando el parecido…');
        const fid = await fidelity(a, b).catch(() => 'No pude comparar los fotogramas.');
        if (stale()) return;
        quality.replaceChildren(...[fid ? h('p', { class: 'cmpv-ssim', text: fid }) : null, fid && s.worst != null ? h('button', { type: 'button', class: 'btn', text: 'Ver el momento más distinto', onclick: () => { player.pause(); player.seek(s.worst); setMode('diff'); } }) : null, qualityTable(reports, L.map((_, i) => letter(i)))].filter(Boolean));
      } finally { if (!stale()) { measureBtn.disabled = false; measureBtn.textContent = 'Volver a medir'; } }
    }

    const refill = () => fillPanel(panel, L, stage.view, {
      extra: [measureBtn, quality],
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
      tabs.forEach((t, i) => t.setAttribute('aria-pressed', String(MODES[i][0] === mode)));
      pair.hidden = L.length === 2 || mode === 'side';
      say(HINTS[mode]);
    }

    /* mantener pulsado avanza cuadro tras cuadro */
    const stepper = (text, label, dir) => {
      let wait, repeat;
      const stop = () => { clearTimeout(wait); clearInterval(repeat); };
      const b = btn(text, () => step(dir), 'cmpv-step');
      b.setAttribute('aria-label', label);
      b.addEventListener('pointerdown', () => { wait = setTimeout(() => { repeat = setInterval(() => (s.alive ? step(dir) : stop()), 120); }, 400); });
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
      return b;
    };
    const review = options.review;
    const decide = review ? h('div', { class: 'cmpv-review' },
      h('div', { class: 'cmpv-nav' }, btn('‹', review.prev), h('strong', { text: review.title }), btn('›', review.next)),
      h('span', { class: 'cmpv-space' }),
      h('span', { text: 'Quedarme con' }),
      ...L.map((it, k) => { const b = btn(letter(k), () => { if (!review.keep(it)) onClose(); }, 'cmpv-keep'); b.setAttribute('aria-label', 'Quedarme con ' + letter(k)); return b; }),
      btn(review.total > 2 ? 'Conservar todos' : 'Conservar ambos', () => { if (!review.keepAll()) onClose(); })) : null;
    if (decide) { const [prev, next] = decide.querySelectorAll('.cmpv-btn'); prev.disabled = !review.hasPrev; next.disabled = !review.hasNext; prev.setAttribute('aria-label', 'Grupo anterior'); next.setAttribute('aria-label', 'Grupo siguiente'); }

    root.replaceChildren(
      h('header', { class: 'cmpv-bar' }, iconBtn('back', 'Volver', onClose), h('div', { class: 'cmpv-seg', role: 'group', 'aria-label': 'Modo' }, tabs), h('span', { class: 'cmpv-space' }), full, panelBtn),
      decide || '',
      h('div', { class: 'cmpv-main' },
        h('div', { class: 'cmpv-center' }, pair, stage.root, status, offsets,
          h('div', { class: 'cmpv-transport' },
            videos ? [play, stepper('‹', 'Cuadro anterior', -1), stepper('›', 'Cuadro siguiente', 1), h('div', { class: 'cmpv-time' }, seek, clock), sound, offsetBtn] : null,
            h('label', { class: 'cmpv-zoom' }, 'Zoom', zoom, zoomTxt))),
        panel));

    Object.assign(s, { setMode, setZoom, step, showPanel, panel, setHeld: held => { if (stage.view.mode === 'flip') stage.set({ held }); }, refill });
    root.hidden = false;
    setMode('side'); showPanel(wide() || !!options.measure); refill(); tick();
    if (options.measure) runQuality();
    else if (review && L[0].video && L[1].video && !L[1].unreadable && Math.abs(L[0].duration - L[1].duration) > .5) autoAlign(1);

    (async () => {
      for (const it of L) {
        if (!it.video || it.fps != null) continue;
        it.fps = await measureFps(it.file);
        if (!s.alive) return;
      }
      refill();
    })();
  }

  function close() {
    if (!session) return;
    session.alive = false;
    session.player.pause();
    session.stage.destroy();
    session.urls.forEach(u => URL.revokeObjectURL(u));
    session = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    root.replaceChildren();
    root.hidden = true;
  }

  return {
    root, open, close,
    refresh() { session?.refill(); },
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
