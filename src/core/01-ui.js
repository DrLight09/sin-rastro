/* Diálogos propios (en lugar de confirm/prompt/alert del navegador). Devuelven promesas.
   Visor.ui.confirm(texto, { ok, cancel, danger, title }) → true/false · Visor.ui.prompt(texto, { value, ok }) → texto o null */
(() => {
  const V = window.Visor; if (!V) return;
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'text') n.textContent = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v != null && v !== false) n.setAttribute(k, v === true ? '' : v); } n.append(...kids.filter(Boolean)); return n; };
  function ask(o) {
    return new Promise(done => {
      const dlg = el('dialog', { class: 'pwdlg ui-dlg', 'aria-label': o.title || o.text.slice(0, 60) });
      let value = null, settled = false;
      const end = v => { if (settled) return; settled = true; dlg.close(); dlg.remove(); done(v); };
      const input = o.input ? el('input', { type: 'text', class: 'ui-in', value: o.value || '', 'aria-label': o.text, spellcheck: 'false' }) : null;
      const okB = el('button', { type: 'button', class: 'btn ' + (o.danger ? 'danger' : 'primary'), text: o.ok || 'Aceptar', onclick: () => end(input ? input.value : true) });
      const noB = el('button', { type: 'button', class: 'btn', text: o.cancel || 'Cancelar', onclick: () => end(input ? null : false) });
      dlg.append(...[o.title ? el('h2', { text: o.title }) : null, el('p', { class: 'ui-msg', text: o.text }), input, el('div', { class: 'btns ui-btns' }, noB, okB)].filter(Boolean));   // sin filtrar, el input vacío se escribía como la palabra «null»
      dlg.addEventListener('cancel', ev => { ev.preventDefault(); end(input ? null : false); });
      if (input) input.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); end(input.value); } });
      document.body.append(dlg); dlg.showModal();
      (input || (o.danger ? noB : okB)).focus(); if (input) input.select();
    });
  }
  V.ui = {
    confirm: (text, o = {}) => ask({ ...o, text }),
    prompt: (text, o = {}) => ask({ ...o, text, input: true }),
  };
})();
