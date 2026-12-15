import type { RepairReport } from '@hilvana/core';
import type { Step } from './schema.js';

export type Lang = 'es' | 'en';

type Dict = Record<string, string>;

const messages: Record<Lang, Dict> = {
  es: {
    // core error codes
    EMPTY_DOCUMENT: 'El documento no tiene páginas.',
    INVALID_RANGE: 'El rango de páginas "{expr}" no es válido.',
    PAGE_OUT_OF_RANGE: 'La página {page} no existe; el documento tiene {pageCount}.',
    NO_INPUTS: 'No hay archivos de entrada.',
    ENCRYPTED: 'Este PDF usa una protección que Hilvana no puede abrir (por ejemplo, con certificado). Ábrelo en tu lector de PDF y guárdalo o imprímelo como PDF sin protección.',
    PASSWORD_REQUIRED: 'Este PDF necesita una contraseña para abrirse.',
    WRONG_PASSWORD: 'La contraseña no abre este PDF.',
    UNLOCKED_PERMISSIONS: '"{name}" tenía restricciones de uso (por ejemplo, no permitir cambios). El resultado se guarda sin ellas: hazlo solo con documentos que tengas derecho a modificar.',
    UNLOCKED_PASSWORD: '"{name}" se abrió con su contraseña. El resultado se guarda sin contraseña.',
    INVALID_PDF: 'El archivo no es un PDF válido.',
    UNSUPPORTED_IMAGE: 'La imagen debe ser PNG o JPEG.',
    WOULD_REMOVE_ALL_PAGES: 'La operación eliminaría todas las páginas.',
    INVALID_ARGUMENT: 'Hay un parámetro inválido.',
    UNSUPPORTED_CHARACTERS: 'No se generó el archivo: Hilvana no tiene una fuente para estos caracteres del texto: {chars}. Quítalos o cámbialos para continuar.',
    // recipe codes
    SCHEMA: 'La receta no cumple el formato: {issues}',
    UNKNOWN_INPUT: 'La receta usa "{name}", pero no hay un archivo con ese nombre.',
    NOT_AN_IMAGE: '"{name}" debe ser una imagen PNG o JPEG.',
    HEIC_NOT_SUPPORTED: 'Es una foto HEIC (iPhone). La web de Hilvana la convierte en tu navegador; aquí, compártela antes como JPEG.',
    NOT_A_PDF: '"{name}" debe ser un PDF o un documento de Word (.docx).',
    NOT_DOCX: '"{name}" no es un documento de Word (.docx).',
    ENCRYPTED_DOCX: '"{name}" está protegido con contraseña; ábrelo en Word y guárdalo sin contraseña.',
    DOCX_TOO_LARGE: '"{name}" se expande a un tamaño excesivo al abrirlo; no se procesó para proteger tu equipo.',
    CORRUPT_DOCX: '"{name}" está dañado o no se puede leer.',
    'step.convertWord': 'Convertir {file} de Word a PDF',
    'step.mergeAllDocs': 'Unir todos los documentos (PDF y Word) en el orden recibido',
    'word.TEXTBOX_SKIPPED': 'se omitieron cuadros de texto',
    'word.TEXTBOX_INLINED': 'el texto de los cuadros de texto se puso después del párrafo que los ancla',
    'word.FLOATING_IMAGE_INLINED': 'las imágenes flotantes se ubicaron en línea con el texto',
    'word.UNSUPPORTED_IMAGE_FORMAT': 'se omitieron imágenes en un formato no compatible (EMF/WMF/SVG)',
    'word.LEGACY_SHAPE_SKIPPED': 'se omitieron formas antiguas (VML)',
    'word.NOTES_SKIPPED': 'se omitieron las notas al pie',
    'word.FIRST_PAGE_HEADER_IGNORED': 'se usó el encabezado general también en la primera página',
    'word.PAGE_FIELD_IN_BODY': 'un número de página dentro del texto quedó vacío',
    'word.CONTENT_TALLER_THAN_PAGE': 'hay contenido más alto que la página',
    'word.someChars': 'algunos símbolos o emojis',
    'word.MISSING_GLYPHS': 'estos caracteres no están en las fuentes incluidas y se reemplazaron por "?": {chars}',
    'word.MISSING_GLYPHS_DETAIL': '{count} caracteres distintos ({scripts}) no están en las fuentes incluidas y se reemplazaron por "?". Revisa el PDF antes de usarlo. Por ejemplo: {chars}{more}',
    'word.more': ' y {count} más',
    'script.greek': 'griego', 'script.cyrillic': 'cirílico', 'script.hebrew': 'hebreo', 'script.arabic': 'árabe',
    'script.cjk': 'chino o japonés', 'script.korean': 'coreano', 'script.thai': 'tailandés', 'script.indic': 'alfabetos de la India',
    'script.emoji': 'emojis', 'script.other': 'otros símbolos',
    'word.COLUMNS_IGNORED': 'las columnas que cambian dentro de una misma página se pusieron en una sola',
    'word.INTERNAL_LINKS_SKIPPED': 'los enlaces a un marcador que el documento no tiene quedaron como texto sin enlace',
    'word.LINK_SCHEME_SKIPPED': 'los enlaces que no son web ni correo (por ejemplo, a archivos) quedaron como texto sin enlace',
    NO_PDF_INPUTS: 'La receta necesita al menos un PDF de entrada.',
    UNLOCK_ONE_PDF: 'Quitar la protección funciona con un solo PDF a la vez.',
    NOT_PROTECTED: '"{name}" no tiene contraseña ni restricciones: el resultado es el mismo documento.',
    SOURCE_NOT_FIRST: 'El paso {index} crea un documento nuevo; solo puede ir de primero.',
    SIGNED_INPUT: '"{name}" está firmado digitalmente. El resultado es un archivo nuevo y no conserva esa firma. Si la página muestra una leyenda de firma escrita por otra herramienta o por una versión anterior de Hilvana (como «Firmado digitalmente por…»), la copia la seguirá mostrando aunque ya no sea una firma: guarda y comparte el original firmado.',
    SPLIT_NOT_LAST: 'El paso {index} divide el documento en varios archivos; solo puede ir de último.',
    CONFIRMATION_REQUIRED: 'La receta tiene pasos que eliminan contenido o información ({steps}). Confírmala para ejecutarla.',
    INVALID_CERTIFICATE: 'El certificado no se puede leer. Debe ser un archivo .p12 o .pfx con la clave privada.',
    WRONG_CERTIFICATE_PASSWORD: 'La contraseña no abre el certificado.',
    CERTIFICATE_EXPIRED: 'El certificado venció el {to}. Firma con un certificado vigente.',
    CERTIFICATE_NOT_YET_VALID: 'El certificado solo es válido desde el {from}.',
    NOT_A_CERTIFICATE: '"{name}" debe ser un certificado .p12 o .pfx.',
    CERTIFICATE_PASSWORD_REQUIRED: 'Escribe la contraseña del certificado "{name}".',
    NOTHING_TO_PROTECT: 'El paso {index} no protege nada: pon una contraseña o quita algún permiso.',
    FINAL_NOT_LAST: 'El paso {index} produce el archivo final; solo puede ir de último.',
    SELF_SIGNED_CERTIFICATE: 'El certificado de "{name}" es autofirmado: la firma es íntegra, pero los lectores de PDF no la reconocerán como de una entidad de confianza.',
    SIGNATURES_KEPT: '"{name}" ya tiene firmas; se agrega una nueva sin modificar el documento, así las anteriores siguen válidas y no se escribe la línea visible.',
    MISSING_PAGES: '"{name}" está dañado: declara {count} página(s) más de las que se pudieron leer. El resultado tendrá solo las páginas legibles.',
    DAMAGED_CONTENT: '"{name}": las páginas {pages} están dañadas y salen en blanco. «Reparar PDF» dice qué se perdió.',
    BATCH_NAMED_FILES: 'Para aplicar la receta a cada archivo, el paso {index} no puede nombrar archivos: quita "files".',
    BATCH_FROM_IMAGES: 'El paso {index} crea un PDF con imágenes; esa receta no se puede aplicar archivo por archivo.',
    'batch.done': '{ok} de {total} archivos procesados.',
    PROTECTION_KEPT: '"{name}" está protegido y firmado: se firma tal cual, así que conserva su protección y sus firmas siguen válidas.',
    'step.protectPassword': 'Proteger con contraseña (AES-256)',
    'step.protectRestrict': 'Restringir el uso: {list}',
    'step.protectBoth': 'Proteger con contraseña (AES-256) y restringir el uso: {list}',
    'step.signDigital': 'Firmar digitalmente con el certificado "{certificate}"',
    'restrict.print': 'sin imprimir',
    'restrict.copy': 'sin copiar',
    'restrict.modify': 'sin modificar',
    'visible.signed': 'Firmado digitalmente por {name} · {date}',
    'note.signed': 'Firmado por {name} (emitido por {issuer}; válido hasta {to}).',
    'note.signedInvisible': 'La firma no tiene marca visible: se ve en el panel de firmas del lector de PDF.',
    'note.protected': 'Para abrir el resultado se necesita la contraseña. Si la olvidas, no hay forma de recuperarla.',
    NOTHING_TO_REDACT: 'El paso {index} no dice qué tachar: agrega textos, tipos de datos o áreas.',
    REDACTION_UNSUPPORTED: 'Este PDF tiene contenido que Hilvana todavía no puede tachar con seguridad, así que no se entregó un archivo: un tachado sin comprobar podría dejar el texto debajo. Puede funcionar volver a guardarlo con «Imprimir → Guardar como PDF» del navegador y tacharlo de nuevo.',
    REDACTION_INCOMPLETE: 'No se pudo comprobar que lo tachado desapareciera del archivo (páginas {pages}), así que no se entregó el resultado. Puede funcionar volver a guardarlo con «Imprimir → Guardar como PDF» del navegador y tacharlo de nuevo.',
    'step.redact': 'Tachar de verdad: {what}',
    'redact.terms': '{count} textos',
    'redact.term': '1 texto',
    'redact.areas': '{count} áreas',
    'redact.area': '1 área',
    'redact.email': 'correos',
    'redact.card': 'números de tarjeta',
    'redact.number': 'números de cuenta o identificación',
    'redact.phone': 'teléfonos',
    'note.redact': 'Tachado: {matches} coincidencias y {areas} áreas dibujadas, en las páginas {pages}. Lo que había debajo se eliminó del archivo.',
    'note.redactChecked': 'Verificado: al leer el resultado, ya no hay texto dentro de las zonas tachadas.',
    'note.redactImagesPainted': 'En {count} imágenes (un escaneo, por ejemplo) se borraron los píxeles bajo las zonas y la imagen original ya no está en el archivo; el resto de cada imagen se conserva.',
    'note.redactNothing': 'No se encontró nada que tachar; el documento quedó igual.',
    'note.redactImagesRemoved': '{count} imágenes en un formato que no se puede editar se quitaron completas del archivo.',
    'note.redactStructure': 'Se quitaron las etiquetas de accesibilidad, porque podían repetir el texto tachado.',
    'step.ocr': 'Reconocer el texto de las páginas escaneadas (OCR en {language})',
    'step.ocrForce': 'Reconocer el texto de todas las páginas (OCR en {language})',
    'lang.spa': 'español',
    'lang.eng': 'inglés',
    'note.ocr': 'OCR: páginas {pages}, {words} palabras, confianza media {confidence} %. Ahora el texto se puede buscar, copiar y tachar.',
    'note.ocrCheck': 'El OCR puede equivocarse: revisa las cifras y los nombres importantes.',
    'note.ocrNone': 'Todas las páginas ya tenían texto; no hizo falta OCR.',
    'note.ocrUnreadable': 'Las páginas {pages} son escaneos en un formato que aquí no se puede leer; en la web sí se pueden.',
    // describe
    'step.merge': 'Unir {files}',
    'step.unlock': 'Quitar la contraseña y las restricciones del PDF, sin cambiar nada más',
    'step.mergeAll': 'Unir todos los PDF en el orden recibido',
    'step.fromImages': 'Crear un PDF con las imágenes {files}',
    'step.fromImagesAll': 'Crear un PDF con todas las imágenes',
    'step.select': 'Conservar solo {pages}',
    'step.remove': 'Eliminar {pages}',
    'step.rotate': 'Girar {angle}° {pages}',
    'step.stampText': 'Escribir "{text}" en {pages}',
    'step.sign': 'Firmar con "{image}" en {pages}',
    'step.watermark': 'Agregar la marca de agua "{text}"',
    'step.numberPages': 'Numerar las páginas',
    'step.stripMetadata': 'Borrar los metadatos (autor, título, herramientas)',
    'step.setMetadata': 'Cambiar los metadatos del documento',
    'step.optimize': 'Optimizar la estructura del archivo',
    'step.compress': 'Comprimir (nivel {level})',
    'step.compressTarget': 'Comprimir hasta {target} como máximo',
    'step.splitEach': 'Dividir en un archivo por página',
    'step.splitRanges': 'Dividir en {count} archivos: {ranges}',
    'level.lossless': 'sin pérdida',
    'level.balanced': 'equilibrado',
    'level.strong': 'fuerte',
    'level.max': 'máximo',
    'level.none': 'sin cambios',
    'note.compress': 'Compresión: {before} → {after} (nivel {level}; {images} imágenes optimizadas)',
    'note.compressNone': 'La compresión no logró reducir el archivo; se dejó igual.',
    'note.compressBarely': 'El archivo casi no se redujo: no tenía imágenes que se pudieran achicar a este nivel. El texto y los gráficos vectoriales no se tocan.',
    'note.compressImagesKept': 'Imágenes que quedaron como estaban: {count}. Son pequeñas, ya están a la resolución del nivel o usan un formato que aquí no se recomprime (JPEG 2000, JBIG2 o CCITT).',
    'note.targetMissed': 'No se alcanzó {target}: lo más pequeño posible sin rasterizar el texto fue {after}.',
    'goal.maxBytes': 'Pesa como máximo {expected}',
    'goal.pageCount': 'Tiene exactamente {expected} páginas',
    'goal.maxPages': 'Tiene como máximo {expected} páginas',
    'goal.noMetadata': 'No contiene metadatos identificables',
    destructive: '(borra contenido o información; requiere confirmación)',
    'pages.all': 'todas las páginas',
    'pages.last': 'la última página',
    'pages.one': 'la página {p}',
    // Forms
    'step.fillForm': 'Llenar el formulario ({n}: {fields})',
    'step.fillFormFlatten': 'Llenar el formulario ({n}: {fields}) y aplanarlo para que no se pueda editar',
    'form.fields1': '1 campo',
    'form.fieldsN': '{count} campos',
    'note.formFilled': 'Se llenaron {count} campos del formulario.',
    'note.formFilled1': 'Se llenó 1 campo del formulario.',
    'note.formFlattened1': 'Se llenó 1 campo y el formulario quedó aplanado: ya no se puede editar.',
    'note.formFlattened': 'Se llenaron {count} campos y el formulario quedó aplanado: ya no se puede editar.',
    'note.formXfaRemoved': 'El formulario traía además una versión XFA (de Adobe LiveCycle); se llenó la versión estándar y se quitó la XFA.',
    FORM_ONE_DOCUMENT: 'Para llenar un formulario, la receta debe recibir un solo documento: al unir varios se pierden los campos.',
    FORM_NO_FIELDS: '"{name}" no tiene campos de formulario para llenar.',
    FORM_UNKNOWN_FIELD: 'El formulario no tiene un campo {field}. Campos: {fields}.',
    FORM_SIGNATURE_FIELD: 'El campo {field} es para firma digital: se firma con el paso signDigital, no se llena.',
    FORM_READ_ONLY: 'El campo {field} es de solo lectura.',
    FORM_VALUE_TYPE: 'El valor para {field} no es del tipo correcto (se espera {expected}).',
    FORM_TOO_LONG: 'El valor para {field} supera los {max} caracteres que admite el campo.',
    FORM_NOT_MULTILINE: 'El campo {field} es de una sola línea: el valor no puede tener saltos de línea.',
    FORM_ONE_OPTION: 'El campo {field} admite una sola opción.',
    FORM_UNKNOWN_OPTION: 'El campo {field} no ofrece la opción "{value}". Opciones: {options}.',
    FORM_OVERWRITES: 'Estos campos ya tenían un valor y se reemplazará en el resultado: {fields}.',
    FILENAME_PATTERN: 'El nombre de salida usa partes que Hilvana no conoce: {tokens}. Se pueden usar {name}, {date} (o {date:YYYY-MM}), {n} (o {n:3}), {pages}, {part}, {title} y {field:campo}.',
    CROP_MODE: 'Para recortar, indica márgenes mayores que cero o recorta automáticamente los bordes en blanco (una de las dos cosas).',
    CROP_TOO_SMALL: 'La página {page} quedaría demasiado pequeña con esos márgenes (menos de 1,27 cm por lado).',
    OCR_ASSETS_UNAVAILABLE: 'Conéctate a internet para descargar el idioma elegido. Después podrás usarlo sin conexión.',
    WORD_FONTS_UNAVAILABLE: 'Para convertir Word sin conexión, antes hay que descargar sus fuentes una vez. Conéctate a internet: se volverá a intentar solo. Después funcionará sin conexión.',
    CROP_HIDES: 'Recortar oculta lo que queda fuera, pero no lo borra del archivo. Para borrar contenido de verdad, usa «Tachar».',
    BLANK_PAGES: 'Se quitarán las páginas {list}: están en blanco.',
    BLANK_PAGES1: 'Se quitará la página {list}: está en blanco.',
    BLANK_PAGES_NONE: 'No hay páginas en blanco: el documento quedará igual.',
    BLANK_PAGES_UNMEASURED: 'Páginas {list}: no se pudo leer su imagen, así que se quedan.',
    BLANK_PAGES_LATER: 'Las páginas en blanco se buscarán al aplicar este paso; el resultado dirá cuáles se quitaron.',
    'step.cropAuto': 'Recortar los bordes en blanco en {pages}',
    'step.cropMargins': 'Recortar {margins} en {pages}',
    'side.top': 'arriba', 'side.right': 'a la derecha', 'side.bottom': 'abajo', 'side.left': 'a la izquierda',
    'step.flatten': 'Aplanar formularios y anotaciones para que no se puedan editar',
    'step.flattenForms': 'Aplanar el formulario para que no se pueda editar',
    'step.flattenAnnotations': 'Aplanar las anotaciones para que no se puedan editar',
    'step.sanitize': 'Sanear: quitar {what}',
    'sanitize.what.javascript': 'scripts y acciones automáticas', 'sanitize.what.attachments': 'archivos adjuntos', 'sanitize.what.links': 'enlaces externos',
    'sanitize.javascript': '{count} scripts o acciones automáticas', 'sanitize.attachments': '{count} archivos adjuntos', 'sanitize.links': '{count} enlaces externos',
    'note.crop': 'Se recortaron las páginas {list}.',
    'note.cropNothing': 'Ninguna página cambió: no había nada que recortar.',
    'step.removeBlank': 'Quitar las páginas en blanco',
    'step.removeBlankIn': 'Quitar las páginas en blanco ({pages})',
    'step.deskew': 'Enderezar las páginas escaneadas torcidas',
    'step.deskewIn': 'Enderezar las páginas escaneadas torcidas ({pages})',
    'note.blankRemoved': 'Se quitaron las páginas en blanco {list}.',
    'note.blankRemoved1': 'Se quitó la página en blanco {list}.',
    'note.blankNone': 'No había páginas en blanco.',
    'note.blankUnmeasured': 'Páginas {list}: no se pudo leer su imagen, así que se quedaron.',
    'note.deskew': 'Se enderezaron {list}.',
    'note.deskewPage': 'la página {page} ({degrees}°)',
    'note.deskewNothing': 'Ninguna página estaba torcida.',
    'note.deskewNoScans': 'No había páginas escaneadas que enderezar: solo se enderezan páginas que son una imagen escaneada.',
    'note.deskewSkipped': 'Páginas {list}: no son solo un escaneo (tienen texto o dibujos encima) y quedaron como estaban.',
    'note.deskewUnmeasured': 'Páginas {list}: no se pudo medir su inclinación y quedaron como estaban.',
    'note.cropBlank': 'Páginas {list}: están en blanco y quedaron como estaban.',
    'note.cropUnmeasured': 'Páginas {list}: no se pudo medir su contenido (parecen dañadas) y quedaron como estaban.',
    'note.flatten': 'Se aplanaron {fields} campos y {annotations} anotaciones: se ven igual, pero ya no se pueden editar.',
    'note.flattenNothing': 'No había campos ni anotaciones que aplanar.',
    'note.linksRemoved': 'Enlaces internos quitados porque su página no está en el resultado: {count}. Los demás van a su página en la nueva posición.',
    'note.bookmarksRemoved': 'Marcadores quitados porque su página no está en el resultado: {count}.',
    'note.flattenKeptNotes': '{count} notas adhesivas o adjuntos quedaron igual: su contenido solo se ve al abrirlos, y aplanarlos lo perdería.',
    'note.flattenKeptNoAppearance': '{count} anotaciones quedaron igual y se pueden seguir editando: no traen su propia apariencia, así que Hilvana no puede dibujarlas tal como las ves.',
    'note.unchanged': 'No se generó una copia, porque no había nada que cambiar.',
    'note.sanitize': 'Se quitaron {what}.',
    'step.repair': 'Reparar el PDF dañado y seguir con una copia limpia',
    REPAIR_ONE_PDF: 'Reparar funciona con un solo PDF a la vez.',
    UNREPAIRABLE: 'No se pudo recuperar ninguna página de este PDF: está demasiado dañado.',
    DAMAGED_PDF: '"{name}" está dañado y no se abre. «Reparar PDF» puede recuperar sus páginas.',
    'repair.none': '"{name}" no tenía nada que reparar: se usa tal como está.',
    'repair.done': 'Se reparó "{name}" ({what}). Quedan {pages} página(s).',
    'repair.lost': '"{name}": faltan {count} de sus {declared} página(s); no se encontraron en el archivo.',
    'repair.blank': '"{name}": el contenido de la(s) página(s) {pages} se perdió; quedan en blanco.',
    'repair.partial': '"{name}": de la(s) página(s) {pages} solo se recuperó una parte; revísalas.',
    'repair.added': '"{name}": {count} página(s) que estaban fuera del índice del documento se añadieron al final; puede que su orden no sea el original.',
    'repair.size': '"{name}": la(s) página(s) {pages} perdieron su tamaño; se les dio el de las demás páginas.',
    'repair.streams': '"{name}": {count} imagen(es), fuente(s) u otros elementos internos estaban dañados; se conservó lo que se pudo leer.',
    'problem.header': 'datos extraños antes del inicio',
    'problem.xref': 'tabla de referencias rota',
    'problem.trailer': 'faltaba el cierre del archivo',
    'problem.truncated': 'archivo cortado',
    'problem.objects': 'objetos ilegibles',
    'problem.streams': 'contenido comprimido dañado',
    'problem.missingObjects': 'referencias a partes que faltan',
    'problem.catalog': 'faltaba el catálogo del documento',
    'problem.pageTree': 'índice de páginas roto',
    'note.sanitizeNothing': 'El archivo no tenía scripts, adjuntos ni enlaces externos.',
    'note.extract': 'Se extrajeron {count} imágenes.',
    'note.extract1': 'Se extrajo 1 imagen.',
    'note.extractSmall': '{count} imágenes muy pequeñas (líneas, puntos) se dejaron fuera; usa --min-size para incluirlas.',
    'note.extractUnreadable': '{count} imágenes no se pudieron leer.',
    'note.extractSmallWeb': '{count} imágenes muy pequeñas (líneas, puntos) se dejaron fuera.',
    'note.toWord': 'Documento de Word con {paragraphs} párrafos, {tables} tablas y {images} imágenes. Revisa el diseño: las tablas sin bordes y los textos en columnas pueden quedar distintos.',
    'note.toWordScanned': 'Las páginas {pages} son escaneos sin texto: salen como imagen. Pásalas antes por «Reconocer texto (OCR)» para poder editarlas.',
    'note.toWordScannedWeb': 'Las páginas {pages} son escaneos sin texto: salen como imagen. Usa «Reconocer texto y volver a convertir» para poder editarlas.',
    'note.toWordStillScanned': 'En las páginas {pages} no se reconoció texto: siguen saliendo como imagen.',
    'note.toWordUnreadable': 'Las páginas {pages} están dañadas y salen en blanco.',
    'note.toExcel': 'Libro de Excel listo. Hojas: {sheets} · tablas: {tables} · cifras convertidas en números: {numbers}. Revisa las tablas sin bordes y las celdas combinadas: pueden quedar distintas.',
    'note.toExcelDecimal': 'Leí las cifras con «{mark}» como separador decimal, como en {example}.',
    'note.toExcelNoTables': 'No encontré tablas: cada línea de texto va en una fila.',
    'note.toExcelTablesOnlyEmpty': 'No se encontraron tablas. Activa «Incluir el texto fuera de las tablas» para convertir el texto disponible.',
    'note.toExcelHeaders': 'Encabezados repetidos que quité, de tablas que siguen de una página a otra: {count}.',
    'note.toExcelScanned': 'Las páginas {pages} son escaneos sin texto y quedan fuera. Pásalas antes por «Reconocer texto (OCR)».',
    'note.toExcelScannedWeb': 'Las páginas {pages} son escaneos sin texto y quedan fuera. Usa «Reconocer texto y volver a convertir».',
    'note.toExcelStillScanned': 'En las páginas {pages} no se reconoció texto: siguen fuera.',
    'note.toExcelUnreadable': 'Las páginas {pages} están dañadas y quedan fuera.',
    'note.extractNone': 'Este PDF no tiene imágenes que extraer en esas páginas. Si es un escaneo hecho de texto, usa «PDF a imágenes».',
    FORM_XFA: 'El formulario tiene una versión XFA (de Adobe LiveCycle). Se llena la versión estándar y la XFA se quita del resultado.',
    FORM_REQUIRED_EMPTY: 'Campos obligatorios que quedarán vacíos: {fields}.',
    FORM_MIXED_SCRIPTS: 'Cada campo se dibuja con una sola fuente, y ninguna de las incluidas tiene a la vez todos sus caracteres. Faltan: {chars}. Separa los alfabetos en campos distintos.',
    // Amazon KDP
    'step.kdpPrepare': 'Preparar el interior para KDP ({book}): tamaño de corte, márgenes, número par de páginas, sin anotaciones, marcadores ni metadatos',
    'step.kdpColoring': 'Armar el interior de un libro para colorear para KDP ({book}) con las imágenes {files}: {sides}, dentro de los márgenes',
    'step.kdpColoringAll': 'Armar el interior de un libro para colorear para KDP ({book}) con todas las imágenes: {sides}, dentro de los márgenes',
    'kdp.sides.single': 'cada dibujo en una página derecha con el reverso en blanco',
    'kdp.sides.double': 'un dibujo en cada página',
    'note.kdpColoring': '{count} dibujos en {pages} páginas, ajustados a los márgenes de KDP (medianil {inside}", exteriores {outside}").',
    'note.kdpColoring1': 'Un dibujo en {pages} páginas, ajustado a los márgenes de KDP (medianil {inside}", exteriores {outside}").',
    'goal.kdp': 'Cumple los requisitos de KDP para {book}',
    'goal.kdpOk': 'Cumple los requisitos de KDP para {book}',
    'kdp.book': '{binding} {trim}" {bleed}',
    'kdp.binding.paperback': 'tapa blanda',
    'kdp.binding.hardcover': 'tapa dura',
    'kdp.withBleed': 'con sangrado',
    'kdp.noBleed': 'sin sangrado',
    'kdp.ink.black-white': 'tinta negra en papel blanco',
    'kdp.ink.black-cream': 'tinta negra en papel crema',
    'kdp.ink.black-groundwood': 'tinta negra en papel de pulpa mecánica',
    'kdp.ink.standard-color': 'color estándar',
    'kdp.ink.premium-color': 'color premium',
    KDP_UNSUPPORTED: 'KDP no imprime {binding} de {trim}" con {ink}.',
    KDP_TRIM_UNSUPPORTED: 'El tamaño de corte "{trim}" no es válido para KDP.',
    'kdp.KDP_TRIM_UNSUPPORTED': 'KDP no ofrece {binding} en {trim}".',
    'kdp.KDP_INK_UNSUPPORTED': 'KDP no ofrece {binding} de {trim}" con esa tinta y papel ({ink}).',
    'kdp.KDP_PAGE_SIZE': 'Páginas {list}: el tamaño debe ser {width} × {height}". Se ajustan con {fix}.',
    'kdp.KDP_PAGE_ROTATED': 'Páginas {list}: están giradas; KDP necesita las páginas derechas. Gíralas antes de preparar el libro.',
    'kdp.KDP_PAGE_COUNT_LOW': 'Tiene {count} páginas y KDP pide al menos {min}. Se pueden completar con páginas en blanco: {pad}.',
    'kdp.KDP_PAGE_COUNT_HIGH': 'Tiene {count} páginas y KDP admite como máximo {max} para este formato.',
    'kdp.KDP_PAGE_COUNT_ODD': 'Tiene {count} páginas: KDP agrega una en blanco al final para que sean pares.',
    'kdp.KDP_TRAILING_BLANK_PAGES': 'El PDF termina con {count} páginas en blanco seguidas; KDP permite hasta {max}. Agrega dibujos o contenido antes de subirlo.',
    'kdp.KDP_MARGINS': 'Páginas {list}: hay contenido fuera de los márgenes (medianil {inside}", exteriores {outside}"). Sin sangrado, se ajusta con {fix}.',
    'kdp.KDP_FONTS_NOT_EMBEDDED': 'Páginas {list}: fuentes sin incrustar ({fonts}). Expórtalo de nuevo con las fuentes incrustadas.',
    'kdp.KDP_FONTS_DECLARED': 'Páginas {list}: declaran una fuente sin incrustar ({fonts}) con la que no escriben nada; todo el texto visible usa fuentes incrustadas. Si la revisión de KDP la señala, exporta de nuevo con todas las fuentes incrustadas.',
    'kdp.KDP_FONTS_DECLARED_ONLY': 'Páginas {list}: además declaran una fuente sin incrustar ({fonts}) con la que no escriben nada. Al exportar de nuevo, incrusta todas las fuentes.',
    'kdp.KDP_LOW_RESOLUTION': 'Páginas {list}: imágenes por debajo de {min} DPI (la más baja, {dpi} DPI). Usa imágenes de mayor resolución.',
    'kdp.KDP_TRANSPARENCY': 'Páginas {list}: usan transparencias. KDP recomienda aplanarlas al exportar.',
    'kdp.KDP_ENCRYPTED': 'El archivo está protegido; KDP no acepta archivos bloqueados.',
    'kdp.KDP_ANNOTATIONS': 'Páginas {list}: tienen anotaciones o comentarios. Se quitan con {fix}.',
    'kdp.KDP_BOOKMARKS': 'Tiene marcadores; KDP pide quitarlos. Se quitan con {fix}.',
    'kdp.KDP_METADATA': 'Tiene metadatos; KDP pide no incluirlos. Se quitan con {fix}.',
    'kdp.KDP_UNMEASURED': 'Páginas {list}: no se pudo medir su contenido (el archivo parece dañado), así que sus márgenes y la resolución de sus imágenes no se revisaron. Mira esas páginas en la vista previa de KDP.',
    'kdp.KDP_BROWSER_HEADERS': 'Páginas {list}: parece impreso desde el navegador con encabezados y pies (fecha, dirección web o «n/N» en los bordes). Saldrían impresos en el libro y aquí no se pueden quitar: imprime de nuevo con «Encabezados y pies de página» desactivado.',
    'kdp.hint.fix': 'el paso kdpPrepare (o --fix en la CLI)',
    'kdp.hint.pad': 'padToMinimum en kdpPrepare (o --fix --pad en la CLI)',
    'kdp.removed.annotations': '{count} anotaciones',
    'kdp.removed.bookmarks': 'los marcadores',
    'kdp.removed.metadata': 'los metadatos',
    'note.kdpResized': '{count} páginas se ajustaron al tamaño de corte de {trim}", sin deformarlas.',
    'note.kdpScaled': 'Páginas {list}: el contenido se redujo para quedar dentro de los márgenes (hasta {percent} %). Revísalas.',
    'note.kdpMoved': 'Páginas {list}: el contenido se movió, sin cambiar su tamaño, para quedar dentro de los márgenes.',
    'note.kdpAdded': 'Se agregaron {count} páginas en blanco al final.',
    'note.kdpAdded1': 'Se agregó una página en blanco al final.',
    'note.kdpRemoved': 'Se quitaron {what}.',
    'list.and': ' y ',
    'pages.many': 'las páginas {p}',
  },
  en: {
    EMPTY_DOCUMENT: 'The document has no pages.',
    INVALID_RANGE: 'The page range "{expr}" is not valid.',
    PAGE_OUT_OF_RANGE: 'Page {page} does not exist; the document has {pageCount}.',
    NO_INPUTS: 'There are no input files.',
    ENCRYPTED: 'This PDF uses a protection Hilvana cannot open (for example, a certificate). Open it in your PDF reader and save or print it as an unprotected PDF.',
    PASSWORD_REQUIRED: 'This PDF needs a password to open.',
    WRONG_PASSWORD: 'The password does not open this PDF.',
    UNLOCKED_PERMISSIONS: '"{name}" had usage restrictions (for example, no changes allowed). The result is saved without them: only do this with documents you have the right to modify.',
    UNLOCKED_PASSWORD: '"{name}" was opened with its password. The result is saved without a password.',
    INVALID_PDF: 'The file is not a valid PDF.',
    UNSUPPORTED_IMAGE: 'The image must be PNG or JPEG.',
    WOULD_REMOVE_ALL_PAGES: 'The operation would remove every page.',
    INVALID_ARGUMENT: 'A parameter is invalid.',
    UNSUPPORTED_CHARACTERS: 'No file was made: Hilvana has no font for these characters in the text: {chars}. Remove or replace them to continue.',
    SCHEMA: 'The recipe does not match the format: {issues}',
    UNKNOWN_INPUT: 'The recipe uses "{name}", but there is no file with that name.',
    NOT_AN_IMAGE: '"{name}" must be a PNG or JPEG image.',
    HEIC_NOT_SUPPORTED: 'This is a HEIC photo (iPhone). Hilvana on the web converts it in your browser; here, share it as JPEG first.',
    NOT_A_PDF: '"{name}" must be a PDF or a Word document (.docx).',
    NOT_DOCX: '"{name}" is not a Word document (.docx).',
    ENCRYPTED_DOCX: '"{name}" is password protected; open it in Word and save it without a password.',
    DOCX_TOO_LARGE: '"{name}" expands to an excessive size when opened; it was not processed, to protect your device.',
    CORRUPT_DOCX: '"{name}" is damaged or cannot be read.',
    'step.convertWord': 'Convert {file} from Word to PDF',
    'step.mergeAllDocs': 'Merge every document (PDF and Word) in the order received',
    'word.TEXTBOX_SKIPPED': 'text boxes were skipped',
    'word.TEXTBOX_INLINED': 'text box text was placed after the paragraph that anchors it',
    'word.FLOATING_IMAGE_INLINED': 'floating images were placed inline with the text',
    'word.UNSUPPORTED_IMAGE_FORMAT': 'images in an unsupported format (EMF/WMF/SVG) were skipped',
    'word.LEGACY_SHAPE_SKIPPED': 'legacy (VML) shapes were skipped',
    'word.NOTES_SKIPPED': 'footnotes were skipped',
    'word.FIRST_PAGE_HEADER_IGNORED': 'the default header was also used on the first page',
    'word.PAGE_FIELD_IN_BODY': 'a page number inside the body was left empty',
    'word.CONTENT_TALLER_THAN_PAGE': 'some content is taller than the page',
    'word.someChars': 'some symbols or emoji',
    'word.MISSING_GLYPHS': 'these characters are not in the bundled fonts and were replaced with "?": {chars}',
    'word.MISSING_GLYPHS_DETAIL': '{count} different characters ({scripts}) are not in the bundled fonts and were replaced with "?". Check the PDF before using it. For example: {chars}{more}',
    'word.more': ' and {count} more',
    'script.greek': 'Greek', 'script.cyrillic': 'Cyrillic', 'script.hebrew': 'Hebrew', 'script.arabic': 'Arabic',
    'script.cjk': 'Chinese or Japanese', 'script.korean': 'Korean', 'script.thai': 'Thai', 'script.indic': 'Indian scripts',
    'script.emoji': 'emoji', 'script.other': 'other symbols',
    'word.COLUMNS_IGNORED': 'columns that change within a page were set in a single column',
    'word.INTERNAL_LINKS_SKIPPED': 'links to a bookmark the document does not have became plain text',
    'word.LINK_SCHEME_SKIPPED': 'links that are not web or e-mail addresses (to files, say) became plain text',
    NO_PDF_INPUTS: 'The recipe needs at least one PDF input.',
    UNLOCK_ONE_PDF: 'Removing protection works on one PDF at a time.',
    NOT_PROTECTED: '"{name}" has no password or restrictions: the result is the same document.',
    SOURCE_NOT_FIRST: 'Step {index} creates a new document; it can only come first.',
    SIGNED_INPUT: '"{name}" is digitally signed. The result is a new file and does not keep that signature. If the page shows a signature line written by another tool or an earlier version of Hilvana (such as "Digitally signed by…"), the copy will still show it although it is no longer a signature: keep and share the signed original.',
    SPLIT_NOT_LAST: 'Step {index} splits the document into several files; it can only come last.',
    CONFIRMATION_REQUIRED: 'The recipe has steps that remove content or information ({steps}). Confirm it to run it.',
    INVALID_CERTIFICATE: 'The certificate cannot be read. It must be a .p12 or .pfx file with the private key.',
    WRONG_CERTIFICATE_PASSWORD: 'The password does not open the certificate.',
    CERTIFICATE_EXPIRED: 'The certificate expired on {to}. Sign with a valid certificate.',
    CERTIFICATE_NOT_YET_VALID: 'The certificate is only valid from {from}.',
    NOT_A_CERTIFICATE: '"{name}" must be a .p12 or .pfx certificate.',
    CERTIFICATE_PASSWORD_REQUIRED: 'Type the password for the certificate "{name}".',
    NOTHING_TO_PROTECT: 'Step {index} protects nothing: set a password or remove a permission.',
    FINAL_NOT_LAST: 'Step {index} produces the final file; it can only come last.',
    SELF_SIGNED_CERTIFICATE: 'The certificate in "{name}" is self-signed: the signature is intact, but PDF readers will not recognize it as from a trusted authority.',
    SIGNATURES_KEPT: '"{name}" already has signatures; a new one is added without changing the document, so the earlier ones stay valid and no visible line is written.',
    MISSING_PAGES: '"{name}" is damaged: it declares {count} more page(s) than could be read. The result will have only the readable pages.',
    DAMAGED_CONTENT: '"{name}": pages {pages} are damaged and come out blank. “Repair PDF” says what was lost.',
    BATCH_NAMED_FILES: 'To apply the recipe to each file, step {index} cannot name files: remove "files".',
    BATCH_FROM_IMAGES: 'Step {index} builds a PDF from images; that recipe cannot be applied file by file.',
    'batch.done': '{ok} of {total} files processed.',
    PROTECTION_KEPT: '"{name}" is protected and signed: it is signed as it is, so it keeps its protection and its signatures stay valid.',
    'step.protectPassword': 'Protect with a password (AES-256)',
    'step.protectRestrict': 'Restrict use: {list}',
    'step.protectBoth': 'Protect with a password (AES-256) and restrict use: {list}',
    'step.signDigital': 'Sign digitally with the certificate "{certificate}"',
    'restrict.print': 'no printing',
    'restrict.copy': 'no copying',
    'restrict.modify': 'no changes',
    'visible.signed': 'Digitally signed by {name} · {date}',
    'note.signed': 'Signed by {name} (issued by {issuer}; valid until {to}).',
    'note.signedInvisible': 'The signature has no visible mark: it shows in the PDF reader\'s signature panel.',
    'note.protected': 'Opening the result needs the password. If you forget it, there is no way to recover it.',
    NOTHING_TO_REDACT: 'Step {index} does not say what to redact: add text, kinds of data or areas.',
    REDACTION_UNSUPPORTED: 'This PDF has content Hilvana cannot redact safely yet, so no file was produced: an unchecked redaction could leave the text underneath. Saving it again with the browser\'s "Print → Save as PDF" and redacting that copy may work.',
    REDACTION_INCOMPLETE: 'Could not confirm that what was redacted is gone from the file (pages {pages}), so no result was produced. Saving it again with the browser\'s "Print → Save as PDF" and redacting that copy may work.',
    'step.redact': 'Redact for real: {what}',
    'redact.terms': '{count} texts',
    'redact.term': '1 text',
    'redact.areas': '{count} areas',
    'redact.area': '1 area',
    'redact.email': 'email addresses',
    'redact.card': 'card numbers',
    'redact.number': 'account or ID numbers',
    'redact.phone': 'phone numbers',
    'note.redact': 'Redacted: {matches} matches and {areas} drawn areas, on pages {pages}. What was underneath was removed from the file.',
    'note.redactChecked': 'Checked: reading the result back, there is no text left inside the redacted areas.',
    'note.redactImagesPainted': 'In {count} images (a scan, say) the pixels under the areas were erased and the original image is no longer in the file; the rest of each image is kept.',
    'note.redactNothing': 'Nothing to redact was found; the document is unchanged.',
    'note.redactImagesRemoved': '{count} images in a format that cannot be edited were removed from the file whole.',
    'note.redactStructure': 'The accessibility tags were removed, since they could repeat the redacted text.',
    'step.ocr': 'Recognize the text of scanned pages (OCR in {language})',
    'step.ocrForce': 'Recognize the text of every page (OCR in {language})',
    'lang.spa': 'Spanish',
    'lang.eng': 'English',
    'note.ocr': 'OCR: pages {pages}, {words} words, mean confidence {confidence} %. The text can now be searched, copied and redacted.',
    'note.ocrCheck': 'OCR can make mistakes: check important figures and names.',
    'note.ocrNone': 'Every page already had text; no OCR was needed.',
    'note.ocrUnreadable': 'Pages {list} are scans in a format that cannot be read here; the web app can read them.',
    'step.merge': 'Merge {files}',
    'step.unlock': 'Remove the password and restrictions from the PDF, changing nothing else',
    'step.mergeAll': 'Merge every PDF in the order received',
    'step.fromImages': 'Build a PDF from the images {files}',
    'step.fromImagesAll': 'Build a PDF from every image',
    'step.select': 'Keep only {pages}',
    'step.remove': 'Remove {pages}',
    'step.rotate': 'Rotate {pages} by {angle}°',
    'step.stampText': 'Write "{text}" on {pages}',
    'step.sign': 'Sign with "{image}" on {pages}',
    'step.watermark': 'Add the watermark "{text}"',
    'step.numberPages': 'Number the pages',
    'step.stripMetadata': 'Remove metadata (author, title, tools)',
    'step.setMetadata': 'Change the document metadata',
    'step.optimize': 'Optimize the file structure',
    'step.compress': 'Compress ({level} level)',
    'step.compressTarget': 'Compress to at most {target}',
    'step.splitEach': 'Split into one file per page',
    'step.splitRanges': 'Split into {count} files: {ranges}',
    'level.lossless': 'lossless',
    'level.balanced': 'balanced',
    'level.strong': 'strong',
    'level.max': 'maximum',
    'level.none': 'unchanged',
    'note.compress': 'Compression: {before} → {after} ({level} level; {images} images optimized)',
    'note.compressNone': 'Compression could not make the file smaller; it was left as is.',
    'note.compressBarely': 'The file barely got smaller: it had no images that could be reduced at this level. Text and vector graphics are never touched.',
    'note.compressImagesKept': 'Images left as they were: {count}. They are small, already at the level\'s resolution, or in a format not recompressed here (JPEG 2000, JBIG2 or CCITT).',
    'note.targetMissed': '{target} was not reached: the smallest possible without rasterizing text was {after}.',
    'goal.maxBytes': 'Is at most {expected}',
    'goal.pageCount': 'Has exactly {expected} pages',
    'goal.maxPages': 'Has at most {expected} pages',
    'goal.noMetadata': 'Contains no identifying metadata',
    destructive: '(removes content or information; needs confirmation)',
    'pages.all': 'all pages',
    'pages.last': 'the last page',
    'pages.one': 'page {p}',
    // Forms
    'step.fillForm': 'Fill in the form ({n}: {fields})',
    'step.fillFormFlatten': 'Fill in the form ({n}: {fields}) and flatten it so it can no longer be edited',
    'form.fields1': '1 field',
    'form.fieldsN': '{count} fields',
    'note.formFilled': 'Filled in {count} form fields.',
    'note.formFilled1': 'Filled in 1 form field.',
    'note.formFlattened1': 'Filled in 1 field and flattened the form: it can no longer be edited.',
    'note.formFlattened': 'Filled in {count} fields and flattened the form: it can no longer be edited.',
    'note.formXfaRemoved': 'The form also carried an XFA version (from Adobe LiveCycle); the standard version was filled and the XFA part removed.',
    FORM_ONE_DOCUMENT: 'To fill in a form, the recipe must take one document: joining several drops their fields.',
    FORM_NO_FIELDS: '"{name}" has no form fields to fill in.',
    FORM_UNKNOWN_FIELD: 'The form has no field {field}. Fields: {fields}.',
    FORM_SIGNATURE_FIELD: 'Field {field} is for a digital signature: sign it with the signDigital step instead.',
    FORM_READ_ONLY: 'Field {field} is read-only.',
    FORM_VALUE_TYPE: 'The value for {field} has the wrong type ({expected} expected).',
    FORM_TOO_LONG: 'The value for {field} is longer than the {max} characters the field allows.',
    FORM_NOT_MULTILINE: 'Field {field} is a single line: the value cannot contain line breaks.',
    FORM_ONE_OPTION: 'Field {field} takes one option only.',
    FORM_UNKNOWN_OPTION: 'Field {field} does not offer "{value}". Options: {options}.',
    FORM_OVERWRITES: 'These fields already had a value, which the result replaces: {fields}.',
    FILENAME_PATTERN: 'The output name uses parts Hilvana does not know: {tokens}. You can use {name}, {date} (or {date:YYYY-MM}), {n} (or {n:3}), {pages}, {part}, {title} and {field:name}.',
    CROP_MODE: 'To crop, give margins above zero or trim the blank borders automatically (one or the other).',
    CROP_TOO_SMALL: 'Page {page} would be too small with those margins (under half an inch a side).',
    OCR_ASSETS_UNAVAILABLE: 'Connect to the internet to download the chosen language. After that you can use it offline.',
    WORD_FONTS_UNAVAILABLE: 'To convert Word offline, its fonts must be downloaded once first. Connect to the internet: it will try again by itself. After that it works offline.',
    CROP_HIDES: 'Cropping hides what falls outside, but does not delete it from the file. To really delete content, use "Redact".',
    BLANK_PAGES: 'Pages {list} will be removed: they are blank.',
    BLANK_PAGES1: 'Page {list} will be removed: it is blank.',
    BLANK_PAGES_NONE: 'There are no blank pages: the document will stay the same.',
    BLANK_PAGES_UNMEASURED: 'Pages {list}: their image could not be read, so they stay.',
    BLANK_PAGES_LATER: 'Blank pages are looked for when this step runs; the result says which ones were removed.',
    'step.cropAuto': 'Trim blank borders on {pages}',
    'step.cropMargins': 'Crop {margins} on {pages}',
    'side.top': 'from the top', 'side.right': 'from the right', 'side.bottom': 'from the bottom', 'side.left': 'from the left',
    'step.flatten': 'Flatten forms and annotations so they can no longer be edited',
    'step.flattenForms': 'Flatten the form so it can no longer be edited',
    'step.flattenAnnotations': 'Flatten the annotations so they can no longer be edited',
    'step.sanitize': 'Sanitize: remove {what}',
    'sanitize.what.javascript': 'scripts and automatic actions', 'sanitize.what.attachments': 'attached files', 'sanitize.what.links': 'external links',
    'sanitize.javascript': '{count} scripts or automatic actions', 'sanitize.attachments': '{count} attached files', 'sanitize.links': '{count} external links',
    'note.crop': 'Cropped pages {list}.',
    'note.cropNothing': 'No page changed: there was nothing to crop.',
    'step.removeBlank': 'Remove the blank pages',
    'step.removeBlankIn': 'Remove the blank pages ({pages})',
    'step.deskew': 'Straighten the slanted scanned pages',
    'step.deskewIn': 'Straighten the slanted scanned pages ({pages})',
    'note.blankRemoved': 'Removed blank pages {list}.',
    'note.blankRemoved1': 'Removed blank page {list}.',
    'note.blankNone': 'There were no blank pages.',
    'note.blankUnmeasured': 'Pages {list}: their image could not be read, so they stayed.',
    'note.deskew': 'Straightened {list}.',
    'note.deskewPage': 'page {page} ({degrees}°)',
    'note.deskewNothing': 'No page was slanted.',
    'note.deskewNoScans': 'There were no scanned pages to straighten: only pages that are a scanned image are straightened.',
    'note.deskewSkipped': 'Pages {list}: they are not just a scan (they have text or drawings on top) and were left as they were.',
    'note.deskewUnmeasured': 'Pages {list}: their slant could not be measured and they were left as they were.',
    'note.cropBlank': 'Pages {list}: they are blank and were left as they were.',
    'note.cropUnmeasured': 'Pages {list}: their content could not be measured (they look damaged) and they were left as they were.',
    'note.flatten': 'Flattened {fields} fields and {annotations} annotations: they look the same but can no longer be edited.',
    'note.flattenNothing': 'There were no fields or annotations to flatten.',
    'note.linksRemoved': 'Internal links removed because their page is not in the result: {count}. The others go to their page in its new position.',
    'note.bookmarksRemoved': 'Bookmarks removed because their page is not in the result: {count}.',
    'note.flattenKeptNotes': '{count} sticky notes or attachments were left as they were: their content only shows when opened, and flattening would lose it.',
    'note.flattenKeptNoAppearance': '{count} annotations were left as they were and can still be edited: they carry no appearance of their own, so Hilvana cannot draw them as you see them.',
    'note.unchanged': 'No copy was made, because there was nothing to change.',
    'note.sanitize': 'Removed {what}.',
    'step.repair': 'Repair the damaged PDF and continue with a clean copy',
    REPAIR_ONE_PDF: 'Repairing works on one PDF at a time.',
    UNREPAIRABLE: 'Not a single page of this PDF could be recovered: it is too damaged.',
    DAMAGED_PDF: '"{name}" is damaged and does not open. “Repair PDF” can recover its pages.',
    'repair.none': '"{name}" had nothing to repair: it is used as it is.',
    'repair.done': 'Repaired "{name}" ({what}). It has {pages} page(s).',
    'repair.lost': '"{name}": {count} of its {declared} page(s) are missing; they could not be found in the file.',
    'repair.blank': '"{name}": the content of page(s) {pages} was lost; they come out blank.',
    'repair.partial': '"{name}": only part of page(s) {pages} could be recovered; check them.',
    'repair.added': '"{name}": {count} page(s) that were outside the document\'s page index were added at the end; their order may not be the original one.',
    'repair.size': '"{name}": page(s) {pages} lost their size; they were given the size of the other pages.',
    'repair.streams': '"{name}": {count} image(s), font(s) or other internal parts were damaged; what could be read was kept.',
    'problem.header': 'junk before the start',
    'problem.xref': 'broken cross-reference table',
    'problem.trailer': 'missing end of file',
    'problem.truncated': 'file cut short',
    'problem.objects': 'unreadable objects',
    'problem.streams': 'damaged compressed content',
    'problem.missingObjects': 'references to missing parts',
    'problem.catalog': 'missing document catalog',
    'problem.pageTree': 'broken page index',
    'note.sanitizeNothing': 'The file had no scripts, attachments or external links.',
    'note.extract': 'Extracted {count} images.',
    'note.extract1': 'Extracted 1 image.',
    'note.extractSmall': '{count} very small images (lines, dots) were left out; use --min-size to include them.',
    'note.extractUnreadable': '{count} images could not be read.',
    'note.extractSmallWeb': '{count} very small images (lines, dots) were left out.',
    'note.toWord': 'Word document with {paragraphs} paragraphs, {tables} tables and {images} pictures. Check the layout: tables without borders and text in columns may come out different.',
    'note.toWordScanned': 'Pages {pages} are scans with no text: they come out as a picture. Run "Recognize text (OCR)" first to edit them.',
    'note.toWordScannedWeb': 'Pages {pages} are scans with no text: they come out as a picture. Use "Recognize text and convert again" to edit them.',
    'note.toWordStillScanned': 'No text was recognized on pages {pages}: they still come out as a picture.',
    'note.toWordUnreadable': 'Pages {pages} are damaged and come out blank.',
    'note.toExcel': 'Excel workbook ready. Sheets: {sheets} · tables: {tables} · figures turned into numbers: {numbers}. Check tables without borders and merged cells: they may come out different.',
    'note.toExcelDecimal': 'Figures were read with "{mark}" as the decimal mark, as in {example}.',
    'note.toExcelNoTables': 'No tables were found: each line of text goes in a row.',
    'note.toExcelTablesOnlyEmpty': 'No tables were found. Turn on “Include the text outside tables” to convert any available text.',
    'note.toExcelHeaders': 'Repeated headers left out, of tables that run from one page to the next: {count}.',
    'note.toExcelScanned': 'Pages {pages} are scans with no text and are left out. Run "Recognize text (OCR)" first.',
    'note.toExcelScannedWeb': 'Pages {pages} are scans with no text and are left out. Use "Recognize text and convert again".',
    'note.toExcelStillScanned': 'No text was recognized on pages {pages}: they are still left out.',
    'note.toExcelUnreadable': 'Pages {pages} are damaged and are left out.',
    'note.extractNone': 'This PDF has no images to extract on those pages. For a page made of text, use "PDF to images".',
    FORM_XFA: 'The form has an XFA version (from Adobe LiveCycle). The standard version is filled, and the XFA part is removed from the result.',
    FORM_REQUIRED_EMPTY: 'Required fields that will stay empty: {fields}.',
    FORM_MIXED_SCRIPTS: 'Each field is drawn with one font, and none of the bundled ones has all of its characters. Missing: {chars}. Put each alphabet in its own field.',
    // Amazon KDP
    'step.kdpPrepare': 'Prepare the KDP interior ({book}): trim size, margins, even page count, no annotations, bookmarks or metadata',
    'step.kdpColoring': 'Build a KDP coloring book interior ({book}) from the images {files}: {sides}, inside the margins',
    'step.kdpColoringAll': 'Build a KDP coloring book interior ({book}) from every image: {sides}, inside the margins',
    'kdp.sides.single': 'each drawing on a right-hand page with a blank back',
    'kdp.sides.double': 'one drawing on every page',
    'note.kdpColoring': '{count} drawings on {pages} pages, fitted to KDP\'s margins (gutter {inside}", outside {outside}").',
    'note.kdpColoring1': 'One drawing on {pages} pages, fitted to KDP\'s margins (gutter {inside}", outside {outside}").',
    'goal.kdp': 'Meets KDP requirements for {book}',
    'goal.kdpOk': 'Meets KDP requirements for {book}',
    'kdp.book': '{trim}" {binding}, {bleed}',
    'kdp.binding.paperback': 'paperback',
    'kdp.binding.hardcover': 'hardcover',
    'kdp.withBleed': 'with bleed',
    'kdp.noBleed': 'no bleed',
    'kdp.ink.black-white': 'black ink on white paper',
    'kdp.ink.black-cream': 'black ink on cream paper',
    'kdp.ink.black-groundwood': 'black ink on groundwood paper',
    'kdp.ink.standard-color': 'standard color',
    'kdp.ink.premium-color': 'premium color',
    KDP_UNSUPPORTED: 'KDP does not print {trim}" {binding} books with {ink}.',
    KDP_TRIM_UNSUPPORTED: 'The trim size "{trim}" is not valid for KDP.',
    'kdp.KDP_TRIM_UNSUPPORTED': 'KDP does not offer {binding} books in {trim}".',
    'kdp.KDP_INK_UNSUPPORTED': 'KDP does not offer {trim}" {binding} books with that ink and paper ({ink}).',
    'kdp.KDP_PAGE_SIZE': 'Pages {list}: the page size must be {width} × {height}". They are fitted with {fix}.',
    'kdp.KDP_PAGE_ROTATED': 'Pages {list}: they are rotated; KDP needs upright pages. Turn them before preparing the book.',
    'kdp.KDP_PAGE_COUNT_LOW': 'It has {count} pages and KDP needs at least {min}. Blank pages can be added with {pad}.',
    'kdp.KDP_PAGE_COUNT_HIGH': 'It has {count} pages and KDP allows at most {max} for this format.',
    'kdp.KDP_PAGE_COUNT_ODD': 'It has {count} pages: KDP adds a blank one at the end to make them even.',
    'kdp.KDP_TRAILING_BLANK_PAGES': 'The PDF ends with {count} consecutive blank pages; KDP allows up to {max}. Add drawings or content before uploading.',
    'kdp.KDP_MARGINS': 'Pages {list}: content crosses the margins (gutter {inside}", outside {outside}"). Without bleed, it is fitted with {fix}.',
    'kdp.KDP_FONTS_NOT_EMBEDDED': 'Pages {list}: fonts not embedded ({fonts}). Export it again with fonts embedded.',
    'kdp.KDP_FONTS_DECLARED': 'Pages {list}: they declare a font that is not embedded ({fonts}) but write nothing with it; all visible text uses embedded fonts. If KDP\'s review flags it, export again with all fonts embedded.',
    'kdp.KDP_FONTS_DECLARED_ONLY': 'Pages {list}: they also declare a font that is not embedded ({fonts}) but write nothing with it. When exporting again, embed every font.',
    'kdp.KDP_LOW_RESOLUTION': 'Pages {list}: images below {min} DPI (lowest {dpi} DPI). Use higher-resolution images.',
    'kdp.KDP_TRANSPARENCY': 'Pages {list}: they use transparency. KDP recommends flattening it when exporting.',
    'kdp.KDP_ENCRYPTED': 'The file is protected; KDP does not accept locked files.',
    'kdp.KDP_ANNOTATIONS': 'Pages {list}: they have annotations or comments. They are removed with {fix}.',
    'kdp.KDP_BOOKMARKS': 'It has bookmarks; KDP asks to remove them. They are removed with {fix}.',
    'kdp.KDP_METADATA': 'It has metadata; KDP asks to leave it out. It is removed with {fix}.',
    'kdp.KDP_UNMEASURED': 'Pages {list}: their content could not be measured (the file looks damaged), so their margins and image resolution were not checked. Look at those pages in KDP\'s previewer.',
    'kdp.KDP_BROWSER_HEADERS': 'Pages {list}: it looks printed from a browser with headers and footers (a date, a web address or "n/N" at the edges). They would be printed in the book and cannot be removed here: print it again with "Headers and footers" turned off.',
    'kdp.hint.fix': 'the kdpPrepare step (or --fix in the CLI)',
    'kdp.hint.pad': 'padToMinimum in kdpPrepare (or --fix --pad in the CLI)',
    'kdp.removed.annotations': '{count} annotations',
    'kdp.removed.bookmarks': 'the bookmarks',
    'kdp.removed.metadata': 'the metadata',
    'note.kdpResized': '{count} pages were fitted to the {trim}" trim size, without distorting them.',
    'note.kdpScaled': 'Pages {list}: content was scaled down to stay inside the margins (down to {percent}%). Check them.',
    'note.kdpMoved': 'Pages {list}: content was moved, at the same size, to stay inside the margins.',
    'note.kdpAdded': '{count} blank pages were added at the end.',
    'note.kdpAdded1': 'A blank page was added at the end.',
    'note.kdpRemoved': 'Removed {what}.',
    'list.and': ' and ',
    'pages.many': 'pages {p}',
  },
};

