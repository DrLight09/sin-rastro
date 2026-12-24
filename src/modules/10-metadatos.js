/* Acción: ver, editar y borrar metadatos de UN archivo (motor: engines/metadatos.js) */
Visor.actions.register({
  id: 'metadata', order: 10,
  label: 'Ver y editar metadatos', desc: 'Qué guarda el archivo sobre ti, y cómo quitarlo.',
  title: 'Metadatos',
  lede: 'Mira qué cuentan tus archivos sobre ti —autor, fechas, programa, ubicación— y edítalo o bórralo antes de compartirlos.',
  accepts: es => es.length === 1 && (Visor.is(es[0], 'pdf', 'office') ||
    (Visor.is(es[0], 'image') && /^(jpe?g|png|webp|gif)$/.test(Visor.ext(es[0].name))) ||
    (Visor.is(es[0], 'video') && /^(mp4|m4v|mov)$/.test(Visor.ext(es[0].name)))),
  isActive: () => !/\bmode-(tools|quality|batch|host)\b/.test(document.body.className) && !document.querySelector('#work').hidden,
  confirmLeave: () => typeof confirmDiscard !== 'function' || confirmDiscard(),   // cambios sin descargar
  resume([file]) {   // el mismo archivo sigue en el motor, con sus cambios: solo se vuelve a mostrar
    document.querySelector('#m-meta').click();
    if (!S || S.file !== file) return false;
    show('work');
    return true;
  },
  run([file]) {
    document.querySelector('#m-meta').click();
    return openFile(file);
  },
});
