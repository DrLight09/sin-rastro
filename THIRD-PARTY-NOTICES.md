# Avisos de terceros

Librerías incluidas dentro de `src/vendor/` y del HTML generado. Conservan sus avisos de licencia originales dentro de los archivos.

| Librería | Uso | Licencia |
|---|---|---|
| JSZip | leer y escribir ZIP (Office, lote) | MIT o GPLv3 (doble licencia) |
| pdf-lib | leer, editar y crear PDF | MIT |
| pdf.js (Mozilla) | mostrar páginas PDF | Apache-2.0 |
| piexifjs | leer y escribir EXIF en JPEG | MIT |
| exifr | leer metadatos de imágenes | MIT |
| FFmpeg.wasm `@ffmpeg/core` 0.12.10 (FFmpeg + x264 + x265 y otras) | convertir video a MP4; vive en `docs/ffmpeg/` y se carga bajo demanda | GPL-2.0-or-later |

El motor de conversión (`docs/ffmpeg/ffmpeg-core.wasm`) es un binario GPL-2.0-or-later, distinto del resto de la página (MIT). Código fuente y scripts de compilación: https://github.com/ffmpegwasm/ffmpeg.wasm (etiqueta v0.12.10), FFmpeg https://ffmpeg.org y x264 https://www.videolan.org/developers/x264.html.

Verifica las versiones y textos exactos de licencia dentro de cada archivo de `src/vendor/` antes de publicar.
