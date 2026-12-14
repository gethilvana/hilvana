# Compresión · Compression

```bash
hilvana compress escaneo.pdf                    # nivel equilibrado
hilvana compress escaneo.pdf --target 2MB       # el ajuste más suave que logre ≤ 2 MB
hilvana compress informe.pdf --level lossless   # sin tocar las imágenes
```

En una receta · In a recipe:

```json
{ "version": 1, "steps": [{ "op": "compress" }], "goals": { "maxBytes": 2000000 } }
```

Sin `level`, el paso `compress` apunta automáticamente a `goals.maxBytes`. · With no `level`, `compress` aims for `goals.maxBytes` automatically.

## Cómo funciona · How it works

1. **Nunca rasteriza texto ni vectores.** Solo cambian los píxeles de las imágenes. El texto sigue siendo seleccionable y buscable. · Text and vectors are never rasterized.
2. **Mide a qué tamaño se dibuja cada imagen** recorriendo los flujos de contenido de cada página (incluidos los formularios XObject), y la reduce a la resolución del nivel *a ese tamaño*. Una foto de 2.550 px que se muestra a 2 pulgadas queda en 300 px, no en 1.125. · Each image is resampled for the size it is actually displayed at.
3. **Elige la codificación por imagen:** las fuentes JPEG siguen en JPEG; para las demás compara JPEG contra compresión sin pérdida y se queda con la sin pérdida (bordes nítidos en capturas, gráficas y logos) salvo que JPEG sea mucho más pequeño. · Lossless wins unless JPEG is much smaller.
4. **Codifica con MozJPEG** (WebAssembly, en el equipo): tablas de Huffman optimizadas, barrido progresivo, cuantización ajustada y color 4:2:0. Con la misma calidad nominal escribe archivos de un tercio del tamaño que el codificador anterior (jpeg-js), que queda como respaldo si WebAssembly no carga. Las imágenes en gris siguen en gris, con un solo canal. · Encoded with MozJPEG on the device; jpeg-js is the fallback.
5. **Acepta JPEG envueltos en Flate**, que algunos programas generan.
6. **Respeta la transparencia:** la máscara suave (SMask) se redimensiona junto con su imagen.
7. **Limpieza sin pérdida:** comprime flujos sin comprimir, elimina objetos huérfanos y usa flujos de objetos.
8. **Nunca entrega un archivo más grande:** si nada ayuda, devuelve el original.
9. **Con objetivo de tamaño**, prueba primero sin pérdida y luego busca (búsqueda binaria en 8 ajustes, de 150 a 72 ppp) el ajuste más suave que lo cumpla. Por debajo de 100 ppp la calidad JPEG vuelve a subir, porque a baja resolución son los artefactos los que vuelven ilegible la letra pequeña. Si ninguno alcanza, devuelve el más pequeño posible y lo dice.

| Nivel · Level | Imágenes · Images | JPEG |
|---|---|---|
| `lossless` | sin cambios · untouched | — |
| `balanced` (por defecto) | 150 ppp | calidad 75 |
| `strong` | 110 ppp | calidad 60 |
| `max` | 72 ppp | calidad 70 |

Se omiten, sin tocarlas: imágenes CMYK, indexadas, de 16 bits, máscaras de imagen, JPEG 2000 y JBIG2. · CMYK, indexed, 16-bit, image masks, JPEG 2000 and JBIG2 images are left as they are.

## Tamaño estimado · Size estimate

La herramienta muestra, junto a cada nivel y antes de comprimir, cuánto pesaría el archivo (`estimateCompression` en `packages/core/src/compress.ts`). Se calcula en el navegador, con el mismo código que comprime: · Before compressing, the web tool shows next to each level about how big the file would be, worked out in the browser with the same code that compresses:

