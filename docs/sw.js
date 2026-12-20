/* Service worker de «Sin rastro». Solo guarda la propia app (HTML, manifest, iconos y el motor de conversión de video) para que abra sin conexión.
   NUNCA ve, guarda ni envía archivos de la persona: esos no pasan por la red.
   0eb10ac756 se reemplaza al compilar; al cambiar, se descarta la copia anterior. */
const CACHE = 'sin-rastro-0eb10ac756';
const MOTOR = 'ffmpeg-motor-v1';   // motor de conversión de video (~32 MB): caché aparte, no se vuelve a bajar en cada versión. Cambia el sufijo si actualizas el motor.
const APP = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(APP)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('sin-rastro-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;           // nada externo pasa por aquí
  if (url.pathname.includes('/ffmpeg/')) {           // motor de conversión: caché primero; se guarda al usarlo por primera vez
    e.respondWith(caches.open(MOTOR).then(async c => { const hit = await c.match(req); if (hit) return hit; const r = await fetch(req); if (r.ok) c.put(req, r.clone()); return r; })); return;
  }
  if (req.mode === 'navigate') {       // red primero (así una versión nueva se ve al recargar, no una carga después); sin red o muy lenta → copia guardada
    e.respondWith((async () => {
      const copia = () => caches.match('index.html');
      try {
        const r = await Promise.race([fetch(req), new Promise((_, no) => setTimeout(no, 3500))]);
        if (r && r.ok) return r;
      } catch (_) { /* sin red */ }
      return (await copia()) || fetch(req);
    })());
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req)));              // app shell: caché primero
});
