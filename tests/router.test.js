import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRouter } from '../src/app/router.js';

/* historial falso con go() asíncrono, como el del navegador */
function setup() {
  const entries = [null]; let at = 0, listen;
  const history = {
    get state() { return entries[at]; },
    pushState(s) { entries.splice(++at, Infinity, s); },
    go(n) { queueMicrotask(() => { at += n; listen({ state: entries[at] }); }); },
  };
  const router = createRouter(history, { addEventListener: (_, fn) => { listen = fn; } });
  const tick = () => new Promise(r => setTimeout(r));
  return { router, tick, depth: () => at, back: async () => { history.go(-1); await tick(); await tick(); } };
}

test('«atrás» cierra de la herramienta a los archivos y luego al inicio', async () => {
  const { router, back, depth } = setup(), log = [];
  const tray = router.follow(1, () => { log.push('archivos'); });
  const tool = router.follow(2, () => { log.push('herramienta'); });
  tray(true); tool(true);
  await back(); await back();
  assert.deepEqual(log, ['herramienta', 'archivos']);
  assert.equal(depth(), 0);
});
test('una pantalla abierta bajo el visor no se cierra antes que él', async () => {
  const { router, back } = setup(), log = [];
  router.openLayer(() => { log.push('visor'); });
  router.follow(1, () => { log.push('archivos'); })(true);
  await back();
  assert.deepEqual(log, ['visor']);
});
test('si la capa se niega (cambios sin guardar) sigue abierta', async () => {
  const { router, back, depth } = setup();
  let asked = 0;
  router.follow(1, async () => { asked++; return false; })(true);
  await back(); await back();
  assert.equal(asked, 2);
  assert.equal(depth(), 1);
});
test('cerrar y abrir enseguida no descuadra el historial', async () => {
  const { router, tick, depth } = setup();
  const close = router.openLayer(() => {});
  close(); router.openLayer(() => {});
  await tick(); await tick();
  assert.equal(depth(), 1);
});
