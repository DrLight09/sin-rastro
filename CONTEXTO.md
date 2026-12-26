# Adentro: traspaso para continuar en otro chat

Fecha: 23 de diciembre de 2026. Idioma de trabajo: español.
**Para el siguiente chat:** pide el ZIP más reciente del proyecto; este documento no contiene el código.

## LEER ANTES QUE TODO: traspaso del 25 de diciembre de 2026 (último)

**Cómo compilar:** reemplazar el proyecto con el ZIP, `npm install`, `bash subir.sh` (regenera `docs/`, que es lo que empaqueta el APK; el ZIP trae `docs/` sin regenerar).

**Hecho en esta sesión**
- Borrar del teléfono desde Duplicados (`duplicates/phone.js`, `AdentroPlugin.remove`). El usuario lo probó en el APK y funciona.
- Flexible ya no cancela el análisis Estricto; se indica «en segundo plano».
- Recuperación: los grupos de duplicados se guardan; el análisis por archivo se guardaba como versión 6 y se leía como 7, por eso se repetía todo. Corregido (`VERSION` en `probe.js`) y comprobado en Chromium (2 imágenes analizadas antes, 0 al recuperar). Falta comprobar en el APK.
- Archivos de 100 MB o más elegidos con «Subir carpeta»: se recuerda su ubicación en vez de copiarlos. Sin probar en Android.
- Ajustes rediseñados con sección Almacenamiento. «Instalar app» y aviso de cierre ocultos en el APK.

**Pendiente, en orden**
1. Recuperación confirmada por el usuario en el APK con videos (no vuelve a analizar). Falta confirmar con un video de más de 100 MB. Si solo el grande se vuelve a analizar, revisar si cambia `lastModified` al reabrirlo (la clave es nombre|tamaño|fecha).
2. Importación: hecho (sin probar en APK) progreso con cancelar, carga directa de carpetas sin pregunta y sin repetir el mismo documento. Falta borrar/recuperar lo elegido como archivos sueltos.
3. Recuperar archivos grandes sueltos o compartidos (hoy solo los de carpeta).
4. Revisar las demás pantallas pensando en el móvil (visor, comparador, herramientas, Proyectos).
5. Ajustes: probar la pantalla nueva; valorar limpiar la caché del conversor de video.
6. Al recuperar sin nada nuevo, evitar que aparezca «Analizando» mientras solo se lee lo guardado.

**26 de diciembre, por probar en el APK:** aviso de carpeta ancho y visible; «Detener» ya no reanuda solo (botón «Continuar»); vaciar la bandeja detiene el análisis; Proyectos a pantalla completa sin «Cerrar»; Visor sin flecha; Ajustes → Administrar va directo.

**Forma de probar para el usuario:** explicar los pasos del teléfono sin jerga.

---

## LEER PRIMERO (estado al 2026-12-25)

**Producto:** Adentro. Herramientas de archivos que funcionan en el dispositivo; web/PWA y APK. No se publicará en tiendas. El usuario escribe en español, prioriza el **APK en Android** (sin dañar la PWA ni la web), quiere que se sienta una app de verdad y acepta rediseñar o rehacer lo que haga falta. Para duplicados suele guiarse por **Flexible**.

