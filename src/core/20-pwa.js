/* PWA: registro del service worker (solo en https/http, no en file://), botón «Instalar app» y aviso de actualización. */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  function toast(msg) {
    let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
    t.textContent = msg; clearTimeout(toast.k); toast.k = setTimeout(() => t.remove(), 9000);
  }
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) toast('La app se actualizó. Recarga cuando termines para usar la versión nueva.'); });
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(e => console.warn('Sin modo offline:', e && e.message)));
  }
  let ev = null; const btn = $('#pwa-install');
  window.Visor.canInstall = () => !!ev && !window.Visor.native && !matchMedia('(display-mode: standalone)').matches;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ev = e; if (btn) btn.hidden = false; });
  if (btn) btn.addEventListener('click', async () => { if (!ev) return; ev.prompt(); try { await ev.userChoice; } catch (e) { /* cerrado */ } ev = null; btn.hidden = true; });
  addEventListener('appinstalled', () => { if (btn) btn.hidden = true; toast('Instalada. Ya puedes abrirla como cualquier app.'); });
})();
