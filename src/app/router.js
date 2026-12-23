/* Capas a pantalla completa: cada una es una entrada del historial, así el botón «atrás»
   del teléfono (o del navegador) cierra la de arriba en vez de salir de la app. */
const stack = [];

export function openLayer(onClose) {
  const layer = { onClose, leaving: false };
  stack.push(layer);
  history.pushState({ sr: stack.length }, '');
  return function dismiss() {
    const i = stack.indexOf(layer);
    if (i < 0 || layer.leaving) return;
    stack.slice(i).forEach(l => { l.leaving = true; });
    history.go(i - stack.length);
  };
}

addEventListener('popstate', e => {
  const depth = e.state?.sr || 0;
  while (stack.length > depth) stack.pop().onClose();
});
