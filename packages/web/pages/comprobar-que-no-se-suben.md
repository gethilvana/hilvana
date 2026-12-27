# Cómo comprobar que no se suben · How to check files stay local

## Español

Muchas webs de PDF dicen que no guardan tus archivos. Hilvana dice otra cosa: que no los recibe, porque todo se hace en tu navegador. No tienes que creerle. Estas tres pruebas sirven para cualquier web y no requieren instalar nada.

**1. Mira la pestaña Red mientras procesas un archivo**

Abre la web, pulsa F12 (en Mac, Cmd+Opción+I) y ve a la pestaña Red, o Network si tu navegador está en inglés. Procesa un archivo y mira la lista. Si la web sube tu documento, verás una petición, casi siempre de tipo POST o PUT, cuyo tamaño se parece al del archivo. En Hilvana solo verás que la página descarga su propio código, sus fuentes y, si usas el OCR, los modelos de idioma, todo desde su mismo sitio.

**2. Desconéctate de internet**

Abre la web, desconecta el wifi y procesa un archivo. Si funciona sin conexión, todo ocurre en tu equipo. Esta prueba tiene un límite: una web podría guardar el archivo y enviarlo cuando vuelvas a conectarte, así que conviene hacer también la primera.

**3. Lee su política de seguridad**

Abre el código fuente de la página (Ctrl+U, o Cmd+Opción+U en Mac) y busca Content-Security-Policy. Es una regla que el navegador hace cumplir. En Hilvana dice connect-src 'self': la página solo puede conectarse a su propio dominio, y el navegador bloquea cualquier otra conexión.

**Lo que vimos en otras dos webs (26 de diciembre de 2026)**

Hicimos la prueba 1 en Smallpdf, iLovePDF y Hilvana: el mismo PDF de prueba, sin datos reales, con el plan gratis, sin iniciar sesión y en Chrome de escritorio desde Colombia.

- **Smallpdf** subió el archivo a su almacenamiento en la nube en cuanto lo elegimos, antes de pulsar Comprimir, y lo procesó en su servidor.
- **iLovePDF** también lo subió a su servidor al elegirlo, y el resultado se descargó desde allí.
- **Hilvana** no hizo ninguna petición con el archivo: solo descargó su propio código.

Las dos webs cargaron además analítica y publicidad de otras empresas, como Google; Hilvana no carga ninguna. Ambas han dicho en sus webs que borran los archivos después de una o dos horas, algo que no se puede comprobar desde fuera. Las webs cambian: haz tú la prueba 1 para ver lo que pasa hoy. El método y los límites de la medición están en el [informe de la prueba](https://github.com/gethilvana/hilvana/blob/main/docs/prueba-de-red.md).

**Lo único que Hilvana envía**

El asistente [Pídelo en palabras](app:agent), y solo si lo usas: tu pedido escrito y datos de la estructura de cada archivo, como el número de páginas y el tamaño. Nunca su contenido ni sus contraseñas. Los detalles están en la [política de privacidad](PRIVACY.md), y el código es abierto para que cualquiera lo revise. Las pruebas automáticas del proyecto revisan en cada cambio que la página bloquee envíos a otros sitios.

## English

Many PDF websites say they do not keep your files. Hilvana says something different: that it does not receive them, because the work happens in your browser. You do not have to take its word for it. These three checks work for any website and need nothing installed.

**1. Watch the Network tab while you process a file**

Open the website, press F12 (on a Mac, Cmd+Option+I) and go to the Network tab. Process a file and look at the list. If the website uploads your document, you will see a request, usually a POST or PUT, about as large as the file. On Hilvana you will only see the page download its own code, its fonts and, if you use OCR, the language models, all from its own site.

**2. Go offline**

Open the website, turn off the wifi and process a file. If it works offline, the work happens on your device. This check has a limit: a website could keep the file and send it when you are back online, so it is worth doing the first one too.

**3. Read its security policy**

Open the page's source (Ctrl+U, or Cmd+Option+U on a Mac) and look for Content-Security-Policy. It is a rule that the browser enforces. On Hilvana it says connect-src 'self': the page can only connect to its own domain, and the browser blocks any other connection.

**What we saw on two other websites (December 26, 2026)**

We ran check 1 on Smallpdf, iLovePDF and Hilvana: the same test PDF, with no real data, on the free plan, without signing in, in desktop Chrome from Colombia.

- **Smallpdf** uploaded the file to its cloud storage as soon as we picked it, before we pressed Compress, and processed it on its server.
- **iLovePDF** also uploaded it to its server when we picked it, and the result was downloaded from there.
- **Hilvana** made no request with the file: it only downloaded its own code.

Both websites also loaded analytics and advertising from other companies, such as Google; Hilvana loads none. Both have said on their websites that they delete files after one or two hours, which cannot be checked from outside. Websites change: run check 1 yourself to see what happens today. The method and the limits of the measurement are in the [test report](https://github.com/gethilvana/hilvana/blob/main/docs/prueba-de-red.md) (in Spanish).

**The only thing Hilvana sends**

The [Ask in words](app:agent) assistant, and only if you use it: your written request and facts about each file's structure, such as its page count and size. Never its content or its passwords. The details are in the [privacy policy](PRIVACY.md), and the code is open for anyone to review. The project's automated tests check on every change that the page blocks sending to other sites.
