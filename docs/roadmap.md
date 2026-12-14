# Hoja de ruta · Roadmap

Detalle completo en el PRD del producto (versión 0.4). · Full detail in the product PRD (v0.4).

## Fase 0 · Motor y uso interno (semanas 1–3)

- [x] Monorepo con `core`, `recipes`, `cli`, `mcp`; pruebas y CI en Linux, macOS y Windows
- [x] Motor: unir, seleccionar/reordenar, eliminar, dividir, girar, firmar con imagen, texto, marca de agua, numeración, metadatos, imágenes a PDF
- [x] Recetas v1: esquema JSON, validación con simulación de páginas, confirmación de pasos destructivos, verificación de objetivos, español e inglés
- [x] CLI y servidor MCP local con carpetas autorizadas
- [x] Política de licencias en CI (sin AGPL/GPL)
- [x] Word → PDF con texto seleccionable (motor propio + LibreOffice local opcional)
- [x] Compresión real: imágenes a su tamaño mostrado, JPEG o sin pérdida, objetivo de tamaño, benchmark publicado (`docs/compression.md`)
- [x] Paquetes listos para npm: metadatos, README por paquete, flujo de publicación con procedencia (`docs/publishing.md`)
- [x] Pasada de QA previa a la publicación: 14 defectos corregidos, 103 pruebas (`docs/qa/fase-0.md`)
- [x] Primera publicación en npm (`v0.1.0`, con procedencia y publicación de confianza sin token)
- [ ] Uso propio durante 4 semanas sin Smallpdf

## Fase 1 · MVP público (semanas 4–10)

- [x] Descifrado local de PDF protegidos solo con permisos, y apertura con contraseña (web y CLI; el MCP nunca recibe contraseñas)
- [x] Web bilingüe con procesamiento en el navegador, PWA sin conexión y política de seguridad que solo permite el propio dominio (`docs/web.md`)
- [x] QA por riesgos de la web y del motor: 7 defectos corregidos, 88 pruebas por navegador (`docs/qa/fase-1-web.md`)
- [x] Publicación en pdf.jorgegrajales.dev (Cloudflare) y `v0.1.1` en npm
- [x] Agente integrado «Pídelo en palabras», abierto para todos desde el 7 de diciembre de 2026 (interfaz en 0.24.0; solo instrucción y metadatos). gpt-oss-120b en Workers AI, y gpt-oss-20b a los 15 s si el principal se vence o al 80 % del tope. Groq queda como respaldo posterior (D22), sin conectar. Diseño en `docs/agente-integrado.md`
- [x] Imágenes → PDF en la web (PNG, JPEG y HEIC desde 0.23.0)
- [x] PDF → imágenes (web, 0.19.0) y PDF → Word (web, CLI y MCP, 0.26.0; `docs/pdf-a-word.md`)
- [x] Word → PDF: notas al pie y al final, columnas, encabezado de primera página y de páginas pares, texto de los cuadros de texto (0.29.15)
- [ ] Arnés de calidad v1: corpus de PDFs, fidelidad, compresión, acierto del agente (corpus, OCR, tachado y compresión listos en el benchmark; arnés del agente corrido: 96,4 % con gpt-oss-120b, `docs/agent-benchmark.md`; falta SSIM)
- [ ] Listado en directorios de servidores MCP

## Fase 2 · Recetas (semanas 11–14)

- [x] Recetas guardadas y por lote
- [x] Protección con contraseña y firma con certificado digital
- [x] Tachado real
- [x] OCR (español e inglés), en el equipo
- [x] Benchmark público v1 (`docs/benchmark.md`)
- [x] QA de la fase 2: brechas frente al PRD y cobertura (`docs/qa/fase-2.md`)
- [x] Herramienta "Quitar contraseña" (web, CLI `unlock`, paso de receta) y recetas guardadas en el MCP (`recipe_list`, `saved`, recursos `hilvana://recipes/{id}`)
- [x] Validador y preparación de interiores para Amazon KDP, tapa blanda y dura (`docs/kdp.md`; decisión D14: en Hilvana, como receta)
- [ ] Puerta de salida: medir con señales públicas (descargas de `hilvana-mcp` en npm, estrellas, recetas compartidas); la web sigue sin enviar nada (decisión D13: escenario B)

## Salida al mercado · Decisiones D23 a D28 (28 de noviembre)

Detalle en el análisis de mercados de entrada (documento del proyecto, v1.0). Jorge es siempre la marca principal; Hilvana es un proyecto suyo.

- Decisión D23 (revisada): el primer segmento son autores de Amazon KDP, empezando por libros de bajo contenido (colorear, actividades). El kit para abogados pasa a una segunda ola
- Decisión D24: primero la compresión (hecho en 0.14.0)
- Decisión D25: crecer con la voz de Jorge y con alianzas, sin anuncios
- Decisión D26: sin página para abogados por ahora; cuando llegue, vivirá en jorgegrajales.dev
- [x] Decisión D27: herramienta «Preparar para KDP» en la web, con la revisión en vivo (0.15.0)
- [x] Decisión D28: distribución del servidor MCP: registro oficial de MCP (`server.json`) y extensión `.mcpb` para Claude Desktop, publicados por el flujo de versión (0.16.0)
- [ ] Decisión D28: inscripciones manuales en directorios (extensiones de Claude Desktop, Glama, awesome-mcp-servers, mcp.so, MCP Market; `docs/distribucion-mcp.md`)

## Posicionamiento · Decisiones D29 a D32 (28 de noviembre)

