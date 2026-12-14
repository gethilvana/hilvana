# Recetas · Recipes (v1)

Una receta es un JSON con pasos que se aplican en orden sobre un documento de trabajo. La especificación completa está en el JSON Schema: `hilvana schema` o el recurso MCP `hilvana://recipe-schema`.

A recipe is a JSON list of steps applied in order to a working document. The full spec is the JSON Schema: `hilvana schema` or the MCP resource `hilvana://recipe-schema`.

## Estructura · Structure

```json
{
  "version": 1,
  "name": "optional",
  "steps": [ ... ],
  "output": { "filename": "resultado-{date}" },
  "goals": { "maxBytes": 2000000, "pageCount": 5, "maxPages": 10, "noMetadata": true }
}
```

- Los archivos se referencian por **nombre** (por defecto, el nombre del archivo). · Files are referenced by **name** (the file name by default).
- **PDF protegidos · Protected PDFs:** los que solo tienen restricciones se desbloquean solos; los que piden contraseña la reciben en `InputFile.password` (API) o `--password` (CLI). El plan avisa qué se quitó. · Files with only restrictions unlock on their own; those that need a password take it in `InputFile.password` (API) or `--password` (CLI). The plan says what was removed.
- Si el primer paso no es `merge`, `unlock`, `repair` ni `fromImages`, Hilvana une primero todos los PDF en el orden recibido. · If the first step is not `merge`, `unlock`, `repair` or `fromImages`, all PDFs are merged first in the order given.
- **Word en recetas · Word in recipes:** `@hilvana/recipes` usa por defecto el motor nativo, porque también corre en el navegador. En Node, pasa `word: (d) => convertWord(d)` de `@hilvana/office` para tener el respaldo de LibreOffice; la CLI y el servidor MCP ya lo hacen. · The recipe engine defaults to the native Word engine (it also runs in browsers); Node callers pass `convertWord` for the LibreOffice fallback, as the CLI and MCP server do.
- **Meta `kdp` · `kdp` goal:** `{"binding": "paperback", "trim": "8.5x11"}` revisa el resultado con los requisitos de Amazon KDP; un paso `kdpPrepare` la aplica solo ([kdp.md](kdp.md)). · Checks the result against Amazon KDP's requirements; a `kdpPrepare` step applies it by itself.
- **Nombre de salida (`output.filename`)**, con estas partes:

  | Parte | Se reemplaza por | Ejemplo |
  |---|---|---|
  | `{name}` | el nombre del primer archivo, sin extensión | `factura` |
  | `{date}`, `{date:AAAAMMDD}`… | la fecha local; formato con `YYYY`, `YY`, `MM`, `DD` | `2026-12-01`, `{date:YYYY-MM}` → `2026-12` |
  | `{n}`, `{n:3}` | la posición en un lote (`run --each`, recetas por lote en la web); `{n:3}` rellena a 3 cifras | `007` |
  | `{pages}` | el número de páginas del resultado | `12` |
  | `{part}` | el rango o la página de cada parte de un `split` final (sin `{part}`, cada parte agrega `-<rango>` al final, como antes) | `1-3` |
  | `{title}` | el título del documento (metadatos) | `Contrato de arriendo` |
  | `{field:campo}` | el valor de un campo del formulario: el que llenó la receta (aunque se haya aplanado), o el que ya tenía | `{field:cedula}` |

  Un valor vacío se lleva su separador: `{name}-{title}` sin título da `factura`. Una parte desconocida se rechaza al planear (`FILENAME_PATTERN`). **`{title}` y `{field:…}` copian contenido del documento al nombre**: se llenan en el equipo (CLI y web), y el servidor MCP los rechaza (`CONTENT_IN_NAME`), porque ahí el nombre de los resultados vuelve al modelo (pilar M3). El agente integrado todavía no propone estas partes. · Output names support `{name}`, `{date}` (with a format), `{n}` (batch position, padded), `{pages}`, `{part}`, `{title}` and `{field:name}`. Content tokens are filled on the device and refused by the MCP server.

## Pasos · Steps

