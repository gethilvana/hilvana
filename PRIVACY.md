# Privacidad · Privacy

## Español

Hilvana está diseñado para que tus documentos no salgan de tu equipo.

**Lo que hace hoy**

- La CLI y el servidor MCP procesan todo localmente. No hacen ninguna conexión de red.
- El servidor MCP le devuelve al agente solo **estructura**: número de páginas, tamaños, rotación, si el archivo está protegido y qué campos de metadatos existen. Nunca devuelve el texto ni las imágenes de las páginas.
- El servidor MCP solo lee y escribe dentro de las carpetas que autorizas (con `--root`, o las que eliges al instalar la extensión de Claude Desktop), después de resolver enlaces simbólicos. La extensión trae el motor de OCR y sus modelos, así que tampoco descarga nada al usarse.
- Ningún archivo de entrada se modifica. Los resultados van a un archivo nuevo.
- La conversión de Word a PDF también es local: con el motor propio, o con LibreOffice instalado en tu equipo si eliges ese motor. LibreOffice se ejecuta con un perfil temporal que se borra al terminar.
- No hay analítica ni telemetría.

**«Pídelo en palabras», el agente de la web**

Es la única parte de Hilvana que usa internet, y solo cuando tú pides un plan.

- **Qué se envía** a `pdf.jorgegrajales.dev/api/plan`, el mismo sitio de la web:
  - tu pedido escrito, de máximo 500 caracteres;
  - de cada archivo: su nombre, tipo, número de páginas, tamaño y si es escaneado o está protegido. Con «Ocultar los nombres de archivo», el nombre se cambia por un alias (`file-1.pdf`).
  - si el asistente te hizo una pregunta, tu respuesta;
  - si el motor rechazó el plan, sus mensajes de error, que hablan de pasos y números de página.
- **Qué no se envía nunca:** el contenido de los archivos (ni bytes, ni texto, ni imágenes, ni metadatos internos) ni las contraseñas. La contraseña para el resultado se escribe en la página y se usa en tu equipo.
- **Quién lo procesa:** el Worker de Hilvana en Cloudflare pasa el pedido a un modelo gpt-oss (120b; 20b cerca del tope de gasto mensual) en Cloudflare Workers AI. Según su [política de uso de datos](https://developers.cloudflare.com/workers-ai/platform/data-usage/), Workers AI no retiene el contenido más allá de lo necesario para responder y no lo usa para entrenar modelos.
- **Qué se guarda:** nada del pedido ni de la respuesta. El Worker no los escribe en registros (la observabilidad está apagada). Solo lleva el total gastado en el mes y cuántos planes se hicieron cada día, sin saber quién los pidió. En tu navegador quedan las recetas que guardes, la cuenta de planes gratis del mes y, si la pegas, tu clave de licencia, y en ningún otro lugar.
- **Si usas una licencia:** la compra la procesa [Polar](https://polar.sh), que actúa como comerciante y por eso conoce tu nombre, tu correo y tu pago. Hilvana no recibe nada de eso. La clave viaja como cabecera con cada plan (nunca llega al modelo) y el Worker la comprueba con Polar. De ella guarda solo una huella SHA-256, su tipo (Pro o paquete) y cuántos planes usó en el mes. De Polar, Hilvana nunca ve tus documentos ni tus pedidos.
- **Qué se ejecuta y dónde:** el plan vuelve a tu navegador, el motor lo revisa contra tus archivos reales, y tú lo confirmas antes de que corra, en tu equipo. El agente planea; nunca ejecuta.

**Lo que viene (y cómo se va a manejar)**

- *Modo servidor (opcional):* para operaciones pesadas. Será siempre explícito, con procesamiento efímero y sin retención.

## English

Hilvana is designed so your documents never leave your machine.

- The CLI and MCP server process everything locally and make no network connections.
- The MCP server returns only **structure** to the agent (page count, sizes, rotation, encryption, which metadata fields exist), never page text or images.
- The MCP server only reads and writes inside the folders you authorize (with `--root`, or those you pick when installing the Claude Desktop extension), after resolving symlinks. The extension ships the OCR engine and models, so it downloads nothing when used either.
- Inputs are never modified; results go to a new file.
- No analytics or telemetry.

**"Ask in words", the web agent**, is the only part of Hilvana that uses the internet, and only when you ask for a plan.

- **It sends** to `pdf.jorgegrajales.dev/api/plan` (the web's own site):
  - your request, up to 500 characters;
  - for each file: its name (or an alias such as `file-1.pdf` with "Hide file names"), kind, page count, size, and whether it is scanned or protected;
  - your answer, if the assistant asked a question;
  - the engine's error messages (about steps and page numbers), if it rejected a plan.
- **It never sends** file content (no bytes, text, images or internal metadata) or passwords. The result's password is typed on the page and used on your device.
- **Who processes it:** Hilvana's Worker on Cloudflare passes the request to a gpt-oss model (120b; 20b near the monthly spending cap) on Cloudflare Workers AI. Its [data usage policy](https://developers.cloudflare.com/workers-ai/platform/data-usage/) says it keeps content only as long as needed to answer and does not use it to train models.
- **Nothing is stored:** neither the request nor the answer. The Worker logs neither (observability is off). It keeps only the month's total spend and how many plans were made each day, without knowing who asked. Your browser keeps your saved recipes, this month's free plan count and, if you paste it, your license key.
- **If you use a license:** the purchase is handled by [Polar](https://polar.sh), the merchant of record, which therefore knows your name, e-mail and payment. Hilvana receives none of that. The key travels as a header with each plan (it never reaches the model) and the Worker checks it with Polar. It keeps only a SHA-256 fingerprint, its kind (Pro or pack) and how many plans it used this month. Polar never sees your documents or requests.
- **The plan runs on your device**, after the engine checks it against your real files and you confirm it. The agent plans; it never runs anything.

An optional server mode for heavy operations, if it comes, will always be explicit, process files ephemerally and keep nothing.
