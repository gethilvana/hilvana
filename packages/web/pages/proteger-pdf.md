# Proteger un PDF con contraseña · Password protect a PDF

## Español

Hilvana cifra un PDF para que solo se abra con la contraseña que elijas. También puedes limitar lo que se permite al abrirlo: imprimir, copiar texto e imágenes, o modificar, anotar y llenar formularios. Acepta también un documento de Word (.docx), que convierte a PDF antes de protegerlo.

**Cómo se hace**

- Abre Proteger con contraseña y elige el archivo.
- Escribe la contraseña nueva y repítela.
- Si quieres, desmarca lo que no se debe permitir al abrirlo.
- Pulsa Proteger PDF y guarda el archivo.

El cifrado es AES de 256 bits, que abren los lectores de PDF actuales. El texto y la estructura de accesibilidad se conservan, así que un lector de pantalla puede seguir leyendo el documento a quien tenga la contraseña.

**Lo que conviene saber**

Si olvidas la contraseña, no hay forma de abrir el archivo: Hilvana no la guarda en ningún lado. Las restricciones sin contraseña las respetan los lectores de PDF, pero no impiden todo; para mantener privado el contenido, usa una contraseña. Si el PDF ya tenía firmas digitales, se quitan al cifrarlo, porque el cifrado reescribe el archivo entero y la firma dejaría de ser válida. Una firma dibujada con [Firmar](firmar-pdf.md) sí se conserva, porque es parte de la página. Para el caso contrario está [Quitar contraseña](quitar-contrasena-pdf.md). No hace falta crear cuenta ni pagar.

**¿Se suben mis archivos?**

No. El cifrado ocurre en tu navegador, con el mismo motor de código abierto que la línea de comandos de Hilvana, y la página solo puede conectarse a su propio dominio. La contraseña tampoco sale de tu equipo. Puedes comprobarlo tú mismo en pocos minutos: [así se hace](comprobar-que-no-se-suben.md). Los detalles están en la [política de privacidad](PRIVACY.md).

## English

Hilvana encrypts a PDF so that it only opens with the password you choose. You can also limit what is allowed once it is open: printing, copying text and images, or changes, annotations and form filling. It also takes a Word document (.docx), which it turns into PDF before protecting it.

**How to do it**

- Open Password protect and pick the file.
- Type the new password and repeat it.
- If you like, untick what should not be allowed once it is open.
- Press Protect PDF and save the file.

The encryption is 256-bit AES, which current PDF readers open. The text and the accessibility structure are kept, so a screen reader can still read the document to anyone who has the password.

**Good to know**

If you forget the password, there is no way to open the file: Hilvana keeps it nowhere. Restrictions without a password are honored by PDF readers, but they do not stop everything; to keep the content private, use a password. If the PDF already had digital signatures, they are removed when it is encrypted, because encryption rewrites the whole file and the signature would no longer be valid. A signature drawn with [Sign](firmar-pdf.md) is kept, because it is part of the page. For the opposite case there is [Remove password](quitar-contrasena-pdf.md). There is no account to create and nothing to pay.

**Are my files uploaded?**

No. Encryption happens in your browser, with the same open-source engine as Hilvana's command line, and the page can only connect to its own domain. The password does not leave your device either. You can check it yourself in a few minutes: [here is how](comprobar-que-no-se-suben.md). The details are in the [privacy policy](PRIVACY.md).