**Identidad:** tema oscuro por defecto (#110F14, coral #FF6B4A), claro (#F4F1EA) y sistema. Símbolo «a» con punto coral.

### Hecho y confirmado por el usuario en el teléfono
- **Recuperar conserva los análisis.** Sondeos y grupos de duplicados van a IndexedDB `ad-mm` (`dups|<exigencia>`) si la copia automática o «Recordar» están activos. La identidad es nombre|tamaño|fecha, sin ruta (`features/visor/library.js`). En el APK se ofrece recuperar aunque se reabra enseguida.
- **Cambiar de exigencia no cancela el análisis en curso**; solo se interrumpe si la elegida no tiene resultados. El progreso dice «en segundo plano».
- **Borrar del teléfono desde Duplicados** (`duplicates/phone.js`, `AdentroPlugin.remove`). Regla que no se debe relajar: en el grupo debe quedar otro documento distinto del mismo proveedor. Tandas de 20.
- **Archivos de 100 MB o más** de una carpeta no se copian: la copia automática guarda su URI y se reabren con `AdentroPlugin.restore`.
- **Ajustes rediseñado** en grupos, con almacenamiento (`core/15-ajustes.js`, `styles/60-ajustes.css`).
- «Instalar app» y el aviso al cerrar ya no salen en el APK.

### Límites conocidos
- Borrar y recuperar archivos grandes solo funciona con «Subir carpeta» cargada en «Mis archivos» (no como proyecto, ni archivos sueltos o compartidos).
- Tras recuperar, solo los grandes reabiertos conservan la referencia para borrar; los demás hay que volver a elegirlos.
- Un archivo renombrado dentro de la app y recuperado por URI vuelve con su nombre original.

### Pendiente, en orden
1. **Importación en Android:** progreso y cancelar al leer carpetas grandes (`walk` en `AdentroPlugin.java` avisa solo al final, tope 20000), no reimportar lo ya cargado, permisos que se conservan también para archivos sueltos (abrirlos con selector nativo) para que se puedan borrar y recuperar.
2. **Revisar las demás pantallas** con criterio móvil: inicio, herramientas (metadatos, PDF, imagen, video, SVG, Markdown, lote), visor, comparador, Proyectos (`core/18-proyectos.js`, mezcla interfaz y datos: conviene separarlo) y «Opciones del visor», que debería integrarse en Ajustes.
3. Textos de `body.html` sobre instalar la app, que aún pueden verse en el APK (sin comprobar).
4. Icono y detalles previos: fuente Sora, marca «Adentro» (conflictos conocidos), firma fija del APK, mudanza a Firebase Hosting y repo privado, decidir conversor con `docs/prueba-conversion.html`.

### Cómo trabajar
- `npm install`, `npm test`, `python3 build.py`, `bash subir.sh`. El APK lo compila GitHub Actions (`.github/workflows/apk.yml`) al cambiar `docs/**` o `apk/**`.
- `docs/` se genera: editar en `src/` y recompilar. **El `docs/` de este ZIP puede estar atrasado** (en el chat no estaba `mediabunny`); no copiarlo encima del repo.
- Claves de almacenamiento `ad-*` y `adentro.*`; `src/core/00-legado.js` traslada las antiguas.

## 1. Qué es
App web de un solo HTML (`docs/index.html`), instalable (PWA), para trabajar archivos sin subirlos a ningún servidor:
metadatos, PDF, Markdown, SVG, imagen, video, lote, huella SHA-256, proyectos y visor.

## 2. Qué se pidió
- Mejorar mucho la experiencia de uso: que se sienta una app, no una página. Se aceptan cambios radicales.
- Revisar también arquitectura y código, no solo lo visual. Ser crítico.
- Un apartado a la vez: analizar, proponer, acordar, implementar, comprobar.

## 3. Hecho: apartado Visor y Comparar
- Un solo Visor a pantalla completa: galería, archivo individual, comparador (hasta 4) y duplicados.
- Comparador: lado a lado, cortina, alternar; reproductor sincronizado, desfase manual y automático, zoom, sonido.
- «Calidad y comparar» retirada como pantalla: sus medidas están en el panel de datos. Admite audio.
- Videos que el navegador no reproduce: aparecen «Sin vista previa» y se miden los datos del contenedor.
- «Atrás» del teléfono cierra capa por capa.
- Decisiones: no declarar un «ganador»; módulos ES + Node + esbuild; salida en un único HTML.

### Duplicados (rehecho)
Las copias exactas y sus versiones recomprimidas caen en el mismo grupo; comprueba color además de forma;
exigencia estricta/normal/flexible; marcar qué quitar por archivo y quitar todo de una vez (nunca el grupo entero);
«No son duplicados» se recuerda. Falta probar los umbrales con fotos y videos reales.
Límite de la web: quita de la lista, no borra de la galería del teléfono.

### Flujo «carpeta → duplicados → comparar» (última mejora)
Botón «Carpeta» en el Visor (lee sin copiar ni guardar); la identidad de un archivo incluye su ruta; pantalla encendida y
tiempo restante; «Revisar uno por uno» por grupos; cuadro exacto y avance manteniendo pulsado; modo «Diferencia»;
«Ver el momento más distinto» tras medir. Pendiente: APK con código nativo compilado en GitHub Actions para poder
borrar de la galería (sin decidir).

## 4. Cómo está organizado
    src/app/router.js              capas a pantalla completa e historial
    src/shared/                    formatos y ayudas de DOM
    src/features/visor/
      analysis/                    firmas, duplicados, desfase, quality/
      gallery/ viewer/ compare/
      library.js  query.js  quality-view.js  settings.js  index.js
    src/core, modules, engines     código anterior (scripts concatenados, globales)
    tools/bundle.mjs               empaqueta los módulos; build.py los inserta
    tests/                         `npm test` (12 pruebas)

Compilar: `npm install` (una vez) y `python build.py`. Requiere Node 20+.
Abrir sobre archivos concretos: `Visor.visor.show([file])`.

## 5. Instalación pendiente de confirmar
Hay que **reemplazar toda la carpeta `src`** (copiar encima deja archivos viejos que duplican cosas) y copiar el resto.

## 6. Sin comprobar
MP4/HEVC grandes reales del teléfono, iPhone, gestos táctiles, pantalla completa, compilación en Windows,
compresor y conversor de video tras los cambios (no cargan abriendo el archivo directamente).
Las pruebas de navegador se hicieron en Chromium con videos cortos.

## 7. Siguiente apartado: Inicio y lista de archivos (solo analizado, nada cambiado)
Problemas vistos a 390 px:
- El Inicio mide 1.882 px: zona de carga, texto, cuatro enlaces y muchas tarjetas compiten.
- Con una herramienta abierta, el título se corta («Hu…») y el botón «Directa» cae a otra fila.
  A 1366 px se sale de la pantalla.
- Se navega simulando clics en botones ocultos (`#m-meta`, etc.) y el estado se deduce de clases del `body`.

Propuesta (falta que el usuario la apruebe):
- Cabecera: atrás, título y un menú (Proyectos, Ajustes, Visor, Directa).
- Inicio: zona de carga, proyectos recientes y herramientas compactas agrupadas (Documentos, Imagen, Video y audio).
- Con archivos: lista a la izquierda (móvil: arriba) y acciones abajo en móvil.
- Ampliar `app/router.js` para navegar entre pantallas; conservar el registro `Visor.actions`, que es buena base.
- Mover el shell a `src/features/home/` y el estado del espacio de trabajo a `src/app/`.

## 8. Compresor de video (documento «contexto-proyecto-video-compressor.md»)
Pide: comprimir sin terminal, web y Android, local, lotes, cola, perfiles, historial, comparar.
Ejemplo: MP4 H.264 720×1280, 59,76 fps, 15:54, ~31,5 Mbps, ~3,5 GB, sin audio.

### Recomendación: no crear un proyecto aparte; hacerlo dentro de Adentro
Ya existen: compresor de un video (`modules/75-comprimir-video.js`), lectura de metadatos, comparador,
SSIM/PSNR, PWA instalable y la regla de no subir nada.

Problema del compresor actual: usa FFmpeg.wasm de un solo hilo con x264. Para 15 minutos a 60 fps
es previsible que sea impracticable por lentitud y memoria (no se ha medido).

Motor propuesto: **WebCodecs mediante Mediabunny** (codifica con el hardware del equipo cuando puede y
lee y escribe por partes). FFmpeg.wasm queda como respaldo para formatos raros en archivos pequeños.

Qué cambiaría del plan original:
- React/TypeScript/Vite: no. Sería reescribir lo que ya hay. Sí módulos ES; tipos con JSDoc si hacen falta.
- Capacitor/Kotlin/Media3: aplazar. Android Studio pide 8 GB de RAM como mínimo y el PC tiene 4 GB.
  Primero PWA; nativo solo si hace falta codificar en segundo plano y la web no alcanza.
- `CompressionEngine`: buena idea. Añadir `capabilities()` para no mostrar controles que el motor no aplique.
- Calidad constante: Mediabunny ofrece `quantizer` (parecido al CRF) solo donde el equipo lo admita.
- Codificar por hardware suele dar peor calidad por bit que x264 lento: hay que comparar con muestras.

Tamaños aproximados para el ejemplo (solo cálculo bitrate × duración): 8 Mbps ≈ 954 MB,
6 Mbps ≈ 715 MB, 4 Mbps ≈ 477 MB. La calidad hay que verla.

Riesgos por comprobar: soporte de codificación H.264/HEVC en su teléfono, pantalla apagada o app en
segundo plano (pausa o corta el trabajo), espacio para guardar la salida, temperatura y batería.

Si solo urge ese video, se puede hacer ya en el PC con FFmpeg instalado (tardará):

    ffmpeg -i entrada.mp4 -c:v libx264 -preset slow -crf 23 -fps_mode passthrough salida.mp4

Probar antes con 30 s (añadir `-t 30`) y subir calidad bajando el CRF.

## 9. Orden recomendado
1. **Prueba técnica** pequeña: página que comprima 30 s del video real con Mediabunny en el teléfono,
   midiendo tiempo, tamaño y calidad con el comparador. Decide si basta la web.
2. Inicio, cabecera y navegación.
3. Compresor nuevo: `src/features/compress/` con `engines/`, `queue/`, `history/`, `ui/`.

### Prueba técnica creada (falta ejecutarla en el teléfono)
`docs/prueba-compresion.html` (fuente en `tools/prueba/`, se regenera con `node tools/prueba.mjs`; Mediabunny 1.66.5).
Comprime 30 s a 4, 6 y 8 Mbps y da tiempo, tamaño estimado y SSIM; tiene botón «Copiar informe».
Necesita https (el sitio publicado). Probada solo en Chromium de escritorio, sin aceleración por hardware.
Primer informe (Poco X6 Pro 5G, Chrome 156; video 1081×1920, 30 fps, 40 min, 1.913,5 MB, H.264 ≈ 6,4 Mbps):
codifica H.264 por hardware; pidiendo 1,9 y 2,9 Mbps salió 4,7 en ambos; 30 s tardaron 16–20 s
(completo ≈ 1.422 MB en 21–27 min); SSIM 0,9952. H.265 dio «no puede codificar» (antes de corregir el ancho impar).
La página ahora prueba 5 modos de control y permite 720p.
Segundo informe: hardware variable 4,7 Mbps (≈1.422 MB, ~24 min); **software variable 3,1 Mbps (≈938 MB, ~44 min, SSIM 0,993)**;
720p: hardware 3,6 Mbps, software 3,1 (≈922 MB, ~31 min). Hardware constante no admitido; «calidad constante» dio salida rota.
**Compresor aparcado por decisión del usuario.** Prioridad: Visor, duplicados y reestructuración.

## 10. Cómo trabajar
Explicar decisiones y comandos, ser crítico, etapas pequeñas verificadas, no añadir dependencias sin motivo,
no afirmar que algo funciona si no se comprobó, conservar siempre los originales.

## 11. Cambios del 24 de diciembre de 2026
- Nombres sin la carpeta raíz (`shortName`); tiempo restante por fase fotos/videos (`analysis/eta.js`); sin parpadeo al cambiar exigencia.
- Inicio tipo app: herramientas tocables y barra inferior (`core/25-inicio.js`, `styles/80-inicio.css`). Sustituye en parte la propuesta del punto 7.
- Pendiente: navegación real entre pantallas (router), pantalla de herramienta, proyectos recientes en Inicio; probar duplicados con archivos reales; decidir APK.
- Duplicados: segunda revisión (`analysis/deep.js`) para videos de distinta duración (final del corto dentro del largo, arranque desfasado, fotogramas lisos).
- Reproductor: el reloj espera a los videos que cargan. «Grupo N de M» centrado en móvil; filtro resaltado al abrirse.
- Con archivo abierto en móvil: cabecera con menú ⋮, ficha y barra de edición compactas. Siguiente: que «atrás» del teléfono vuelva al Inicio desde una herramienta.
- «Atrás» en toda la app: `app/router.js` es el único dueño del historial (`Visor.router`): niveles archivos (1) → herramienta (2) → Visor (10); una capa puede vetar. Pantallas nuevas: `Visor.router.follow(nivel, onBack)`.
- Navegación principal: `app/nav.js` (`Visor.nav.add`) es la única lista; de ella salen cabecera, menú ⋮ y barra inferior.
- Criterio del usuario: resolver de raíz, escalable y coherente con toda la app; sin parches.
- Regla: nada se pierde al cambiar de sección. El shell conserva la pantalla de cada herramienta (`views`); una herramienta de motor declara `resume(files)`. El análisis del Visor sigue al cerrarlo. Los atajos globales deben ignorar pantallas ocultas.

## 12. Duplicados: resultados variables y progreso (24 dic 2026)
Causas: orden de agrupado no total; video sin soltar tras un fallo; fallos de la segunda revisión guardados como «no»;
cuadro leído justo tras `seeked`; resultados de otra exigencia o dos trabajos a la vez.
Cambios: orden total; `seekTo`; reintentos y botón «Reintentar»; aviso de análisis incompleto; barra con porcentaje;
% de parecido por grupo; caché de análisis v7 (lo guardado antes se recalcula).
Comprobado: `npm test` (19 pruebas) y 4 escaneos iguales en Chromium de escritorio con videos cortos.
Sin comprobar: en el teléfono con la carpeta real.

## 13. Ajustes, cabecera del Visor y aviso de duplicados (24 dic 2026)
- Ajustes es pantalla completa (dialog + `Visor.router`, nivel 5). «Opciones del visor» sigue siendo ventana.
- Visor: «Carpeta» arriba a la derecha; buscador, orden y filtros se desplazan con el contenido; quedan fijos cabecera y pestañas.
- Los duplicados se buscan al terminar el análisis, con aviso y barra; tocar la pestaña ya no reinicia la búsqueda.
- Tarjetas de duplicados con botones alineados.
- Comprobado en Chromium a 390 px con videos cortos; falta en el teléfono.

## Identidad

- Nombre: Adentro . Tema oscuro por defecto (#110F14, coral #FF6B4A), claro (#F4F1EA) y sistema: `src/core/02-tema.js` y `src/styles/95-adentro.css`. Iconos: `tools/make_icons.py`. Las claves anteriores se trasladan en `src/core/00-legado.js`.

## APK (Capacitor)

- `apk/` envuelve `docs/` (ya compilado) y `.github/workflows/apk.yml` genera un APK de depuración en GitHub Actions.
- `src/core/02-apk.js` solo actúa dentro del APK: guarda en `Documentos/Adentro` lo que en la web se descarga.
- Pendiente: probar en el teléfono; acceso persistente a carpetas (el botón «Carpeta» no está adaptado); borrar de la galería; firma fija para actualizar sin desinstalar.

## 14. APK en el teléfono (25 dic 2026)
- `features/visor/media.js`: reserva de 4 reproductores compartida por visor y comparador; pone `poster` (sin él Android dibuja su ▶ estirado). Se libera al cerrar el Visor.
- Modos del comparador en fila propia en móvil. Proyectos respeta áreas seguras (`--safe-area-inset-*` de Capacitor 8 con `env()` de respaldo).
- `Visor.native` / `Visor.here` para textos según APK o web. Vibración al mantener pulsado; pausa en segundo plano.
- Comprobado: `npm test` (19) y Chromium 360 px simulando el APK. Falta en el teléfono.

## 15. Funciones nativas (25 dic 2026)
- `apk/java/AdentroPlugin.java`: selector de carpetas, recibir «Compartir», pantalla encendida. Entrega archivos por el selector del WebView (File reales, sin copiar). Sin compilar ni probar en Android.
- `Visor.folderPicker` es el único camino para carpetas; `Visor.awake(motivo, sí/no)` el único para la pantalla.
- `features/visor/swipe.js`: deslizar en el visor; transiciones en `visor.css`.

## 16. Fluidez del visor y del comparador (25 dic 2026)
- El visor tiene barra de reproducción propia (`viewer/transport.js`); no se usan los controles nativos.
- Los videos no se sacan del escenario ni se sueltan al cerrar el Visor (máximo 4, `media.js`); se sueltan si se analizan archivos con el Visor cerrado.
- Cortina, Alternar y Diferencia se dibujan en un lienzo (`compare/screen.js`); las búsquedas van a la par (`player.js`).
- Duplicados: un resultado por exigencia en memoria (`library.js`); se anulan al descartar, recuperar o reintentar.
- Cambio de sección: `router.closeFrom(5)` y apertura en el mismo instante; las secciones no se animan enteras.
- Comprobado: `npm test` y Chromium móvil (también con CPU x4). Sin comprobar: en el APK ni en el teléfono.

## 17. Carpetas, sonido, duplicados y comparador (25 dic 2026)
- Carpetas en APK: el fallo era que Capacitor pisa el WebChromeClient en `loadWebView()`. Ahora `MainActivity` llama `attach()` después de `super.onCreate`. Sin compilar ni probar en Android.
- `analysis/tracks.js` (Mediabunny): pista de audio y tiempo real de cada cuadro. El visor silencia con `volume`, no con `muted` (el tirón está sin confirmar en el teléfono).
- Duplicados: resultado por exigencia que no se oculta (`dupView`); `deep.js` guarda evidencia y la juzga por nivel; el análisis pausa mientras se reproduce.
- Comparador: los 4 modos en un lienzo; en pausa todos buscan y se repinta una vez; paso por cuadros del video de más fps.
- `shared/dom.js` `mount()`: usarlo en vez de `replaceChildren` cuando haya hijos opcionales (origen del texto «null»).
- Comprobado: `npm test` (23) y Chromium a 390 px con WebM de prueba.
