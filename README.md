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

## Ajustes

El botón ⚙ de arriba permite ocultar «Instalar app», decidir si al subir un archivo se abre sola la primera acción (apagado por defecto) y ocultar la lista de archivos mientras editas (también con el botón «Ocultar archivos»). Solo se recuerdan estas preferencias de pantalla en tu navegador; tus archivos solo se guardan si tú creas un proyecto (ver más abajo).

## Privacidad

Todo ocurre en tu navegador. La página solo puede pedir sus propios archivos (la política de seguridad bloquea cualquier otro sitio), no guarda nada y no sube tus archivos a ningún sitio. Puedes comprobarlo: abre las herramientas de desarrollo → pestaña Red. La única petición que verás es, la primera vez que uses el conversor de video, la descarga del motor (`ffmpeg/ffmpeg-core.wasm`, ≈32 MB) desde esta misma página; después queda en la caché de la app y funciona sin conexión. Al cerrar o recargar la pestaña, todo desaparece.

## Instalarla como app

Funciona sin conexión una vez instalada.

- **Chrome o Edge (computador):** botón «Instalar app» dentro de la página o el icono de instalar en la barra de direcciones.
- **Android:** menú ⋮ → «Instalar app».
- **iPhone o iPad (Safari):** Compartir → «Añadir a pantalla de inicio».

Instalarla solo guarda la propia página en tu dispositivo; tus archivos solo se guardan si tú creas un proyecto (ver más abajo).

## Licencias de terceros

Ver [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Mejorar calidad y conservar fecha/metadatos

- **Editar imagen → Mejorar calidad**: ampliar ×2/×3/×4 (Lanczos), quitar ruido de luz y de color, nitidez, claridad, exposición, sombras/luces, contraste, balance de blancos, viveza y saturación, con presets y vista previa antes/después al 100 %. No usa IA: son algoritmos clásicos que corren en un Worker local.
- **Guardar con los metadatos del original** (`src/core/17-guardar.js`): copia EXIF (fecha, cámara, GPS) a JPG/PNG/WebP. Las galerías ordenan por la fecha EXIF, así que la imagen queda en la misma posición. Opcional: entregar en .zip, que sí conserva la fecha de modificación (ajuste «Descargar en un .zip con la fecha original»).
- Limitación: una página web no puede cambiar la fecha de modificación de un archivo descargado; por eso se usan EXIF y .zip.

## Editor SVG: nodos, optimizador y variantes (guía v4.1)

- **Nodos**: arrastra vértices y puntos de control, doble clic/Supr borra, insertar nodo, X/Y exactos; limpieza (micro-escalones de 1 px, puntos colineales, enteros) y suavizado de curvas pixeladas (RDP + Bézier) con detector. Cuadrícula 1x1 desde 400 % de zoom.
- **Optimizar**: estilos a atributos, fondos a `<rect>`, comandos compactos y decimales, datos sobrantes; muestra ahorro y diferencia visual.
- **Variantes**: encajar en 180/400, `currentColor`, variante invertida e igualar geometría con un maestro.
- Código ↔ dibujo se resaltan al pasar el cursor; al descargar/copiar se asegura el `xmlns` y se quitan clases `sc-…`.
- Archivos: `src/modules/61-svg-geo.js` (geometría), `63-svg-tabs.js` (pestañas).

## Referencia, comparar y ajuste de línea (SVG)

- **Imagen de referencia** (Vista, Elementos, Nodos): sube una foto, boceto u otro SVG; se dibuja sobre o bajo el SVG con opacidad, tamaño y posición ajustables. Solo vive en memoria.
- **Variantes → Comparar con una referencia**: superpone SVG y marca diferencias de forma ignorando los colores (sirve para saber si solo cambia la paleta); permite igualar lienzo y escala a la referencia.
- **Código**: botón «Ajuste de línea» (se recuerda).

- **Nodos → Pantalla completa**: el dibujo ocupa toda la pantalla con una barra mínima (cambiar de trazado, borrar/insertar nodo, deshacer, enteros, opacidad de la referencia, salir). Esc también sale.


## Proyectos, renombrar y «creado desde»

- **Proyectos** (botón «Proyectos» arriba): guarda tu bandeja (archivos, ediciones sin guardar de SVG, acción abierta y pestaña) para continuar después. Se guarda en el navegador (IndexedDB, nada se sube) y puedes descargarlo como archivo `.sinrastro` e importarlo (o soltarlo en la página) en otro equipo. Opción de autoguardado del proyecto actual.
- **Renombrar**: ✎ o doble clic en el nombre de la bandeja.
- **«Creado desde …»**: cuando una herramienta añade un archivo nuevo (p. ej. variante invertida, imagen→SVG), la bandeja lo indica y avisa; el original no cambia.
- Límites: el navegador puede borrar datos del sitio; el historial de deshacer y ediciones sin aplicar del editor de imagen no se guardan; los archivos ≥100 MB no vienen marcados.

- Al cerrar o recargar con ediciones de SVG o un proyecto sin guardar, el navegador avisa. La app instalada busca primero la versión nueva en la red (si no hay red, abre la copia guardada).

## Entrada y atajos

- **Pegar** (Ctrl+V): capturas o archivos copiados se añaden a la bandeja.
- **Abrir con…** (app instalada en Chrome/Edge de escritorio): PDF, SVG, JPG, PNG, WebP, Markdown y `.sinrastro` se pueden abrir desde el explorador; no funciona en iPhone/Safari.
- **Deshacer / Rehacer** en el editor SVG (botones, Ctrl+Z / Ctrl+Y fuera del cuadro de código).
- **`?`** abre la lista de atajos. Los ajustes de la imagen de referencia se recuerdan por archivo mientras está abierto.

## Limpiar logos descargados (SVG)

- **Elementos → borrar varios de una vez:** casillas en la lista, Ctrl/Mayús + clic, «Elegir por área» (rodea las letras en el dibujo; Mayús suma), «Mismo relleno» y «Mismo tipo». «Eliminar N» o la tecla Supr; sin ventanas de confirmación, todo se puede deshacer.
- **Lienzo (pestaña nueva):** «Recortar al contenido» quita el espacio sobrante (ajusta el viewBox) y «Tamaño final en píxeles» escala y centra el dibujo en el ancho×alto que pidas, con margen. Tras borrar elementos, el aviso ofrece «Quitar el espacio sobrante» en un clic.
- **Sin ventanas del navegador:** confirmaciones y preguntas usan diálogos propios. La única excepción es el aviso del navegador al cerrar la pestaña con cambios sin guardar (no se puede personalizar); se apaga en Ajustes.

- **Crear archivo:** botón «Crear archivo» (o el enlace de la pantalla inicial) para escribir o pegar el código de un SVG o Markdown; se agrega a la bandeja y se abre en su editor. Pegar con Ctrl+V código SVG copiado también crea el archivo.
