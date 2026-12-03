# PDF → Word

Hilvana convierte un PDF en un documento de Word (`.docx`) editable **en tu equipo**: en el navegador, la CLI o el MCP. El archivo no sale de tu equipo.

Hilvana turns a PDF into an editable Word document (`.docx`) **on your machine**: in the browser, the CLI or the MCP server. The file never leaves it.

```bash
hilvana to-word informe.pdf                 # → informe.docx
hilvana to-word informe.pdf --pages 1-3 -o resumen.docx
```

En la web: «PDF a Word», en Convertir. En el MCP: herramienta `pdf_to_word`, que devuelve solo conteos (párrafos, tablas, imágenes), nunca el texto.

## Qué reconstruye · What it rebuilds

| Elemento | Cómo |
|---|---|
| Párrafos | Las líneas se unen cuando siguen al mismo tamaño y estilo, con interlineado normal y la anterior llega al margen derecho (o ambas van centradas). Las palabras cortadas con guion al final de línea se vuelven a unir. Alineación izquierda, centrada, derecha o justificada. |
| Títulos | Estilos `Título 1` a `Título 3` según el tamaño frente al cuerpo del texto (1,55×, 1,25×, o una línea en negrita algo mayor), para que el panel de navegación de Word funcione. |
| Listas | Viñetas, números y letras (`•`, `1.`, `a)`, `iv.`) con sangría francesa. |
| Tablas con bordes | Se leen las líneas dibujadas: celdas combinadas, bordes por celda y sombreado. |
| Tablas sin bordes | Tres o más líneas seguidas con tres o más columnas alineadas pasan a una tabla sin bordes. |
| Imágenes | En su posición y tamaño; las fotos grandes en JPEG, el resto en PNG. |
| Texto | Fuente (Carlito → Calibri, Arimo → Arial, Tinos → Times New Roman…), tamaño, negrita, cursiva y color. |
| Página | Tamaño, márgenes y un salto de página por cada página del PDF. |

## Límites · Limits

- **Escaneos:** una página sin texto sale como imagen. Pásala antes por OCR («Reconocer texto (OCR)» o `hilvana ocr`) para editarla.
- **Columnas de periódico, cuadros de texto y formas** no se reconstruyen: el texto sale en el orden de lectura de la página.
- **Encabezados y pies de página** salen como texto normal en cada página, no como encabezado de Word.
- Las imágenes de más de 40 megapíxeles se omiten, y una página dañada sale en blanco (el informe lo dice).

## Verificación · Verification

- Pruebas unitarias con PDF sintéticos (`packages/core/test/toword.test.ts`) y de punta a punta en la web (`packages/web/e2e/toword.spec.ts`).
- Barrido de fallos sobre el corpus de pdf.js (1 089 archivos): ninguno se cae; los cifrados y dañados devuelven `PASSWORD_REQUIRED` o `INVALID_PDF`.
- Ida y vuelta con 60 documentos del corpus de Apache POI (Word → PDF con Hilvana → Word), revisados lado a lado con LibreOffice.