1. Hace la limpieza sin pérdida de verdad y guarda: ese es el tamaño exacto del nivel `lossless` y la base de los demás. · The lossless clean-up is run for real; its size is exact.
2. Ordena las imágenes que se pueden recomprimir por tamaño y decodifica, de la más grande a la más pequeña, las que quepan en unos 3 segundos (hasta 24; siempre al menos una). Cada una se codifica con los ajustes de cada nivel y se anota cuánto cambia (máscara suave incluida). · Recompressible images, largest first, are encoded for about 3 s (up to 24, at least one) at each level's settings.
3. Las imágenes que no se midieron se suponen reducidas en la misma proporción, por bytes, que las medidas. Ningún nivel pasa del tamaño original, como al comprimir. · Unmeasured images are assumed to shrink in the same proportion, by bytes.

Si se midieron todas, la estimación coincide con la compresión salvo por unos pocos bytes de estructura; la página dice entonces que el resultado debería quedar muy cerca. Si se tomó una muestra, dice que es una estimación. · When every image is measured the page says the result should be very close; otherwise it says it is an estimate.

## Legibilidad · Readability

La prueba que importa para un expediente: comprimir escaneos y volver a leerlos con OCR. Resultados completos y actualizados en [benchmark.md](benchmark.md) ("Compresión de escaneos"). En escaneos limpios a 300 ppp:

| Nivel | Tamaño frente al original | Palabras leídas por OCR (F1) |
|---|---|---|
| Original | 100 % | 94,1 % |
| `balanced` | 18,0 % | 94,5 % |
| `strong` | 9,7 % | 90,6 % |
| `max` | — | baja mucho: a 72 ppp la letra pequeña deja de leerse |

**Recomendación para radicar:** `balanced`, o un objetivo de tamaño (`--target 20MB`). Si el expediente lleva OCR, aplícalo **antes** de comprimir: la capa de texto no se toca al comprimir, así que la búsqueda sigue funcionando aunque la imagen pierda detalle. `max` es para archivos que solo se van a mirar, no a leer con lupa.

**Lo que todavía no se recomprime** (y explica la brecha frente a Ghostscript en el corpus de pdf.js, mediana 83,0 % contra 52,4 %): imágenes CCITT y JBIG2 en blanco y negro, JPEG 2000, imágenes menores de 16 KB, y fuentes incrustadas completas sin recortar. Están en la hoja de ruta.

## Benchmark anterior (jpeg-js, antes de la versión 0.14)


Corpus de prueba: fotos reales (scikit-image) escaneadas a 300 ppp con grano de sensor, una captura de pantalla, un logo con transparencia, una miniatura de una foto grande y PDFs solo de texto (comprimido y sin comprimir). SSIM compara cada página renderizada a 72 ppp contra el original (1,000 = idéntico; se reporta la peor página). "Texto" compara el texto extraído con `pdftotext`. Todos los resultados pasan `qpdf --check`.

| Archivo | Nivel | Antes | Después | Ahorro | SSIM | Texto |
|---|---|---:|---:|---:|---:|---|
| 3 fotos escaneadas | balanced | 3,84 MB | 399 KB | 89,9 % | 0,978 | igual |
| 3 fotos escaneadas | strong | 3,84 MB | 184 KB | 95,3 % | 0,964 | igual |
| 3 fotos escaneadas | max | 3,84 MB | 79 KB | 98,0 % | 0,970 | igual |
| Miniatura de foto grande | balanced | 1,08 MB | 13 KB | 98,8 % | 0,999 | igual |
| Captura de pantalla | balanced | 71 KB | 40 KB | 43,8 % | 0,971 | igual |
| Logo con transparencia | balanced | 62 KB | 49 KB | 19,7 % | 0,999 | igual |
| Texto sin comprimir | lossless | 202 KB | 24 KB | 88,3 % | 1,000 | igual |
| Texto ya comprimido | cualquiera | 23 KB | 23 KB | 0 % | 1,000 | igual |

Reproducir · Reproduce:

```bash
node scripts/bench/compress.mjs <carpeta-con-pdfs>
python3 scripts/bench/quality.py <carpeta-con-pdfs>   # requiere poppler, numpy, pillow, scikit-image
```

Tiempos de referencia: unos 0,6 s por foto de 300 ppp a un nivel fijo; con objetivo de tamaño, hasta 4 intentos.
