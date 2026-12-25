/* Progreso del análisis en una notificación. En el APK un servicio en primer plano evita que Android cierre la app. */
import { state, subscribe } from './library.js';

export function startNotices() {
  const cap = window.Capacitor, native = cap?.isNativePlatform?.();
  const service = native && cap.Plugins.ForegroundService, local = native && cap.Plugins.LocalNotifications;
  if (native ? !service : !window.Notification) return;
  let running = false, last = 0, queue = Promise.resolve();
  const later = fn => { queue = queue.then(fn).catch(e => console.warn('[notificación]', e)); };
  const web = async (body, done) => {
    if (Notification.permission !== 'granted' || !document.hidden) return;
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.showNotification('Adentro', { body, tag: 'analisis', renotify: !!done, silent: !done, icon: 'icons/icon-192.png' });
  };
  subscribe(() => {
    const busy = !!state.busy, body = state.progress || 'Analizando tus archivos…';
    const options = { id: 1, title: 'Adentro está analizando', body, smallIcon: 'ic_stat_adentro', silent: true };
    if (busy && !running) {
      running = true; last = Date.now();
      later(async () => {
        if (!native) { if (Notification.permission === 'default') await Notification.requestPermission(); return; }
        await service.requestPermissions();
        await service.startForegroundService(options);
      });
    } else if (busy && Date.now() - last > 1500) {
      last = Date.now();
      later(() => native ? service.updateForegroundService(options) : web(body));
    } else if (!busy && running) {
      running = false;
      const end = state.error || 'Análisis terminado. Toca para ver el resultado.';
      later(async () => {
        if (!native) return web(end, true);
        await service.stopForegroundService();
        if (document.hidden) await local?.schedule({ notifications: [{ id: 2, title: 'Adentro', body: end, smallIcon: 'ic_stat_adentro' }] });
      });
    }
  });
}
