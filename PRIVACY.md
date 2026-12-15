# Privacidad · Privacy

*Última actualización: 15 de diciembre de 2026 · Last updated: 15 December 2026*

## Español

Hilvana está diseñado para que tus documentos no salgan de tu equipo.

**Lo que hace hoy**

- La CLI y el servidor MCP procesan todo localmente. No hacen ninguna conexión de red.
- El servidor MCP le devuelve al agente solo **estructura**: número de páginas, tamaños, rotación, si el archivo está protegido y qué campos de metadatos existen. Nunca devuelve el texto ni las imágenes de las páginas.
- El servidor MCP solo lee y escribe dentro de las carpetas que autorizas (con `--root`, o las que eliges al instalar la extensión de Claude Desktop), después de resolver enlaces simbólicos. La extensión trae el motor de OCR y sus modelos, así que tampoco descarga nada al usarse.
- Ningún archivo de entrada se modifica. Los resultados van a un archivo nuevo.
- La conversión de Word a PDF también es local: con el motor propio, o con LibreOffice instalado en tu equipo si eliges ese motor. LibreOffice se ejecuta con un perfil temporal que se borra al terminar.
- No hay analítica ni telemetría, ni cookies, ni scripts o SDK de terceros en la web.

**«Pídelo en palabras», el agente de la web**

Es la única parte de Hilvana que usa internet, y solo cuando tú pides un plan.

- **Qué se envía** a `pdf.jorgegrajales.dev/api/plan`, el mismo sitio de la web:
  - tu pedido escrito, de máximo 500 caracteres;
  - de cada archivo: un alias en vez de su nombre (`file-1.pdf`, `file-2.docx`), su tipo, número de páginas, tamaño y si es escaneado o está protegido. «Ocultar los nombres de archivo» viene activado; si lo desactivas, se envía el nombre real, que ayuda en pedidos como «en orden por fecha».
  - lo que escribas en el pedido, tal cual: si escribes un nombre ahí, ese nombre viaja.
  - si el asistente te hizo una pregunta, tu respuesta;
  - si el motor rechazó el plan, sus mensajes de error, que hablan de pasos y números de página y nombran los archivos con el mismo alias.
