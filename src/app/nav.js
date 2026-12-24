/* Navegación principal: cada función registra aquí su acción UNA vez y de esta lista salen
   la cabecera, el menú ⋮ y la barra inferior.
   add({ id, label, icon (trazo SVG), order, run, header, bar, visible(), domId, current })
   El nombre «header: false» la deja fuera de la cabecera y del menú; «bar: true» la pone abajo. */
import { h } from '../shared/dom.js';

export function svgIcon(d) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

export function createNav(header) {
  const items = [], listeners = [], box = h('div', { class: 'hd-acts' });
  header.append(box);
  const changed = () => listeners.forEach(fn => fn());
  const paint = it => {
    it.button.replaceChildren(svgIcon(it.icon), h('span', { class: 'hd-t', text: it.label }));
    it.button.setAttribute('aria-label', it.label);
    it.button.title ||= it.label;
  };
  return {
    add(spec) {
      const it = { order: 50, header: true, bar: false, visible: () => true, ...spec };
      items.push(it); items.sort((a, b) => a.order - b.order);
      if (it.header) {
        it.button = h('button', { type: 'button', class: 'btn hd-btn', id: it.domId, onclick: () => it.run() });
        paint(it);
        box.insertBefore(it.button, items.slice(items.indexOf(it) + 1).find(x => x.button)?.button || null);
      }
      changed();
      return { button: it.button, update(patch) { Object.assign(it, patch); if (it.button) paint(it); changed(); } };
    },
    list: place => items.filter(it => (place === 'bar' ? it.bar : it.header) && it.visible()),
    onChange(fn) { listeners.push(fn); fn(); },
  };
}
