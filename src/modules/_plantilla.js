/* PLANTILLA para una función nueva. Copia este archivo a modules/60-mi-funcion.js (sin «_») y ejecuta: python3 build.py
   Los archivos que empiezan por «_» no se incluyen en el build. Ver LEEME.md.

Visor.actions.register({
  id: 'mi-funcion',                       // único
  order: 60,                              // posición entre las tarjetas
  label: 'Mi función',                    // título de la tarjeta
  desc: 'Qué hace, en una línea.',
  auto: false,                            // true (por defecto): se abre sola si subes un único archivo que aplica
  accepts: es => Visor.all(es, 'image'),  // ¿aplica a esta selección? es = [{ file, kind, name, size }]
  async render(host, files, ctx) {        // dibuja dentro de host (un <div> vacío)
    host.textContent = 'Recibí ' + files.length + ' imagen(es)';
  },
});

Tipos nuevos de archivo:  Visor.kinds.register({ id: 'csv', label: 'CSV', test: f => /\.csv$/i.test(f.name) });
*/