Detalle en el análisis de competencia v1.0 (documento del proyecto).

- Decisión D29: Hilvana se presenta como **recetas de PDF verificables, en tu equipo**, con KDP como primer caso de uso. No compite por cantidad de herramientas.
- [x] Decisión D30: fichas reescritas con ese mensaje: `server.json`, manifiesto de la extensión, paquete de npm, README, awesome-mcp-servers y `docs/distribucion-mcp.md` (0.16.3)
- Decisión D31: la extracción de texto para el agente queda fuera a propósito, como parte de la promesa «el agente ve estructura, nunca contenido». Si llega, será un modo opcional, explícito y apagado por defecto, que diga que el texto irá al modelo.
- [x] Decisión D32: el motor se prueba con la red bloqueada (`scripts/deny-net.mjs`, `packages/recipes/test/no-network.test.ts`): Word, firmas, compresión, OCR, tachado, protección, división y KDP (0.16.3)
- [x] Llenar formularios como paso de receta (`fillForm`), en la CLI (`hilvana form`) y el MCP (0.17.0), y en la web con la herramienta «Llenar formulario» (0.18.0)
- [x] PDF a imágenes (web, 0.19.0): para vistas previas, redes y la ficha del libro en Amazon. En la CLI y el MCP queda fuera: dibujar en Node necesita un módulo nativo, y el agente no debe recibir imágenes de las páginas

## Brechas P1 del PRD (sección 7.3)

- [x] F-25 Recortar páginas, F-26 Aplanar formularios y anotaciones y F-27 Sanear (scripts, adjuntos, enlaces externos): pasos `crop`, `flatten` y `sanitize`, CLI y web (0.20.0). `pdf_inspect` cuenta el contenido activo (`active`)
- [x] F-28 Extraer imágenes: JPEG tal cual, el resto en PNG con transparencia; JBIG2, CCITT y JPEG 2000 con pdf.js. Web y CLI (0.21.0). No es paso de receta ni herramienta del MCP: produce imágenes, y el agente no debe recibirlas
- [x] Robustez: las 11 operaciones del motor terminan con los 200 PDF reales del corpus de pdf.js (0.21.1)
- [x] F-09 Renombrar con patrones: `{n}`, `{date:…}`, `{pages}`, `{part}`, `{title}` y `{field:campo}` en el nombre de salida; en la web, campo «Nombre de los archivos» en Mis recetas (0.22.0)
- [ ] F-33 Reparar PDF dañados: paso `repair`, `hilvana repair`, MCP y herramienta «Reparar PDF» en la web. Reconstruye la tabla de referencias, recupera archivos cortados, datos antes del encabezado, árboles de páginas rotos y contenido comprimido truncado, y dice qué páginas faltan, quedan en blanco o incompletas. No recupera objetos guardados dentro de un flujo de objetos perdido ni imágenes o fuentes dañadas
- [x] F-23 HEIC a PDF, en la web y con el decodificador del navegador o del sistema (Safari; Chrome y Edge con HEVC por hardware). Sin bibliotecas LGPL ni decodificador HEVC propio. La CLI y el MCP responden `HEIC_NOT_SUPPORTED` (0.23.0). Detalle en [`docs/web.md`](web.md#fotos-heic-iphone)

## Motor de Word · Pendientes de la auditoría del 24 de noviembre

Detalle y verificación en [`docs/qa/auditoria-2026-11-24.md`](qa/auditoria-2026-11-24.md). Corregidos en 0.11.0: respaldo `auto`, anchos de celda, tabulaciones, encabezados por sección y altos, metadatos XMP y en el MCP, imágenes horizontales y EXIF, nombres al dividir.

- [ ] P1 · Partir filas de tabla entre páginas (respetando `cantSplit`)
- [ ] P1 · Fuentes CJK y árabes cargadas bajo demanda desde el propio sitio
- [ ] P2 · Reordenamiento bidireccional completo y párrafos `w:bidi`
- [x] P2 · Hipervínculos web y de correo como enlaces (0.29.11)
- [x] P2 · Enlaces internos y títulos como marcadores (0.29.15)
- [ ] P2 · Altura y sombreado de celdas combinadas verticalmente
- [x] P1 · Compresión de escaneos: MozJPEG en el equipo; en escaneos Hilvana queda por debajo de Ghostscript sin perder OCR (`docs/compression.md`, 0.14.0)
- [ ] Compresión, lo que falta frente a Ghostscript en el corpus de pdf.js (mediana 83,0 % contra 52,4 %): CCITT/JBIG2 en blanco y negro, JPEG 2000, imágenes pequeñas, recorte de fuentes incrustadas
- [ ] P3 · Conflictos de bordes en tablas, EMF/WMF nativos, anchos en porcentaje, rellenos de tabulación, EXIF espejado

## Fase 3 · Uso pagado (semanas 15–18)

- [x] Cobro del asistente (0.27.0, `docs/cobro.md`): licencias de Polar sin cuentas (Pro y paquetes de planes), cupo gratis de 20 planes, dos bolsas de gasto, conteo diario anónimo. El asistente está abierto desde el 7 de diciembre de 2026. El piloto vende solo Hilvana Pro mensual (11 de diciembre de 2026); el anual y el paquete se archivan en Polar. Los pagos reales siguen parados hasta que la cuenta de Polar pase la revisión: los enlaces de pago dicen que la organización está en modo de prueba
- [ ] MCP remoto con medición (F-19)
- [x] Términos (`TERMS.md`) y privacidad del cobro (`PRIVACY.md`), pendientes de revisión con un abogado