export function t(lang: Lang, key: string, vars: Record<string, unknown> = {}): string {
  const template = messages[lang][key] ?? messages.en[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_, k: string) => (vars[k] === undefined ? `{${k}}` : String(vars[k])));
}

/** «Short label» for a form field when the form gives one, else its name in quotes. */
export function formFieldName(name: string, label?: string): string {
  if (!label) return `"${name}"`;
  const short = label.length <= 48 ? label : `${label.slice(0, 48).replace(/\s+\S*$/, '')}…`;
  return `«${short.replace(/[.:]$/, '')}»`;
}

/** "Fill in the form (3 fields: …)", naming the fields as `display` says. */
export function describeFillForm(step: { values: Record<string, unknown>; flatten?: boolean }, lang: Lang, display: (name: string) => string): string {
  const names = Object.keys(step.values);
  const fields = names.slice(0, 4).map(display).join(', ') + (names.length > 4 ? '…' : '');
  const n = t(lang, names.length === 1 ? 'form.fields1' : 'form.fieldsN', { count: names.length });
  return t(lang, step.flatten ? 'step.fillFormFlatten' : 'step.fillForm', { n, fields });
}

/**
 * A Word conversion warning. For characters printed as "?", it says how many, in which writing systems,
 * and shows a few, saying how many more there are (QA, 7 December 2026, EX-07).
 */
