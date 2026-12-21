/* Avisos flotantes: repiten un mensaje solo cuando queda fuera de la vista */
(function () {
'use strict';
const SEL = '.alert.err,.alert.warn,.alert.ok,.svg-codeerr', live = new Map(), waiting = new Map();
const box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('aria-live', 'polite');
const drop = src => { const x = live.get(src); if (x) { x.el.remove(); live.delete(src); } };
function show(src) {
  const text = src.firstChild ? src.textContent.trim() : '';
  const r = src.getBoundingClientRect();
  if (!src.isConnected || !text || !r.height || src.closest('dialog') || (r.bottom > 0 && r.top < innerHeight)) return drop(src);
  if ([...live].some(([s, x]) => x.text === text && s !== src)) return;
  if (live.get(src)?.text === text) return;
  drop(src);
  const kind = src.matches('.warn') ? 'warn' : src.matches('.ok') ? 'ok' : 'err';
  const el = document.createElement('div'); el.className = 'toast ' + kind;
  const go = document.createElement('button'), x = document.createElement('button');
  go.type = x.type = 'button'; go.textContent = { err: 'Error: ', warn: 'Aviso: ', ok: 'Hecho: ' }[kind] + text.slice(0, 160); x.textContent = '✕'; x.setAttribute('aria-label', 'Cerrar aviso');
  go.onclick = () => { src.scrollIntoView({ block: 'center' }); src.querySelector('button')?.click(); drop(src); };
  x.onclick = () => drop(src);
  el.append(go, x); box.append(el); live.set(src, { el, text });
  if (live.size > 3) drop(live.keys().next().value);
  if (kind !== 'err') setTimeout(() => { if (live.get(src)?.el === el) drop(src); }, 6000);
}
const queue = n => { const e = n && (n.nodeType === 1 ? n : n.parentElement); if (!e || box.contains(e)) return; const found = e.closest(SEL) ? [e.closest(SEL)] : e.querySelectorAll(SEL); for (const s of found) { clearTimeout(waiting.get(s)); waiting.set(s, setTimeout(() => { waiting.delete(s); show(s); }, 500)); } };
document.body.append(box);
new MutationObserver(list => { for (const m of list) { queue(m.target.closest?.(SEL)); m.addedNodes.forEach(queue); } for (const s of live.keys()) if (!s.isConnected || !s.firstChild) drop(s); }).observe(document.body, { childList: true, subtree: true });
})();
