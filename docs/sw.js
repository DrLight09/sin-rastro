/* Service worker de «Sin rastro». Solo guarda la propia app (HTML, manifest e iconos) para que abra sin conexión.
   NUNCA ve, guarda ni envía archivos de la persona: esos no pasan por la red.
   b4e09f796c se reemplaza al compilar; al cambiar, se descarta la copia anterior. */
const CACHE = 'sin-rastro-b4e09f796c';
const APP = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(APP)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('sin-rastro-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;           // nada externo pasa por aquí
  if (req.mode === 'navigate') { e.respondWith(caches.match('index.html').then(r => r || fetch(req))); return; }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req)));              // app shell: caché primero
});
