/* Comparador unificado: cabecera con modos, escenario, transporte y panel de datos. */
import { h, icon } from '../../../shared/dom.js';
import * as fmt from '../../../shared/format.js';
import { measureFps, waitFor } from '../analysis/probe.js';
import { signatureOf } from '../analysis/signature.js';
import { findOffset } from '../analysis/offset.js';
import { removeItems } from '../library.js';
import { createStage, letter } from './stage.js';
import { createPlayer } from './player.js';
import { fillPanel } from './panel.js';

const MODES = [['side', 'Lado a lado'], ['curtain', 'Cortina'], ['flip', 'Alternar']];
const HINTS = { side: '', curtain: 'Arrastra el divisor.', flip: 'Mantén pulsada la imagen (o la tecla B) para ver el otro.' };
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

  function open(items) {
    close();
    const L = items.slice(0, 4), urls = L.map(i => URL.createObjectURL(i.file));
    const stage = createStage(L, urls), videos = L.some(i => i.video);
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
    const sound = pick('Sonido', [[-1, 'Sin sonido'], ...L.flatMap((it, k) => it.video ? [[k, 'Sonido de ' + letter(k)]] : [])], -1, k => player.listen(k));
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
        const r = await findOffset({
          sampleA: a.at, sampleB: b.at, at: Math.max(0, Math.min(player.time, L[0].duration - 4)), durationA: L[0].duration, durationB: L[k].duration,
          cancelled: stale, progress: p => say(`Buscando el mismo momento… ${Math.round(p * 100)} %`),
        });
        if (stale()) return;
        if (r.error === 'liso') return say('Aquí la imagen es lisa. Avanza a un momento con detalle y vuelve a alinear.');
        if (r.error) return;
        offsetInputs[k].value = r.offset; player.setOffset(k, r.offset);
        say(`Desfase de ${letter(k)}: ${r.offset.toLocaleString('es-CO')} s. ${r.quality < .85 ? 'No coincide bien, revísalo a ojo.' : 'Buen ajuste.'}`);
      } catch (e) { if (!stale()) say('No pude alinear: ' + e.message); }
      finally { a?.free(); b?.free(); }
    }

    function tick() {
      seek.max = player.duration || 1; seek.value = player.time;
      clock.textContent = `${fmt.duration(Math.floor(player.time), 'auto')} / ${fmt.duration(player.duration, 'auto')}`;
      play.textContent = player.playing ? 'Pausa' : 'Reproducir';
    }
    const refill = () => fillPanel(panel, L, stage.view, {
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

    root.replaceChildren(
      h('header', { class: 'cmpv-bar' }, iconBtn('back', 'Volver', onClose), h('div', { class: 'cmpv-seg', role: 'group', 'aria-label': 'Modo' }, tabs), h('span', { class: 'cmpv-space' }), full, panelBtn),
      h('div', { class: 'cmpv-main' },
        h('div', { class: 'cmpv-center' }, pair, stage.root, status, offsets,
          h('div', { class: 'cmpv-transport' },
            videos ? [play, btn('‹', () => step(-1), 'cmpv-step'), btn('›', () => step(1), 'cmpv-step'), h('div', { class: 'cmpv-time' }, seek, clock), sound, offsetBtn] : null,
            h('label', { class: 'cmpv-zoom' }, 'Zoom', zoom, zoomTxt))),
        panel));
    const steps = root.querySelectorAll('.cmpv-step');
    steps[0]?.setAttribute('aria-label', 'Cuadro anterior'); steps[1]?.setAttribute('aria-label', 'Cuadro siguiente');

    Object.assign(s, { setMode, setZoom, step, showPanel, panel, setHeld: held => { if (stage.view.mode === 'flip') stage.set({ held }); }, refill });
    root.hidden = false;
    setMode('side'); showPanel(wide()); refill(); tick();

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
      else if ('123'.includes(k) && k) s.setMode(MODES[+k - 1][0]);
      else if (k === 'b') s.setHeld(true);
      else if (k === 'i') s.showPanel(s.panel.hidden);
      else return;
      e.preventDefault();
    },
    keyup(e) { if (e.key.toLowerCase() === 'b') session?.setHeld(false); },
  };
}
