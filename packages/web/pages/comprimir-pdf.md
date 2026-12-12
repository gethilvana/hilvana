# Comprimir PDF · Compress PDF

## Español

Hilvana reduce el peso de un PDF sin convertir el texto en imagen. El texto y los dibujos vectoriales quedan como estaban, así que se siguen pudiendo seleccionar y buscar. Lo que cambia son las fotos y los escaneos: cada imagen se ajusta al tamaño al que de verdad se ve en la página.

**Cómo se hace**

- Abre Comprimir y elige el PDF.
- Elige un nivel: Sin pérdida (no toca las imágenes), Equilibrado (imágenes a 150 ppp, el normal), Fuerte (110 ppp) o Máximo (72 ppp). O pide Hasta un tamaño, si una plataforma solo acepta archivos hasta cierto peso.
- Pulsa Comprimir PDF y guarda el resultado.

**Lo que conviene saber**

Hilvana nunca entrega un archivo más grande que el original: si no logra reducirlo, te devuelve el mismo. Con un tamaño máximo busca el ajuste más suave que lo cumpla y, si ninguno alcanza, te dice que no llegó. En las pruebas del proyecto con escaneos limpios a 300 ppp, el nivel Equilibrado dejó el archivo en el 18 % de su peso y el OCR siguió leyendo el texto igual que en el original. Algunas imágenes se dejan como están, por ejemplo las CMYK, JPEG 2000 y JBIG2. Si tu escaneo necesita OCR, conviene aplicarlo [antes de comprimir](app:ocr).

**¿Se suben mis archivos?**

No. La compresión corre en tu navegador, también la codificación de las imágenes, y la página solo puede conectarse a su propio dominio. [Así puedes comprobarlo](comprobar-que-no-se-suben.md).

## English

Hilvana makes a PDF smaller without turning text into images. Text and vector drawings stay as they were, so you can still select and search them. What changes are the photos and scans: each picture is adjusted to the size it is actually shown at on the page.

**How to do it**

- Open Compress and pick the PDF.
- Choose a level: Lossless (images untouched), Balanced (images at 150 dpi, the default), Strong (110 dpi) or Maximum (72 dpi). Or ask for Up to a size, when a site only accepts files up to a certain size.
- Press Compress PDF and save the result.

**Good to know**

Hilvana never gives you a bigger file than the original: if it cannot make it smaller, you get the same file back. With a size limit it looks for the gentlest setting that meets it and, if none does, tells you it fell short. In the project's tests on clean 300 dpi scans, the Balanced level left the file at 18% of its size and OCR still read the text as well as in the original. Some pictures are left as they are, such as CMYK, JPEG 2000 and JBIG2 images. If your scan needs OCR, it is best to run it [before compressing](app:ocr).

**Are my files uploaded?**

No. Compression runs in your browser, the encoding of the pictures included, and the page can only connect to its own domain. [Here is how to check](comprobar-que-no-se-suben.md).
