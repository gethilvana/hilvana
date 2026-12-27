# Prueba de red: Smallpdf, iLovePDF y Hilvana

Qué peticiones de red hacen tres webs de PDF al comprimir el mismo archivo. Es la base de la sección «Lo que vimos en otras dos webs» de la guía [Cómo comprobar que una web no sube tus archivos](../packages/web/pages/comprobar-que-no-se-suben.md). Se hizo el 14 de diciembre de 2026 y se repitió igual el 26 de diciembre de 2026, con el mismo resultado (ver «Repetición del 26 de diciembre»). Describe lo que se vio esos días; las webs de terceros cambian, así que el resultado de hoy puede ser otro.

## Cómo se hizo

- **Fecha:** 14 de diciembre de 2026, entre las 7:50 y las 8:00 p. m. hora de Bogotá (15 de diciembre, 00:50–01:00 UTC).
- **Operación:** comprimir un PDF en el flujo gratis de cada web, sin iniciar sesión, sin pagar y sin aceptar condiciones.
- **Archivo:** un PDF sintético de 4 páginas y 1,7 MB, con texto de relleno e imágenes de ruido, sin datos personales ni reales. El mismo archivo en las tres webs.
- **Navegador:** Chrome de escritorio en Windows, desde Colombia.
- **Medición:** las peticiones se leyeron con la Performance API del navegador (`performance.getEntriesByType('resource')`) y con el registro de red de una extensión de automatización. Se anotaron solo host y ruta, sin parámetros, porque llevan identificadores.

## Resultado

Smallpdf e iLovePDF subieron el PDF a sus servidores en cuanto se eligió el archivo, antes de pulsar el botón de comprimir. Hilvana no hizo ninguna petición con el archivo: solo descargó su propio código.

| | Smallpdf | iLovePDF | Hilvana |
|---|---|---|---|
| ¿Subió el PDF? | Sí, al elegirlo. Pidió una URL firmada a `files.smallpdf.com/v1/r2/upload-url/…` y subió el archivo a `smallpdf-production-files….r2.cloudflarestorage.com` (Cloudflare R2), unos 2,2 s | Sí, al elegirlo. `api71.ilovepdf.com/v1/upload`, unos 1,8 s | No |
| ¿Dónde se procesó? | En su servidor (`task.smallpdf.com/v1/tasks/…`); el resultado se guardó en R2 y se descargó de allí | En su servidor; el enlace de descarga es `api71.ilovepdf.com/v1/download/<id>` | En el navegador, con un Web Worker y pdf.js servidos desde el propio dominio |
| Terceros al cargar la página | Google Analytics, Google Ads y DoubleClick, Microsoft Advertising (Bing UET), Microsoft Clarity, Datadog, TrackJS | Google Analytics, Google Ad Manager y DoubleClick, Criteo, OpenX | Ninguno |
| Banner de cookies | No apareció | No apareció | No usa cookies |
| Tamaño final | 1,7 MB → unos 471 kB (nivel básico) | 1,66 MB → 418 KB (nivel recomendado) | 1,66 MB → 425 KB (nivel equilibrado) |
| Lo que dice la web | Que es gratis, segura y funciona en el navegador; en otra parte, que trabaja en la nube y borra los archivos después de una hora | Que procesa los documentos sin guardarlos ni rastrear y los borra después de dos horas | «Tus archivos no salen de este equipo» |

La política de seguridad (Content-Security-Policy) que Hilvana envió ese día en la cabecera HTTP de la página y del worker:

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

## Límites de la medición

- La Performance API no da el método ni el tamaño de lo enviado; el 26 de diciembre, el registro de la extensión mostró que las subidas de Smallpdf a R2 con URL firmada usan PUT. Que la petición a R2 o a `/v1/upload` lleva el PDF se deduce de su nombre, de su duración (unos 2 s para 1,7 MB) y de que el resultado vuelve desde el servidor. En la pestaña Red de las herramientas de desarrollo se ven el método y el tamaño.
- En iLovePDF no quedó registrada la petición de proceso entre pulsar el botón y la página de descarga, porque el cambio de página borra la lista. La subida y la descarga desde su servidor sí quedaron.
- Ninguna de las dos webs mostró banner de cookies. Puede depender del país o de cookies de visitas anteriores que ya tenía el navegador. Los anuncios y rastreadores también pueden cambiar según el país.
- Se excluyeron las peticiones de extensiones instaladas en el navegador, que aparecían igual en las tres webs y no son de ninguna de ellas.
- Que las webs borren los archivos después de una o dos horas es lo que ellas dicen; no hay forma de comprobarlo desde fuera.

## Repetición del 26 de diciembre

El 26 de diciembre de 2026, entre las 9:05 y las 9:12 p. m. hora de Bogotá (27 de diciembre, 02:05–02:12 UTC), se repitió la prueba con el mismo archivo, el mismo navegador y el mismo método. El resultado de fondo no cambió: Smallpdf e iLovePDF subieron el PDF en cuanto se eligió, y Hilvana no hizo ninguna petición con el archivo y envió la misma política de seguridad. Los tamaños finales fueron los mismos.

Diferencias de detalle:

- **Smallpdf:** la subida a R2 tardó unos 1,7 s y la pantalla mostraba «Uploading...» antes de pulsar Comprimir. Una subida posterior al mismo almacenamiento con URL firmada usó el método PUT. Esta vez no cargó Datadog; el resto de terceros fue el mismo.
- **iLovePDF:** la subida fue a `api46.ilovepdf.com/v1/upload` (unos 1,0 s); el número del servidor cambia de una visita a otra. La página de resultado ya no mostraba la frase sobre borrar los archivos a las dos horas.
- **Hilvana:** sin cambios. Ninguna petición POST ni PUT.

## Cómo repetirla

1. Abre una ventana de incógnito o un perfil sin extensiones, abre las herramientas de desarrollo (F12) en la pestaña Red y marca «Conservar registro».
2. En la web que quieras probar, elige un PDF sin datos reales y mira la lista antes y después de pulsar el botón. Una subida es una petición POST o PUT de un tamaño parecido al del archivo.
3. Repite en Hilvana: la lista solo muestra archivos de su propio dominio. Si desconectas el wifi después de abrir la página, la herramienta sigue funcionando.