export function wordWarning(lang: Lang, code: string, missingChars?: string[], missing?: { count: number; scripts: string[] }): string {
  const shown = missing ? missingChars?.slice(0, 8) : missingChars;
  const chars = shown?.length ? shown.map((c) => `«${c}» (U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')})`).join(', ') : t(lang, 'word.someChars');
  if (code === 'MISSING_GLYPHS' && missing) {
    const scripts = missing.scripts.map((s) => t(lang, `script.${s}`)).join(', ');
    const rest = missing.count - (shown?.length ?? 0);
    return t(lang, 'word.MISSING_GLYPHS_DETAIL', { count: missing.count, scripts, chars, more: rest > 0 ? t(lang, 'word.more', { count: rest }) : '' });
  }
  return t(lang, `word.${code}`, { chars });
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

/** "tapa blanda 8.5x11" sin sangrado" / "8.5x11" paperback, no bleed". */
export function kdpBook(spec: { binding: string; trim: string; bleed?: boolean }, lang: Lang): string {
  return t(lang, 'kdp.book', { binding: t(lang, `kdp.binding.${spec.binding}`), trim: spec.trim.replace(/\s+/g, ''), bleed: t(lang, spec.bleed ? 'kdp.withBleed' : 'kdp.noBleed') });
}

/**
 * A page expression in words: "1,last" → "la página 1 y la última", "3-last" → "las páginas 3 a la
 * última", "last-1" → "la penúltima página". Expressions it doesn't recognize are shown as written.
 */
export function describePages(expr: string, lang: Lang): string {
  const es = lang === 'es';
  const tokens = expr.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const fromEnd = (k: number) => (es
    ? (k === 0 ? 'la última' : k === 1 ? 'la penúltima' : k === 2 ? 'la antepenúltima' : `la ${k + 1}.ª desde el final`)
    : (k === 0 ? 'the last' : k === 1 ? 'the second to last' : k === 2 ? 'the third to last' : `the ${ordinal(k + 1)} from the end`));
  const point = (x: string): { n?: number; words?: string } => {
    if (/^\d+$/.test(x)) return { n: Number(x) };
    if (x === 'last') return { words: fromEnd(0) };
    const m = /^last-(\d+)$/.exec(x);
    if (m) return { words: fromEnd(Number(m[1])) };
    return {};
  };
  type Item = { kind: 'num' | 'range' | 'word'; text: string };
  const items: Item[] = [];
  for (const tok of tokens) {
    if (tok === 'all') return t(lang, 'pages.all');
    if (tok === 'odd' || tok === 'even') { items.push({ kind: 'word', text: es ? (tok === 'odd' ? 'las impares' : 'las pares') : (tok === 'odd' ? 'the odd ones' : 'the even ones') }); continue; }
    const range = /^(\d+|last(?:-\d+)?)-(\d+|last(?:-\d+)?)$/.exec(tok);
    if (range && !/^last-\d+$/.test(tok)) {
      const end = (p: { n?: number; words?: string }) => p.words ?? String(p.n);
      items.push({ kind: 'range', text: `${end(point(range[1]!))} ${es ? 'a' : 'to'} ${end(point(range[2]!))}` });
      continue;
    }
    const p = point(tok);
    if (p.n !== undefined) items.push({ kind: 'num', text: String(p.n) });
    else if (p.words) items.push({ kind: 'word', text: p.words });
    else return t(lang, /^\d+$/.test(expr.trim()) ? 'pages.one' : 'pages.many', { p: expr.trim() });
  }
  const join = (list: string[]) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} ${es ? 'y' : 'and'} ${list[list.length - 1]}`);
  const text = join(items.map((i) => i.text));
  const nums = items.filter((i) => i.kind === 'num').length;
  const ranges = items.filter((i) => i.kind === 'range').length;
  // Only words: "la última página", "las páginas impares", "la penúltima y la última".
  if (!nums && !ranges) {
    if (items.length > 1) return text;
    const tok = tokens[0]!;
    if (tok === 'odd' || tok === 'even') return es ? `las páginas ${tok === 'odd' ? 'impares' : 'pares'}` : `${tok} pages`;
    return `${text} ${es ? 'página' : 'page'}`;
  }
  // One page number, maybe with words: "la página 1 y la última". Otherwise plural: "las páginas 3 a la última".
  const one = nums === 1 && !ranges;
  return `${es ? (one ? 'la página' : 'las páginas') : one ? 'page' : 'pages'} ${text}`;
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${s}`;
}

