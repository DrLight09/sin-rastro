/* Acción: calidad de imagen/video/audio y comparación A/B (motor: engines/calidad.js) */
(() => {
  /* diálogo para elegir cuáles dos archivos van en A y B cuando hay más de dos */
  function pickTwo(files) {
    return new Promise(resolve => {
      const dlg = document.createElement('dialog'); dlg.className = 'pwdlg'; dlg.style.maxWidth = '520px'; dlg.setAttribute('aria-label', 'Elegir A y B');
      const mk = id => {
        const s = document.createElement('select'); s.id = 'pick-' + id;
        files.forEach((f, i) => s.append(new Option(f.name, i)));
        const l = document.createElement('label'); l.htmlFor = s.id; l.textContent = 'Archivo ' + id;
        const d = document.createElement('div'); d.className = 'pickrow'; d.append(l, s); return [d, s];
      };
      const [da, sa] = mk('A'), [db, sb] = mk('B'); sb.value = '1';
      const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'btn primary'; ok.textContent = 'Comparar';
      const no = document.createElement('button'); no.type = 'button'; no.className = 'btn'; no.textContent = 'Cancelar';
      const chk = () => { ok.disabled = sa.value === sb.value; }; sa.onchange = sb.onchange = chk;
      let out = null;
      ok.onclick = () => { out = [files[+sa.value], files[+sb.value]]; dlg.close(); }; no.onclick = () => dlg.close();
      const p = document.createElement('p'); p.style.marginTop = '0'; p.textContent = 'Se comparan dos archivos a la vez. ¿Cuáles?';
      const bt = document.createElement('div'); bt.className = 'btns'; bt.style.marginTop = '14px'; bt.append(ok, no);
      dlg.append(p, da, db, bt); dlg.addEventListener('close', () => { dlg.remove(); resolve(out); });
      document.body.append(dlg); dlg.showModal();
    });
  }
  Visor.actions.register({
    id: 'quality', order: 30,
    label: 'Calidad y comparar', desc: 'Mide un archivo, o compara dos (A y B) lado a lado.',
    accepts: es => Visor.all(es, 'image', 'video', 'audio'),
    isActive: () => document.body.classList.contains('mode-quality'),
    async run(files) {
      let two = files;
      if (files.length > 2) { two = await pickTwo(files); if (!two) return; }
      document.querySelector('#m-qual').click();
      window.__qual.clear();
      window.__qual.load('A', two[0]);
      if (two[1]) window.__qual.load('B', two[1]);
    },
  });
})();
