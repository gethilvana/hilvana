# PDF → Excel

Hilvana convierte las tablas de un PDF en un libro de Excel (`.xlsx`) **en tu equipo**: en el navegador, la CLI o el MCP. El archivo no sale de tu equipo.

Hilvana turns the tables of a PDF into an Excel workbook (`.xlsx`) **on your machine**: in the browser, the CLI or the MCP server. The file never leaves it.

```bash
hilvana to-excel extracto.pdf                          # → extracto.xlsx, una hoja por página
hilvana to-excel extracto.pdf --sheets single          # todas las tablas en una sola hoja
hilvana to-excel factura.pdf --tables-only --pages 2   # solo las tablas de la página 2
hilvana to-excel report.pdf --decimal dot              # 1,234.56 en vez de 1.234,56
```

En la web: «PDF a Excel», en Convertir. En el MCP: herramienta `pdf_to_excel`, que devuelve solo conteos (hojas, tablas, filas, cifras), nunca el contenido.

## Qué hace · What it does

| Elemento | Cómo |
|---|---|
| Tablas con bordes | Se leen las líneas dibujadas, como en PDF a Word. Una celda que cruza una línea que falta se combina en Excel. |
| Tablas sin bordes | Tres o más líneas seguidas con tres o más columnas alineadas (también extractos con solo líneas horizontales o franjas de color). |
| Celdas de varias líneas | Quedan en una celda, con salto de línea. |
| Cifras | Pasan a números de verdad, con su formato: miles y decimales (`1.234,56` o `1,234.56`), moneda antes o después (`$`, `€`, `USD`), porcentajes, negativos con signo, entre paréntesis o con el menos al final. Los códigos con ceros a la izquierda y los números de más de 15 dígitos (cuentas, NIT, cédulas) se quedan como texto. |
| Separador decimal | Se decide para todo el documento a partir de las cifras que no dejan duda (`1.234,56`, `0,5`). Si todas son ambiguas (`1.200`), se toma el punto como separador de miles. Se puede fijar con `--decimal` en la CLI o con «Separador decimal» en la web. |
| Texto fuera de las tablas | Una línea por fila (las columnas separadas por espacios grandes van en celdas distintas). Se puede quitar con «Solo tablas» o `--tables-only`. En la web, si no se detecta ninguna tabla con el texto desactivado, no se ofrece un libro vacío y se indica cómo incluir el texto. |
| Hojas | Una por página («Página 1»…) o una sola hoja. En una sola hoja, solo se quita un encabezado repetido si las tablas son contiguas en páginas consecutivas, sin texto entre ellas, y ambas tienen señales de encabezado (por ejemplo, negrita o una columna de cifras debajo de una etiqueta). Si hay duda, se conserva la fila. |

## Límites · Limits

- **Escaneos:** una página sin texto no tiene tablas que leer. En la web, el botón «Reconocer texto y convertir de nuevo» la pasa por OCR primero; en la CLI, `hilvana ocr` antes.
- **Celdas combinadas** solo cuando el texto cruza una línea que falta. Una celda combinada vacía, o una tabla sin bordes, sale sin combinar.
- **Tablas de dos columnas sin bordes** salen como líneas de texto con sus dos celdas, no como tabla.
- **Fórmulas** no: el PDF solo guarda el resultado.
- **Columnas de periódico y tablas giradas** no se reconstruyen.

## Verificación · Verification

- Pruebas unitarias con PDF sintéticos (`packages/core/test/toexcel.test.ts`): factura con bordes y celdas combinadas, tabla sin bordes en inglés, extracto de tres páginas en una hoja, páginas elegidas, escaneo, cifras ambiguas.
- De punta a punta en la web (`packages/web/e2e/toexcel.spec.ts`), sin llamadas de red.
- `scripts/no-network-check.mjs` convierte una tabla con la red bloqueada.
- Los `.xlsx` se abren en LibreOffice Calc y en openpyxl.