/** What repair() recovered and what it lost, in plain language: one line each. */
export function describeRepair(lang: Lang, name: string, report: RepairReport): string[] {
  if (!report.repaired) return [t(lang, 'repair.none', { name })];
  const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')}${t(lang, 'list.and')}${xs.at(-1)}` : xs[0] ?? '');
  const pages = (ns: number[]) => list(ns.map(String));
  const out = [t(lang, 'repair.done', { name, what: list(report.problems.map((p) => t(lang, `problem.${p}`))), pages: report.pages })];
  if (report.lostPages) out.push(t(lang, 'repair.lost', { name, count: report.lostPages, declared: report.declaredPages ?? report.pages + report.lostPages }));
  if (report.blankPages.length) out.push(t(lang, 'repair.blank', { name, pages: pages(report.blankPages) }));
  if (report.partialPages.length) out.push(t(lang, 'repair.partial', { name, pages: pages(report.partialPages) }));
  if (report.addedPages) out.push(t(lang, 'repair.added', { name, count: report.addedPages }));
  if (report.guessedSize.length) out.push(t(lang, 'repair.size', { name, pages: pages(report.guessedSize) }));
  const other = report.damagedStreams - report.partialPages.length;
  if (other > 0) out.push(t(lang, 'repair.streams', { name, count: other }));
  return out;
}

