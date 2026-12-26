/* Único dueño del historial. Cada capa abierta (pantalla o superposición) es un paso de «atrás».
   El nivel fija el orden, no el momento en que se abre: pantallas 1–9, superposiciones 10. */
export function createRouter(history, target) {
  const stack = [];
  let depth = history.state?.sr || 0, moving = false, asking = false;

  /* iguala el historial a la pila; history.go es asíncrono, así que nunca se encadenan dos movimientos */
  function settle() {
    if (moving || asking) return;
    while (depth < stack.length) history.pushState({ sr: ++depth }, '');
    if (depth > stack.length) { moving = true; history.go(stack.length - depth); }
  }
  const drop = layer => { const i = stack.indexOf(layer); if (i >= 0) stack.splice(i, 1); };
  function add(onBack, level) {
    const layer = { onBack, level };
    let i = stack.length;
    while (i && stack[i - 1].level > level) i--;
    stack.splice(i, 0, layer);
    settle();
    return layer;
  }
  /* la persona pidió volver: cada capa puede negarse devolviendo false (p. ej. cambios sin guardar) */
  function back(steps) {
    const layer = stack[stack.length - 1];
    if (!steps || !layer) return settle();
    const done = ok => { if (ok !== false) drop(layer); asking = false; if (ok !== false) back(steps - 1); else settle(); };
    const result = layer.onBack();
    if (result?.then) { asking = true; result.then(done, e => { console.error(e); done(false); }); }
    else done(result);
  }
  target.addEventListener('popstate', e => {
    depth = e.state?.sr || 0;
    if (moving) { moving = false; settle(); }
    else if (!asking) back(Math.max(0, stack.length - depth));
  });

  return {
    /* cierra de golpe todas las pantallas y superposiciones desde ese nivel (cambio de sección) */
    closeFrom(level) {
      const i = stack.findIndex(l => l.level >= level);
      if (i < 0) return;
      stack.splice(i).reverse().forEach(l => l.onBack());
      settle();
    },
    /* superposición: devuelve la función que la cierra (y todo lo que tenga encima) */
    openLayer(onClose, level = 10) {
      const layer = add(onClose, level);
      return () => {
        const i = stack.indexOf(layer);
        if (i < 0) return;
        stack.splice(i).reverse().forEach(l => l.onBack());
        settle();
      };
    },
    /* pantalla que depende del estado de la app: se le dice si está abierta, y «atrás» llama a onBack */
    follow(level, onBack) {
      let layer = null;
      return open => {
        if (layer && !stack.includes(layer)) layer = null;
        if (open && !layer) layer = add(onBack, level);
        else if (!open && layer) { drop(layer); layer = null; settle(); }
      };
    },
  };
}