| op | Parámetros · Parameters | Destructivo |
|---|---|---|
| `merge` | `files?: string[]` | |
| `unlock` | — (primer paso, un solo PDF: el documento tal cual, sin contraseña ni restricciones · first step, one PDF: the document as it is, without password or restrictions) | |
| `repair` | — (primer paso, un solo PDF: una copia limpia de un PDF dañado o cortado; el plan dice qué se recuperó y qué páginas faltan, quedaron en blanco o incompletas. Un PDF sano sigue tal cual · first step, one PDF: a clean copy of a damaged or cut-off PDF; the plan says what was recovered and which pages are missing, blank or incomplete. A healthy PDF stays as it is) | |
| `fromImages` | `files?: string[]`, `pageSize?: "image" \| "a4" \| "letter"` | |
| `select` | `pages` (también reordena: `"3,1-2"`) | sí |
| `remove` | `pages` | sí |
| `rotate` | `angle: 90 \| 180 \| 270 \| -90`, `pages?` | |
| `stampText` | `text`, `pages?`, `anchor?`, `size?`, `color?` | |
| `sign` | `image`, `pages?` (por defecto `last`), `anchor?`, `width?` (puntos), `x?` y `y?` juntos: posición exacta en puntos desde el borde izquierdo e inferior de la página visible (ignora `anchor`; la web la toma al arrastrar la firma sobre la vista previa). El agente integrado no los propone: no ve la página · Exact spot in points from the visible page's left and bottom edges; both or neither | |
| `watermark` | `text`, `pages?`, `opacity?`, `color?` | |
| `numberPages` | `format?` (`{n}`, `{total}`), `anchor?`, `pages?` | |
| `stripMetadata` | — | sí |
| `setMetadata` | `title?`, `author?`, `subject?` | sí |
| `optimize` | — (sin pérdida) | |
| `compress` | `level?: "lossless" \| "balanced" \| "strong" \| "max"`, `targetBytes?` (por defecto, `goals.maxBytes`) | |
| `split` | `ranges?: string[]` (sin rangos: un archivo por página). **Solo como último paso** · Last step only | |
| `ocr` | `language?: "spa" \| "eng"` (por defecto `spa`), `force?: boolean` | |
| `redact` | `terms?: string[]`, `patterns?: ("email" \| "card" \| "number" \| "phone")[]`, `areas?: {page, x, y, width, height}[]` | sí |
| `protect` | `password?`, `allowPrint?`, `allowCopy?`, `allowModify?` (por defecto `true`). **Solo como último paso** · Last step only | |
| `signDigital` | `certificate` (nombre de la entrada `.p12`/`.pfx`), `reason?`, `location?`, `visible?` (por defecto `true`), `pages?` (`last`), `anchor?` (`bottom-right`). **Solo como último paso** · Last step only | |
| `kdpColoring` | Primer paso, desde imágenes · First step, from images. `binding`, `trim`, `bleed?`, `ink?`, `files?` (todas las imágenes), `singleSided?` (true), `padToMinimum?` (true). Ver [kdp.md](kdp.md#libro-para-colorear--coloring-book) | no |
| `kdpPrepare` | `binding: "paperback" \| "hardcover"`, `trim` ("8.5x11"), `bleed?`, `ink?`, `fitMargins?` (true), `padToMinimum?` (false). Ver [kdp.md](kdp.md) | sí |
| `fillForm` | `values: { campo: valor }` (texto; `true`/`false` para casillas; una opción para botones de opción y desplegables; una o varias para listas; `""` o `[]` vacían un campo que ya tenía valor), `flatten?` (false). Un solo documento | solo con `flatten` |
| `crop` | `margins?: {top?, right?, bottom?, left?}` en **milímetros**, sobre la página como se ve (ya girada), **o** `auto: true` (recorta a lo que la página dibuja, campos y comentarios incluidos) con `padding?` (3 mm); `pages?` (`all`). Nunca deja un lado por debajo de 0,5" | |
| `flatten` | `forms?` (true), `annotations?` (true). Los enlaces se conservan | sí |
| `sanitize` | `javascript?`, `attachments?`, `links?` (todos `true`) | sí |
| `removeBlank` | `maxInk?` (porcentaje de tinta de la página por debajo del cual cuenta como en blanco; 0,005), `pages?` (`all`). Quita páginas vacías y escaneos con solo polvo o la transparencia del reverso | sí |
| `deskew` | `maxAngle?` (grados, 1 a 20; 10), `pages?` (`all`). Endereza páginas escaneadas torcidas, sin volver a comprimir la imagen. Ponlo antes de `ocr` | |

**Recortar, aplanar y sanear · Crop, flatten and sanitize:** `crop` hace la página más pequeña (cambia MediaBox y CropBox, como Smallpdf e iLovePDF), pero lo que queda fuera **se oculta, no se borra**: sigue en el archivo, y `plan` lo advierte. Para borrar de verdad, usa `redact`. `flatten` dibuja cada campo y cada anotación con su propia apariencia y luego los quita: el resultado se ve igual y ya no se edita; las anotaciones ocultas y las ventanas emergentes de los comentarios se quitan. `sanitize` quita scripts y acciones automáticas (`/AA`, `/OpenAction`, JavaScript del documento), archivos adjuntos y enlaces o acciones que salen del documento (web, otros archivos, programas, envío de formularios); los objetos se **borran del archivo**, no solo se desconectan, y los enlaces internos (un índice) se conservan. `inspect()` y `pdf_inspect` cuentan lo que `sanitize` quitaría en `active` (`javascript`, `attachments`, `externalLinks`), sin mostrar el código, los nombres ni las direcciones. El agente integrado aún no propone estos pasos. · `crop` hides what falls outside (it stays in the file; use `redact` to delete). `flatten` draws fields and annotations into the page. `sanitize` deletes scripts, attachments and outside links from the file; `inspect().active` counts them.

**Dividir · Split:** una receta que termina en `split` produce varios archivos: `{nombre}-{rango}.pdf` (o `{nombre}-{página}.pdf`). Los objetivos se comprueban en cada parte. En la CLI, `-o` es la carpeta de las partes y se crea si no existe. En el MCP, `output` es una carpeta existente dentro de las autorizadas; se comprueban todos los destinos antes de escribir. · A recipe ending with `split` produces several files, and goals are checked on each part. CLI: `-o` is the folder (created if needed). MCP: `output` is an existing allowed folder; every destination is checked before anything is written.

```json
{ "version": 1, "steps": [{ "op": "merge" }, { "op": "numberPages" }, { "op": "split", "ranges": ["1-3", "4-last"] }], "output": { "filename": "lote" } }
```

**OCR:** reconoce el texto de las páginas escaneadas en tu equipo, con Tesseract compilado a WebAssembly y los modelos de español e inglés, y agrega una capa de texto invisible: el PDF se ve igual, pero su texto se puede buscar, copiar y tachar (un `redact` después de `ocr` encuentra el texto del escaneo y borra también los píxeles). Solo lee las páginas sin texto, salvo con `force`. En Node lee las imágenes de la página directamente (JPEG y Flate, incluidos escaneos de 1 bit); la web dibuja cada página, así que también lee CCITT, JBIG2 y JPEG 2000. El OCR puede equivocarse: revisa cifras y nombres importantes. · On-device OCR (Tesseract as WebAssembly, Spanish and English) that adds an invisible text layer to scanned pages.

**Formularios · Forms:** `inspect()` (y `pdf_inspect` en el MCP, `hilvana form` en la CLI) devuelve `form.fields`: nombre, tipo (`text`, `checkbox`, `radio`, `dropdown`, `list`, `signature`), páginas, opciones, si es obligatorio, si es de solo lectura, límite de caracteres y si ya tiene valor. **Nunca devuelve los valores**: el agente ve la estructura del formulario, no lo que ya dice. `fillForm` llena los campos por nombre. `plan` revisa cada valor contra el formulario real antes de tocar nada: campos inexistentes, de solo lectura o de firma; tipos equivocados; opciones que el formulario no ofrece (se aceptan sin mayúsculas ni tildes: «medellin» encuentra «Medellín»); texto más largo que el límite y saltos de línea en campos de una línea. También avisa si se reemplaza un valor que ya estaba (`FORM_OVERWRITES`) o si quedan obligatorios vacíos. Con `flatten`, el formulario se funde con la página y deja de ser editable; como quita los campos, pide confirmación. Los formularios XFA (Adobe LiveCycle) se llenan en su versión estándar y la XFA se quita, con aviso. La receta debe recibir un solo documento: unir varios quita sus campos (`FORM_ONE_DOCUMENT`). Un texto vacío (`""`) o una lista vacía (`[]`) vacía un campo que ya tenía valor (0.29.18). Cada campo se dibuja con una sola fuente: Helvetica para el español, o `hilvana-text` (Noto Sans con latín extendido, vietnamita, griego y cirílico juntos, 0.29.18), así que «Žofie Dvořáková» o un campo con latín y griego funcionan; caracteres que ninguna fuente incluida tiene (árabe, chino) fallan con `UNSUPPORTED_CHARACTERS`, nombrándolos. El agente integrado de la web todavía no propone este paso (no está medido en su arnés). · `inspect()` lists form fields (name, type, pages, options, required, read-only, limit, whether filled) and never their values. `fillForm` fills fields by name; every value is checked against the real form when planning. `flatten` makes the form part of the page and needs confirmation.

```json
{ "version": 1, "steps": [{ "op": "fillForm", "values": { "nombre": "Ana Gómez", "ciudad": "Medellín", "acepta": true, "dias": ["Lunes", "Martes"] } }] }
```

**Tachar · Redact:** elimina del archivo lo que hay bajo cada coincidencia o área, no solo lo tapa: las letras (también el texto invisible de un OCR), los píxeles de las imágenes (con su transparencia), las formas que quedan dentro del área, las anotaciones y campos de formulario que la tocan, las miniaturas y las etiquetas de accesibilidad. Luego dibuja recuadros negros y **lee el resultado para comprobar** que no queda texto dentro de ninguna zona; si queda, hace una pasada estricta (quita la línea de texto completa que toca la zona) y, si aun así queda, falla con `REDACTION_INCOMPLETE` en vez de entregar un archivo que filtra. Las áreas van en puntos desde la esquina inferior izquierda. Los píxeles se borran en imágenes JPEG y sin pérdida (Flate, LZW, RunLength), también envueltas en filtros de texto como ASCII85, que es como ReportLab y muchos escáneres guardan una página; el resto de la imagen se conserva. Las imágenes en formatos que no se pueden editar (JPEG 2000, JBIG2, CCITT, JPEG CMYK) se quitan completas **del archivo**, no solo de la vista. La comprobación final también revisa la estructura: la página no puede seguir alcanzando, ni dibujada ni en sus recursos o formularios, ninguna imagen original que tocara una zona; si la alcanza, falla con `REDACTION_INCOMPLETE`. Las coincidencias de texto llevan un poco de margen arriba y abajo, para que en un escaneo no asomen las puntas de las letras. Las páginas escaneadas sin capa de texto no tienen qué buscar: dibuja áreas. Es destructivo (pide confirmación). · Removes what lies under each match or area from the file — glyphs (OCR layers too), image pixels (and their alpha), shapes inside the area, annotations, thumbnails and accessibility tags — then checks the result by reading it back, with a stricter pass if needed; it fails rather than return a leaking file.

```json
{ "version": 1, "steps": [{ "op": "redact", "terms": ["123 456 789"], "patterns": ["email"], "areas": [{ "page": 1, "x": 400, "y": 60, "width": 150, "height": 50 }] }] }
```

**Proteger · Protect:** cifra el resultado con AES-256. Con `password`, solo se abre con ella; sin ella, solo restringe el uso (imprimir, copiar, modificar), algo que los lectores respetan pero no garantiza privacidad. Necesita una contraseña o al menos una restricción (`NOTHING_TO_PROTECT`). La receta que se muestra o comparte debe pasar por `redactRecipe()`, que reemplaza la contraseña. · Encrypts the result with AES-256: `password` is needed to open it; without one, only usage restrictions apply. Use `redactRecipe()` before showing or sharing a recipe.

**Firma digital · signDigital:** firma con un certificado `.p12`/`.pfx` que se da como entrada; su contraseña va en `InputFile.password` de esa entrada, nunca en la receta (en la CLI, `HILVANA_CERT_PASSWORD` o se pide al ejecutar). `plan` abre el certificado y devuelve `signer` (nombre, emisor, vigencia), y avisa si es autofirmado o está vencido. Firma PAdES B-B (ETSI.CAdES.detached) con la hora del equipo, sin servidor de sellado de tiempo. Una receta que solo tiene `signDigital` sobre un único PDF firma ese archivo tal cual: las firmas que ya tenía siguen válidas, y entonces no se escribe la línea visible. Cualquier otra receta firma el documento nuevo. · Signs with a `.p12`/`.pfx` input whose password travels in that input, never in the recipe. A recipe with only `signDigital` on one PDF signs it as is, so existing signatures stay valid.

**Secretos y agentes · Secrets and agents:** el servidor MCP rechaza `signDigital` y `protect` con `password` (código `SECRET_NOT_ALLOWED`), porque el secreto pasaría por el modelo de IA. `protect` solo con restricciones sí se permite. · The MCP server refuses `signDigital` and `protect` with a `password`.

```json
{ "version": 1, "steps": [{ "op": "merge" }, { "op": "signDigital", "certificate": "mi-certificado.p12", "reason": "Apruebo" }] }
```

**Por lote · Batches:** la misma receta a cada documento por separado ("numera y sella cada factura"). Los documentos son las entradas PDF y Word; las demás (la imagen de una firma) se comparten. La receta no puede nombrar documentos (`BATCH_NAMED_FILES`) ni crear un PDF desde imágenes (`BATCH_FROM_IMAGES`). Si un documento falla, los demás siguen y se informa cuál. En la CLI: `hilvana run receta.json *.pdf --each -o carpeta`. En el MCP: `each: true` en `recipe_plan` y `recipe_run`, con `output` como carpeta. En código: `planBatch()` y `runBatch()`. · The same recipe on each document separately; other inputs are shared; a failing document does not stop the others.

**Recetas guardadas · Saved recipes:** en la web, cualquier resultado ofrece **Guardar receta**; *Mis recetas* las aplica a otros archivos, uno por uno o todos juntos, y las importa y exporta como `.json`. Se guardan solo en ese navegador, sin los nombres de los archivos con que se hicieron. Las que necesitan un certificado o una contraseña nunca se guardan. · In the web app, any result can be saved as a recipe (only in that browser, never with secrets) and reused from *My recipes*.

**Rangos de páginas · Page ranges** (1-based): `"1-3,5"`, `"last"`, `"last-1"`, `"4-last"`, `"odd"`, `"even"`, `"all"`.

**Anclas · Anchors:** `top-left`, `top-center`, `top-right`, `center`, `bottom-left`, `bottom-center`, `bottom-right`.

**Páginas en blanco y escaneos torcidos · Blank pages and slanted scans:** `removeBlank` mira cada página en el dispositivo: una página sin texto visible, dibujos ni imágenes está en blanco; un escaneo está en blanco si casi no tiene tinta, sin contar el 6 % de los bordes (números de página, agujeros de perforadora), el polvo ni la transparencia del reverso. La capa de texto invisible del OCR no cuenta. Una página oscura, o un escaneo que no se pudo leer, nunca se quita. Si el paso va justo después de la fuente, `plan` dice ya qué páginas se quitarán (en `warnings` y en `blankPages`); si va después de otros pasos, lo dice al ejecutarse. `deskew` mide la inclinación de cada página que es un solo escaneo (de 0,1° hasta `maxAngle`) y la gira sin tocar la imagen; las páginas con texto o dibujos encima, giradas 90° o al revés, se dejan como están (usa `rotate`), y las esquinas que salgan de la página se recortan. El agente integrado aún no propone estos pasos. · `removeBlank` drops empty pages and scans with almost no ink (margins, dust and show-through ignored; OCR text layers don't count; unreadable scans stay); `plan` lists them when the step follows the source. `deskew` straightens single-scan pages losslessly; sideways or upside-down pages are left for `rotate`.

## Ciclo de vida · Lifecycle

1. **plan**: valida el esquema, los nombres y tipos de archivo, y simula el número de páginas tras cada paso para detectar rangos que no existirán. No modifica nada. · Validates schema, file names and kinds, and simulates page counts after each step. Changes nothing.
2. **confirm**: si hay pasos destructivos, se requiere confirmación explícita. · Destructive steps require explicit confirmation.
3. **run**: ejecuta localmente y escribe un archivo nuevo (o uno por parte con `split`). · Runs locally and writes a new file (one per part with `split`).
4. **verify**: comprueba cada objetivo y explica el resultado (✓/✗). Un objetivo no cumplido no se oculta. · Checks each goal and explains the outcome. Unmet goals are reported, never hidden.