export function describeStep(step: Step, lang: Lang): string {
  const pages = (p: string | undefined, fallback: string) => describePages(p ?? fallback, lang);
  switch (step.op) {
    case 'merge': return step.files ? t(lang, 'step.merge', { files: step.files.join(', ') }) : t(lang, 'step.mergeAll');
    case 'unlock': return t(lang, 'step.unlock');
    case 'repair': return t(lang, 'step.repair');
    case 'fromImages': return step.files ? t(lang, 'step.fromImages', { files: step.files.join(', ') }) : t(lang, 'step.fromImagesAll');
    case 'select': return t(lang, 'step.select', { pages: pages(step.pages, 'all') });
    case 'remove': return t(lang, 'step.remove', { pages: pages(step.pages, 'all') });
    case 'rotate': return t(lang, 'step.rotate', { angle: step.angle, pages: pages(step.pages, 'all') });
    case 'stampText': return t(lang, 'step.stampText', { text: step.text, pages: pages(step.pages, 'all') });
    case 'sign': return t(lang, 'step.sign', { image: step.image, pages: pages(step.pages, 'last') });
    case 'watermark': return t(lang, 'step.watermark', { text: step.text });
    case 'numberPages': return t(lang, 'step.numberPages');
    case 'stripMetadata': return t(lang, 'step.stripMetadata');
    case 'setMetadata': return t(lang, 'step.setMetadata');
    case 'optimize': return t(lang, 'step.optimize');
    case 'compress':
      return step.targetBytes !== undefined
        ? t(lang, 'step.compressTarget', { target: formatBytes(step.targetBytes) })
        : t(lang, 'step.compress', { level: t(lang, `level.${step.level ?? 'balanced'}`) });
    case 'split':
      return step.ranges ? t(lang, 'step.splitRanges', { count: step.ranges.length, ranges: step.ranges.join('; ') }) : t(lang, 'step.splitEach');
    case 'protect': {
      const list = (['print', 'copy', 'modify'] as const)
        .filter((k) => step[`allow${k[0]!.toUpperCase()}${k.slice(1)}` as 'allowPrint' | 'allowCopy' | 'allowModify'] === false)
        .map((k) => t(lang, `restrict.${k}`)).join(', ');
      if (step.password && list) return t(lang, 'step.protectBoth', { list });
      return step.password ? t(lang, 'step.protectPassword') : t(lang, 'step.protectRestrict', { list });
    }
    case 'signDigital': return t(lang, 'step.signDigital', { certificate: step.certificate });
    case 'ocr': return t(lang, step.force ? 'step.ocrForce' : 'step.ocr', { language: t(lang, `lang.${step.language ?? 'spa'}`) });
    case 'kdpPrepare': return t(lang, 'step.kdpPrepare', { book: kdpBook(step, lang) });
    case 'kdpColoring': {
      const sides = t(lang, (step.singleSided ?? true) ? 'kdp.sides.single' : 'kdp.sides.double');
      return step.files ? t(lang, 'step.kdpColoring', { book: kdpBook(step, lang), files: step.files.join(', '), sides }) : t(lang, 'step.kdpColoringAll', { book: kdpBook(step, lang), sides });
    }
    case 'fillForm': return describeFillForm(step, lang, (name) => name);
    case 'removeBlank': return step.pages ? t(lang, 'step.removeBlankIn', { pages: pages(step.pages, 'all') }) : t(lang, 'step.removeBlank');
    case 'deskew': return step.pages ? t(lang, 'step.deskewIn', { pages: pages(step.pages, 'all') }) : t(lang, 'step.deskew');
    case 'crop': {
      const where = pages(step.pages, 'all');
      if (step.auto) return t(lang, 'step.cropAuto', { pages: where });
      const sides = (['top', 'right', 'bottom', 'left'] as const).filter((k) => (step.margins?.[k] ?? 0) > 0)
        .map((k) => `${step.margins![k]} mm ${t(lang, `side.${k}`)}`);
      return t(lang, 'step.cropMargins', { margins: sides.join(', '), pages: where });
    }
    case 'flatten': {
      const forms = step.forms !== false, annots = step.annotations !== false;
      return t(lang, forms && annots ? 'step.flatten' : forms ? 'step.flattenForms' : 'step.flattenAnnotations');
    }
    case 'sanitize': {
      const what = (['javascript', 'attachments', 'links'] as const).filter((k) => step[k] !== false).map((k) => t(lang, `sanitize.what.${k}`));
      return t(lang, 'step.sanitize', { what: what.length > 1 ? `${what.slice(0, -1).join(', ')}${t(lang, 'list.and')}${what.at(-1)}` : what[0] ?? '—' });
    }
    case 'redact': {
      const what: string[] = [];
      const nt = step.terms?.length ?? 0;
      if (nt) what.push(nt === 1 ? t(lang, 'redact.term') : t(lang, 'redact.terms', { count: nt }));
      for (const p of step.patterns ?? []) what.push(t(lang, `redact.${p}`));
      const na = step.areas?.length ?? 0;
      if (na) what.push(na === 1 ? t(lang, 'redact.area') : t(lang, 'redact.areas', { count: na }));
      return t(lang, 'step.redact', { what: what.join(', ') || '—' });
    }
  }
}

/** Today's date as YYYY-MM-DD in the user's local time zone. */
export function localDate(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
