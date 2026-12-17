# Sin rastro

Archivos privados, sin conexión. Mira y borra los metadatos ocultos de tus archivos (autor, fechas, ubicación GPS, rastros de IA), usa herramientas PDF, mide y compara la calidad de imagen, video y audio, y limpia muchos archivos a la vez.

**Abrir la app:** https://drlight09.github.io/sin-rastro/

## Qué puedes hacer

- **Ver y editar metadatos** de PDF, Word, Excel, PowerPoint, OpenDocument, imágenes (JPG, PNG, WebP, GIF) y video (MP4, MOV): quién lo creó, cuándo, con qué programa, dónde se tomó. En PDF también puedes crear campos propios y quitar propiedades del XMP una a una.
- **Ver y editar SVG:** vista con zoom y fondos, editor de código con vista previa, editor de elementos (toca una figura y cambia colores y atributos, súbela, bájala, duplícala) y metadatos: programa que lo creó, comentarios, rutas de tu equipo, datos de Inkscape/Illustrator, scripts y EXIF/GPS de fotos incrustadas. Exporta a PNG.
- **Editar imagen:** recortarla en formas (círculo, corazón, estrella, squircle…), quitar el fondo (con pincel para retocar) y convertirla en un SVG vectorial. Todo local; lo que sale no lleva metadatos.
- **Leer y editar Markdown (.md):** muestra el archivo con formato, permite editarlo con vista previa (títulos, listas, tablas, código) y su encabezado de datos, si lo tiene.
- **Herramientas PDF:** unir, ordenar, rotar, dividir, sellar, numerar y firmar.
- **Convertir video a MP4:** analiza el video (contenedor, códecs, resolución, FPS, bitrates) y elige solo la mejor estrategia: si los códecs ya caben en MP4, solo cambia el contenedor **sin recodificar** (sin pérdida de calidad); si no (por ejemplo WMV), recodifica a H.264 + AAC con alta calidad (CRF 18) conservando resolución, FPS, proporción y orientación. Útil para videos que Telegram no muestra bien.
- **Calidad y comparar:** mide un archivo o compara dos lado a lado.
- **Limpiar en lote:** quita los metadatos de muchos archivos y descárgalos en un ZIP.
- **Huella SHA-256:** identifica archivos idénticos aunque tengan distinto nombre.

## Privacidad

Todo ocurre en tu navegador. La página solo puede pedir sus propios archivos (la política de seguridad bloquea cualquier otro sitio), no guarda nada y no sube tus archivos a ningún sitio. Puedes comprobarlo: abre las herramientas de desarrollo → pestaña Red. La única petición que verás es, la primera vez que uses el conversor de video, la descarga del motor (`ffmpeg/ffmpeg-core.wasm`, ≈32 MB) desde esta misma página; después queda en la caché de la app y funciona sin conexión. Al cerrar o recargar la pestaña, todo desaparece.

## Instalarla como app

Funciona sin conexión una vez instalada.

- **Chrome o Edge (computador):** botón «Instalar app» dentro de la página o el icono de instalar en la barra de direcciones.
- **Android:** menú ⋮ → «Instalar app».
- **iPhone o iPad (Safari):** Compartir → «Añadir a pantalla de inicio».

Instalarla solo guarda la propia página en tu dispositivo; tus archivos nunca se guardan.

## Licencias de terceros

Ver [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