- **Qué no se envía nunca:** el contenido de los archivos (ni bytes, ni texto, ni imágenes, ni metadatos internos) ni las contraseñas. La contraseña para el resultado se escribe en la página y se usa en tu equipo.
- **Quién lo procesa:** el Worker de Hilvana en Cloudflare pasa el pedido a un modelo gpt-oss (120b; 20b cerca del tope de gasto mensual) en Cloudflare Workers AI. Según su [política de uso de datos](https://developers.cloudflare.com/workers-ai/platform/data-usage/), Workers AI no retiene el contenido más allá de lo necesario para responder y no lo usa para entrenar modelos.
- **Qué se guarda:** nada del pedido ni de la respuesta. El Worker no los escribe en registros (la observabilidad está apagada). Solo lleva el total gastado en el mes y en cada día, y cuántos planes se hicieron cada día, sin saber quién los pidió. En tu navegador quedan las recetas que guardes, la cuenta de planes gratis del mes y, si la pegas, tu clave de licencia, y en ningún otro lugar.
- **Si usas una licencia:** la compra la procesa [Polar](https://polar.sh), que actúa como comerciante y por eso conoce tu nombre, tu correo y tu pago. Hilvana no recibe nada de eso. La clave viaja como cabecera con cada plan (nunca llega al modelo) y el Worker la comprueba con Polar. De ella guarda solo una huella SHA-256, su tipo de licencia y cuántos planes usó en el mes. De Polar, Hilvana nunca ve tus documentos ni tus pedidos.
- **Qué se ejecuta y dónde:** el plan vuelve a tu navegador, el motor lo revisa contra tus archivos reales, y tú lo confirmas antes de que corra, en tu equipo. El agente planea; nunca ejecuta.

**Con quién se comparte**

| Quién | Para qué | Qué recibe |
|---|---|---|
| Cloudflare | Aloja la web y el Worker; corre el modelo del asistente (Workers AI) | Las visitas a la web, como cualquier servidor, y lo que envía «Pídelo en palabras» (ver arriba). Nunca tus archivos. |
| Polar | Cobra las licencias como comerciante | Tu nombre, correo y pago, solo si compras. Hilvana no los recibe. |
| GitHub | Aloja el código, los reportes de errores y las donaciones (Sponsors) | Lo que tú publiques allí o, si donas, lo que GitHub pida para el pago. |

Nadie más. Hilvana no vende ni cede datos a nadie.

**Compartir una receta por enlace**

Una receta guardada se puede compartir con un enlace. El enlace se arma en tu navegador y Hilvana no guarda la receta en ningún servidor.

- **Qué lleva el enlace:** el nombre de la receta, sus pasos y sus opciones: el texto de sellos, marcas de agua y numeración, lo que pongas en los metadatos (título, autor, asunto), el nombre del archivo de resultado y los objetivos. Quien tenga el enlace puede leer todo eso, y también el servicio donde lo pegues (un chat, un correo). Antes de copiarlo, la web te muestra los pasos que viajan.
- **Qué no lleva nunca:** tus archivos, sus nombres ni la imagen de tu firma (el paso de firma pide una imagen llamada `firma.png`). No se pueden compartir recetas con contraseña o certificado, con datos de formulario ni con palabras o números para tachar.
- **Qué llega al servidor:** la receta va después del `#` de la dirección, una parte que el navegador no envía. A Cloudflare solo llega la marca `?r=1` con la visita, como el resto de la dirección: dice que la visita viene de un enlace compartido y nada de lo que hace la receta.
- **Al abrir un enlace:** la web quita la receta y la marca de la dirección, muestra los pasos y no ejecuta nada. La receta se guarda en este navegador solo si pulsas el botón, y se aplica solo cuando eliges tus archivos.

**Cookies y almacenamiento del navegador**

Hilvana no usa cookies. Guarda en el almacenamiento de tu navegador (`localStorage`), y solo allí, lo necesario para funcionar: el idioma elegido, las recetas que guardes, la cuenta de planes gratis del mes y, si la pegas, tu clave de licencia. La web guarda también una copia de sí misma para funcionar sin conexión y, si usas el OCR, los modelos del idioma. Nada de eso sale de tu equipo ni sirve para seguirte.

**Para saber si algo falla**

El Worker cuenta los errores por tipo y por día (por ejemplo, «el modelo no respondió: 3»), sin el pedido, la dirección ni nada que identifique a nadie. Un servicio externo comprueba cada pocos minutos que `pdf.jorgegrajales.dev/api/health` responda, para avisar si la web o el asistente se caen; esa comprobación no toca a ninguna persona.

**Tus datos y cómo borrarlos**

- **Los de este navegador:** en la web, abre «Cómo comprobarlo» (al pie) y usa «Borrar los datos de este navegador». Borra el idioma, las recetas, la cuenta de planes gratis y la clave de licencia. Si guardaste una clave, también pide a Hilvana que olvide la última comprobación de esa clave. El conteo de planes del mes no se borra: si no, la misma clave volvería a empezar el mes. También puedes borrar lo del navegador desde su configuración («datos de sitios»); eso no toca el conteo.
- **Los de tu licencia en Hilvana:** la huella SHA-256, el tipo y cuántos planes van del mes se quedan hasta que el mes termina, porque son el cupo que compraste, no tu nombre ni tu correo. El botón de arriba no los borra. Para una pregunta sobre ese registro, escribe al correo de abajo.
- **Los de tu compra en Polar:** los guarda Polar como comerciante; puedes pedirle a Polar que los borre según su propia política.

**Responsable y contacto**

Hilvana es un proyecto personal de Jorge Grajales, en Bogotá, Colombia. Para dudas, soporte o para conocer, actualizar, rectificar o suprimir tus datos (los derechos de la Ley 1581 de 2012), escribe a **[jorge@jorgegrajales.dev](mailto:jorge@jorgegrajales.dev)**. Para reportar una vulnerabilidad, mira [SECURITY.md](SECURITY.md).

**Lo que viene (y cómo se va a manejar)**

- *Modo servidor (opcional):* para operaciones pesadas. Será siempre explícito, con procesamiento efímero y sin retención.

## English

Hilvana is designed so your documents never leave your machine.

- The CLI and MCP server process everything locally and make no network connections.
- The MCP server returns only **structure** to the agent (page count, sizes, rotation, encryption, which metadata fields exist), never page text or images.
- The MCP server only reads and writes inside the folders you authorize (with `--root`, or those you pick when installing the Claude Desktop extension), after resolving symlinks. The extension ships the OCR engine and models, so it downloads nothing when used either.
- Inputs are never modified; results go to a new file.
- No analytics or telemetry, no cookies, and no third-party scripts or SDKs on the web.

**"Ask in words", the web agent**, is the only part of Hilvana that uses the internet, and only when you ask for a plan.

- **It sends** to `pdf.jorgegrajales.dev/api/plan` (the web's own site):
  - your request, up to 500 characters;
  - for each file: an alias instead of its name (`file-1.pdf`, `file-2.docx`), its kind, page count, size, and whether it is scanned or protected. "Hide file names" is on by default; if you turn it off, the real name is sent, which helps requests such as "in date order";
  - whatever you type in the request, as is: a name you type there travels;
  - your answer, if the assistant asked a question;
  - the engine's error messages (about steps and page numbers, naming files by the same alias), if it rejected a plan.
- **It never sends** file content (no bytes, text, images or internal metadata) or passwords. The result's password is typed on the page and used on your device.
- **Who processes it:** Hilvana's Worker on Cloudflare passes the request to a gpt-oss model (120b; 20b near the monthly spending cap) on Cloudflare Workers AI. Its [data usage policy](https://developers.cloudflare.com/workers-ai/platform/data-usage/) says it keeps content only as long as needed to answer and does not use it to train models.
- **Nothing is stored:** neither the request nor the answer. The Worker logs neither (observability is off). It keeps only the total spent each month and each day, and how many plans were made each day, without knowing who asked. Your browser keeps your saved recipes, this month's free plan count and, if you paste it, your license key.
- **If you use a license:** the purchase is handled by [Polar](https://polar.sh), the merchant of record, which therefore knows your name, e-mail and payment. Hilvana receives none of that. The key travels as a header with each plan (it never reaches the model) and the Worker checks it with Polar. It keeps only a SHA-256 fingerprint, its license type and how many plans it used this month. Polar never sees your documents or requests.
- **The plan runs on your device**, after the engine checks it against your real files and you confirm it. The agent plans; it never runs anything.

**Who it is shared with**

| Who | What for | What they get |
|---|---|---|
| Cloudflare | Hosts the web and the Worker; runs the assistant's model (Workers AI) | Visits to the web, as any server does, and what "Ask in words" sends (see above). Never your files. |
| Polar | Sells licenses as merchant of record | Your name, e-mail and payment, only if you buy. Hilvana never gets them. |
| GitHub | Hosts the code, bug reports and donations (Sponsors) | What you post there or, if you donate, what GitHub asks for the payment. |

Nobody else. Hilvana does not sell or hand data to anyone.

**Sharing a recipe as a link**

A saved recipe can be shared as a link. The link is built in your browser, and Hilvana keeps the recipe on no server.

- **What the link carries:** the recipe's name, steps and options: the text of stamps, watermarks and page numbers, what you put in the metadata (title, author, subject), the result's file name and the goals. Anyone with the link can read all of that, and so can the service where you paste it (a chat, an e-mail). Before you copy it, the web shows you the steps that travel.
- **What it never carries:** your files, their names or your signature image (the signature step asks for an image named `firma.png`). Recipes with a password or certificate, form data, or words or numbers to redact cannot be shared.
- **What reaches the server:** the recipe comes after the `#` in the address, a part the browser does not send. Only the `?r=1` marker reaches Cloudflare with the visit, like the rest of the address: it says the visit came from a shared link and nothing about what the recipe does.
- **When you open a link:** the web takes the recipe and the marker out of the address, lists the steps and runs nothing. The recipe is saved in this browser only if you press the button, and it runs only when you choose your files.

**Cookies and browser storage**

Hilvana uses no cookies. It keeps in your browser's storage (`localStorage`), and only there, what it needs to work: your language, the recipes you save, this month's free plan count and, if you paste it, your license key. The web also keeps a copy of itself to work offline and, if you use OCR, the language models. None of it leaves your device or is used to follow you.

**Knowing when something breaks**

The Worker counts errors by kind and day (for example, "the model did not answer: 3"), without the request, the address or anything that identifies anyone. An outside service checks every few minutes that `pdf.jorgegrajales.dev/api/health` answers, to warn when the web or the assistant goes down; that check involves no person.

**Your data and how to delete it**

- **In this browser:** on the web, open "How to check" (at the bottom) and use "Delete this browser's data". It deletes the language, recipes, the free-plan count and the license key. If a key was saved, it also asks Hilvana to forget the last check of that key. This month's plan count is not deleted: otherwise the same key would start the month over. Your browser's settings ("site data") delete what is on the device; they do not touch the count.
- **Your license in Hilvana:** the SHA-256 fingerprint, the kind and how many plans this month has used stay until the month ends, because they are the quota you bought, not your name or e-mail. The button above does not delete them. For a question about that record, write to the address below.
- **Your purchase in Polar:** Polar keeps it as merchant of record; you can ask Polar to delete it under its own policy.

**Who is responsible, and contact**

Hilvana is a personal project of Jorge Grajales, in Bogotá, Colombia. For questions, support, or to know, update, correct or delete your data (the rights under Colombia's Law 1581 of 2012), write to **[jorge@jorgegrajales.dev](mailto:jorge@jorgegrajales.dev)**. To report a vulnerability, see [SECURITY.md](SECURITY.md).

An optional server mode for heavy operations, if it comes, will always be explicit, process files ephemerally and keep nothing.
