# Comparativa de OCR

Cómo se compara el OCR de Hilvana con otros motores, con las mismas entradas y la misma medición para todos. El banco está en `bench/ocr/` y se puede repetir en cualquier máquina.

## Motores

| Motor | Qué es | Dónde corre | Licencia |
|---|---|---|---|
| `hilvana` | El paso `ocr` de las recetas: `makeSearchable` con Tesseract en WebAssembly (tesseract-wasm 0.11.0), el modelo `4.0.0_best_int` y 72 ppp declarados (ver abajo). Se mide el texto del PDF que resulta, que es lo que recibe quien lo usa. | En el equipo | MIT |
| `tesseract` | Tesseract 5 instalado en el sistema, con los datos de idioma de la distribución. | En el equipo | Apache-2.0 |
| `tesseract-best` | El mismo Tesseract del sistema con los mismos archivos de modelo que trae Hilvana. Separa el efecto del modelo del efecto de la versión WebAssembly. | En el equipo | Apache-2.0 |
| `docling-rs` | [docling.rs](https://github.com/docling-project/docling.rs), la versión en Rust de docling (paquete de Python `docling_rs`), con OCR forzado en toda la página, estructura de tablas y salida en Markdown. Sus modelos (detección de texto, PP-OCR, diseño de página, tablas) vienen de las versiones publicadas en GitHub. | En el equipo | MIT |
| `mistral` | Mistral OCR por API (`/v1/ocr`). | En los servidores de Mistral, de pago | Comercial |
| `reducto` | Reducto Parse por API (`/upload` y `/parse`). | En los servidores de Reducto, de pago | Comercial |

Se usó docling.rs y no el docling de Python porque este descarga sus modelos de Hugging Face al empezar y docling.rs los trae de GitHub. Los dos usan los modelos de diseño de página y de tablas del proyecto docling, pero el motor de OCR puede ser otro (docling.rs usa PP-OCR), así que el resultado de uno no es necesariamente el del otro.

## Corpus

**Escaneos en español (`--corpus es`).** Los 12 documentos sintéticos de `bench/scans.mjs` (extractos, facturas y cartas con nombres, cédulas, cuentas y montos colombianos) en 5 condiciones de escaneo: limpio a 300 ppp, celular a 200, torcido a 200, blanco y negro a 200 y baja resolución a 150. Son 60 páginas con su texto exacto. Se mide lo mismo que en [benchmark.md](benchmark.md): F1 de las palabras sin importar el orden, cifras leídas exactamente, y errores por carácter solo en las cartas, donde el orden de lectura no es ambiguo.

**olmOCR-Bench (`--corpus olmocr`).** El banco público de Allen AI ([allenai/olmOCR-bench](https://huggingface.co/datasets/allenai/olmOCR-bench), ODC-BY 1.0): artículos con fórmulas, encabezados y pies de página, letra pequeña, varias columnas, escaneos antiguos y tablas. En vez de comparar con un texto exacto, cada página trae pruebas pequeñas (esta frase aparece, este encabezado no, este párrafo va antes que aquel, esta celda está junto a aquella) y la nota es la proporción de pruebas superadas, promediada por categoría. Se califica con el código del propio banco (paquete `olmocr`, módulo `olmocr.bench.benchmark`).

`bench/ocr/olmocr_bench.py prepare` descarga el banco en un commit fijo, toma una muestra fija por categoría (40 páginas por defecto, ordenadas por un hash del nombre, así que la muestra es la misma en cualquier equipo) y convierte cada página probada en un escaneo: una imagen JPEG a 200 ppp dentro de un PDF sin texto.

## Por qué es justa

- **Las mismas entradas.** Todos los motores reciben el mismo PDF de imagen, sin capa de texto que copiar. Tesseract lee la misma imagen que va dentro del PDF (`pdfimages`).
- **La misma medición.** Algunos motores responden en Markdown o HTML. Antes de calificar en español se quita el formato (encabezados, tablas, énfasis, etiquetas), para que no cuente ni a favor ni en contra. olmOCR-Bench ya está hecho para salidas en Markdown.
- **El mismo modelo, dos versiones.** `tesseract-best` usa exactamente el modelo de Hilvana con Tesseract nativo. Así se ve cuánto de la diferencia viene del modelo y cuánto de la versión WebAssembly.
- **Tiempos completos.** El tiempo por página va de PDF a texto, en todos. La carga del motor se mide aparte y no entra en la mediana.
- **Nada se pide dos veces.** Las salidas se guardan en `bench/out/ocr/` y se reutilizan, así que un servicio de pago nunca recibe la misma página dos veces (salvo con `--fresh`).

## Resultados en los escaneos en español

Equipo: Intel Xeon, Linux, Node 22. Hilvana 0.29.19 con el OCR a 72 ppp, Tesseract 5.3.4, docling-rs 2.100.1. Hilvana y Tesseract: corrida del 13 de diciembre de 2026. docling.rs: corrida del 11 de diciembre (no cambió; sus cifras se conservan).

| Motor | Palabras (F1) | Números exactos | Errores por carácter (cartas) | Tiempo por página (mediana) |
|---|---|---|---|---|
| Hilvana | 97.2 % | 92.8 % | 0.3 % | 1.87 s |
| Tesseract nativo | 95.1 % | 88.1 % | 0.3 % | 1.14 s |
| Tesseract nativo con el modelo de Hilvana | 96.5 % | 91.8 % | 0.3 % | 1.27 s |
| docling.rs | 99.2 % | 99.7 % | 6.4 % | 2.18 s |

Por condición, en `bench/results/ocr-es.md`. Las cifras de cada página, en `bench/results/ocr-es.json`.

Lo que dicen:

- **docling.rs lee casi todo bien,** incluidas las cifras: 99.7 % de los números exactos frente a 92.8 % de Hilvana. En las cartas torcidas desordena los párrafos (cada palabra está, pero en otro orden), y por eso su error por carácter promedio sube a 6.4 %; en las otras cuatro condiciones es 0.0 %.
- **Hilvana ya no queda por debajo de Tesseract nativo.** En la primera corrida (11 de diciembre) Hilvana sacaba 93.6 % en palabras y 85.6 % en números, 2.9 y 6.1 puntos menos que Tesseract nativo con el mismo modelo. La causa no era la versión WebAssembly sino la resolución que se le declara al motor: ver la sección siguiente. Con el arreglo saca 97.2 % y 92.8 %, un poco por encima.
- **docling.rs sigue leyendo más cifras** (99.7 % frente a 92.8 %).
- **Los tiempos no son del todo comparables.** Hilvana corre en un solo hilo de WebAssembly porque es lo que hay en el navegador. Tesseract nativo y docling.rs pueden usar los 4 núcleos.

## La brecha con Tesseract nativo (resuelta el 13 de diciembre)

Hilvana le pasaba a Tesseract la resolución real de cada escaneo (`user_defined_dpi`, de 150 a 300 ppp en este corpus). Tesseract nativo recibe del banco imágenes PNG que dicen 72 ppp, porque así las guarda `pdfimages`. Esa era toda la diferencia: el mismo Tesseract nativo con `--dpi` igual a la resolución real saca 93.1 % en palabras y 85.0 % en números, lo mismo que Hilvana entonces; y Tesseract en WebAssembly con 72 ppp declarados saca lo mismo que el nativo.

Tesseract usa la resolución en partes de su análisis de la página. Con la real, a veces no reconoce como texto las columnas de montos de una tabla: en la factura `baja-150/factura-02` las dos columnas de precios salían vacías o como letras sueltas ("HH", "ONOSOW"), y en otras los montos se partían en dos ("194.234" y "60"). Por eso la ganancia está casi toda en las facturas (de 73 % a 92 % en las peores) y las cartas no cambian.

Lo que se probó, con Tesseract en WebAssembly sobre las 60 páginas (palabras / números):

| Prueba | Resultado |
|---|---|
| Como estaba (resolución real) | 93.0 % / 84.6 % |
| Canales de color en el orden que espera Leptonica, o la imagen en gris en los cuatro canales | 93.1 a 93.2 % / 84.7 % (no era eso) |
| Sin declarar resolución (que Tesseract la estime) | 92.8 % / 83.8 % |
| 150 ppp declarados | 93.5 % / 85.5 % |
| 100 ppp declarados | 95.6 % / 89.2 % |
| 72 ppp declarados | 96.4 % / 91.5 % |
| Tesseract nativo con el modelo de Hilvana (referencia) | 96.5 % / 91.8 % |

Para ver que 72 ppp no sirva solo con este corpus se generaron los mismos 12 documentos escaneados a 100, 400 y 600 ppp (letra muy pequeña y muy grande en píxeles). Palabras con la resolución real frente a 72 ppp: 91.1 % y 91.1 % a 100 ppp, 92.9 % y 96.6 % a 400 ppp, 91.7 % y 94.6 % a 600 ppp. En ninguna condición promedio leyó peor; en algunas páginas sueltas sí, por un punto o dos.

El arreglo es una línea en `packages/office/src/ocr.ts`: se declaran siempre 72 ppp. Vale igual en el navegador, que dibuja cada página a 200 ppp como máximo y llama a la misma función. No agrega descargas (el motor y los modelos son los mismos) y el tiempo por página no cambia: medido antes y después en el mismo equipo, difiere menos de 10 %, en uno y otro sentido. La prueba `reads the amount columns of an invoice scanned at 150 ppi` de `packages/office/test/ocr.test.ts` usa esa factura y falla sin el arreglo.

## Límites

- Los documentos en español son sintéticos y de un solo tipo de diseño. Miden bien nombres, cifras y escaneos malos; no miden tablas complejas, fórmulas ni varias columnas. Para eso está olmOCR-Bench.
- olmOCR-Bench está en inglés, así que ahí todos los motores usan inglés.
- Algunas pruebas de fórmulas de olmOCR-Bench comparan cómo se ve la fórmula con KaTeX en un navegador. Si el navegador no está instalado, esas pruebas fallan igual para todos.
- Los servicios de pago pueden cambiar de modelo sin aviso. Cada corrida guarda el modelo y la versión que reportan.

## Cómo correrlo

```sh
npm ci && npm run build && node bench/scans.mjs
python3 -m venv .venv && .venv/bin/pip install -r bench/ocr/requirements.txt
# Modelos de docling.rs (unos 720 MB), desde un clon de docling-project/docling.rs:
#   scripts/install/download_dependencies.sh --no-asr --no-chunk
export DOCLING_RS_MODELS_DIR=/ruta/a/docling.rs/.models

node bench/ocr/run.mjs --corpus es --python .venv/bin/python

.venv/bin/python bench/ocr/olmocr_bench.py prepare
node bench/ocr/run.mjs --corpus olmocr --python .venv/bin/python
.venv/bin/python bench/ocr/olmocr_bench.py score
```

Por defecto corren los cuatro motores locales. Para los de pago:

```sh
MISTRAL_API_KEY=... REDUCTO_API_KEY=... node bench/ocr/run.mjs --corpus es --engines mistral,reducto --allow-upload --python .venv/bin/python
```

`--allow-upload` confirma que se envían las páginas al servicio. El banco solo deja enviar los corpus públicos que prepara él mismo (`bench/out/`); cualquier otro archivo se rechaza. Precios publicados el 11 de diciembre de 2026: Mistral OCR 4.1, USD 4 por 1000 páginas (OCR 3, USD 2); Reducto Parse r-1, USD 10 por 1000 páginas (r-1 mini, USD 1). `MISTRAL_OCR_MODEL` y `REDUCTO_PARSE_OPTIONS` (JSON) cambian el modelo o las opciones.

Los paquetes de Python de este banco no son dependencias de Hilvana, y `@hilvana/core`, `@hilvana/office` y `@hilvana/recipes` siguen sin hacer llamadas de red: los adaptadores de pago viven solo en `bench/ocr/engines/`.
