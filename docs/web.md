# Aplicación web

`packages/web` es Hilvana en el navegador. Usa el mismo motor que la CLI y el servidor MCP (`@hilvana/core`, `@hilvana/office`, `@hilvana/recipes`), así que lo que funciona en un lado funciona en el otro.

## Privacidad, comprobable

- **Todo se procesa en el navegador**, en un *Web Worker*. No hay servidor que reciba archivos.
- **La página solo puede conectarse a su propio dominio.** La política de seguridad (`Content-Security-Policy`) va en una etiqueta `<meta>` del HTML y como cabecera HTTP (`dist/_headers`). El navegador bloquea cualquier otra conexión: analítica, CDNs o APIs. Las únicas peticiones son los archivos de la propia app y sus fuentes tipográficas.
- **Funciona sin conexión** después de la primera visita, gracias a un *service worker* que guarda la app. Los documentos nunca pasan por él.
- **La única excepción es «Pídelo en palabras»** (el agente, detrás de un interruptor): envía a `/api/plan`, en el mismo dominio, el pedido escrito y, por archivo, nombre, tipo, páginas y tamaño. Nunca bytes, texto ni contraseñas. Detalle en [`agente-integrado.md`](agente-integrado.md) y `PRIVACY.md`. Las pruebas (`e2e/agent.spec.ts`) revisan el cuerpo de cada pedido.
- Las vistas previas de páginas usan pdf.js (Apache-2.0), solo para dibujar. Todos los cambios a los documentos los hace el motor de Hilvana.

**Licencias de terceros.** La compilación genera `dist/THIRD_PARTY_NOTICES.txt` (`scripts/notices.mjs`) con la licencia de cada paquete, fuente y archivo de pdf.js que se incluye en la app. El pie de página enlaza a ese archivo.

Las pruebas de navegador (`packages/web/e2e/privacy.spec.ts`) verifican la política, que un `fetch` a otro dominio queda bloqueado y que la app funciona sin conexión.

## Herramientas

| Grupo | Herramienta | Paso de receta |
|---|---|---|
| Unir y ordenar | Unir PDF (incluye Word) | `merge` |
| | Organizar páginas (quitar, reordenar) | `select` |
| | Dividir (por página o por rangos, con .zip) | `split` |
| | Girar páginas | `rotate` |
| | Recortar páginas (bordes en blanco o márgenes en mm) | `crop` |
| Convertir | Word a PDF | `.docx` en `merge` |
| | Imágenes a PDF (PNG, JPG y fotos HEIC del iPhone; ver abajo) | `fromImages` |
| | Reconocer texto (OCR), en el navegador | `ocr` |
| | Preparar para KDP (revisión en vivo y corrección) | `kdpPrepare` |
| | Libro para colorear (KDP): interior desde dibujos PNG/JPG | `kdpColoring` |
| | PDF a imágenes (JPG o PNG, 72/150/300 ppp, páginas a elegir, .zip) | — (solo en la web: se dibuja en el navegador) |
| | Extraer imágenes (las fotos JPEG tal cual, el resto en PNG, .zip) | — (también en la CLI: `hilvana extract-images`) |
| | PDF a Word (.docx editable con tablas e imágenes; páginas a elegir) | — (también en la CLI: `hilvana to-word`, y en el MCP: `pdf_to_word`) |
| | PDF a Excel (.xlsx con las tablas, cifras como números; una hoja por página o una sola) | — (también en la CLI: `hilvana to-excel`, y en el MCP: `pdf_to_excel`) |
| Firmar y marcar | Firmar (dibujada o imagen; se arrastra y se redimensiona sobre la vista previa de la página, o se elige una esquina) | `sign` |
| | Llenar formulario (un campo por cada campo del PDF; solo se cambia lo que escribes; opción de aplanar) | `fillForm` |
| | Firma digital (certificado .p12/.pfx) | `signDigital` |
| | Sello de texto | `stampText` |
| | Numerar páginas | `numberPages` |
| | Marca de agua | `watermark` |
| Reducir y proteger | Comprimir | `compress` |
| | Quitar metadatos | `stripMetadata` |
| | Tachar información (buscar textos y datos, o dibujar áreas) | `redact` |
| | Proteger con contraseña (o restringir el uso) | `protect` |
| | Quitar contraseña (o restricciones de uso), sin cambiar nada más | `unlock` |
| | Aplanar formularios y anotaciones | `flatten` |
| | Sanear PDF (scripts, adjuntos, enlaces externos) | `sanitize` |
| Automatizar | Pídelo en palabras (el agente arma una receta desde tu pedido; se revisa y corre en el navegador; visible con `VITE_AGENT=true` o la clave de prueba) | la receta que arma el agente |
| | Mis recetas (guardadas en el navegador; por archivo o juntas) | la receta guardada |

Una receta guardada se puede **compartir con un enlace** (`?r=1#/recipes/<receta>`). La receta viaja en el fragmento `#`, que el navegador no envía al servidor; el enlace lleva solo los pasos y sus opciones, sin nombres de archivo ni la imagen de la firma. No se comparten recetas con contraseña o certificado, con datos de formulario ni con palabras para tachar. Quien abre el enlace ve los pasos y elige si la guarda; nada se ejecuta al abrirlo. El `?r=1` permite contar visitas en Cloudflare, solo en la primera carga (después responde el service worker).

Cada resultado ofrece **Ver como receta**: la misma acción en JSON, lista para `npx hilvana run` o para un agente con el servidor MCP. Las contraseñas nunca aparecen en ella; el certificado, su clave y las contraseñas viven solo en la memoria de la página y del worker, y se olvidan al cambiar de herramienta.

### Fotos HEIC (iPhone)

Las fotos HEIC se convierten a JPEG en la página antes de entrar al motor, con el decodificador que ya trae el navegador o el sistema. Nada sale del equipo.

1. **El decodificador de imágenes del navegador.** Safari (Mac, iPhone, iPad) abre HEIC por su cuenta. Todos los navegadores actuales abren AVIF, que usa el mismo contenedor.
2. **WebCodecs.** `src/heif.ts` lee el contenedor HEIF (código propio, MIT): cuál es la foto, su cuadrícula de mosaicos, el giro, el espejo y el recorte. Cada mosaico HEVC va al decodificador del sistema con `VideoDecoder`, y `src/heic.ts` los arma en un lienzo y aplica las transformaciones. Funciona en Chrome y Edge cuando el equipo decodifica HEVC por hardware: Mac, Windows con la extensión de video HEVC o una GPU reciente, Android, ChromeOS. En Linux, solo con VA-API.
3. **Si no hay decodificador** (Firefox; Chrome en un equipo sin HEVC), la foto se marca con un mensaje que propone abrirla en Safari, o en Chrome/Edge en otro equipo, o compartirla como JPEG («Más compatible» en la cámara del iPhone).

**Por qué así y no con una biblioteca.** Las bibliotecas que decodifican HEIC en el navegador (heic2any, heic-to, libheif-js, elheif) empaquetan libheif y libde265, ambas LGPL-3.0. El crate `heic` de Rust es AGPL-3.0. Las dos licencias chocan con la regla de dependencias permisivas. Distribuir un decodificador HEVC propio, además, expone a las patentes de HEVC. Con el decodificador del sistema, la licencia de patentes la paga quien fabricó el equipo o el sistema operativo.

**Qué lee.** Imágenes únicas y en cuadrícula (`grid`), elementos de identidad (`iden`), recorte (`clap`), giro (`irot`) y espejo (`imir`), en el orden del archivo; si la miniatura figura como principal, se usa la imagen completa. **Qué no lee**: superposiciones (`iovl`), ráfagas y secuencias (fotos en movimiento), imágenes AVC, y la capa alfa (las fotos con transparencia quedan sobre blanco). Se validó contra los 63 archivos de conformidad HEIF de Nokia: 47 coinciden píxel a píxel con libheif, 4 que libheif no abre se leen bien, y 12 (secuencias y AVC) se rechazan con un mensaje claro. Esos archivos no tienen licencia de redistribución, así que no están en el repositorio. La prueba del repositorio usa `e2e/fixtures/foto.heic`, hecha con nuestra propia imagen (`scripts/heic-tiles.py` y `scripts/make-heic-fixture.mts`).

En la CLI y el MCP no hay decodificador HEVC. Una foto HEIC se rechaza con `HEIC_NOT_SUPPORTED`, un mensaje que remite a la web o a exportarla como JPEG.

## Página del producto

`/acerca/` (español) y `/en/about/` (inglés) presentan Hilvana a quien llega por primera vez: qué es, el revisor de KDP, los tres pasos, las herramientas, la privacidad y las preguntas frecuentes. La app sigue en `/`; su pie enlaza a la página en su idioma.

- Es HTML plano en `public/acerca/` y `public/en/about/`, hecho con el kit de [tasteskill](https://github.com/Leonxlnx/taste-skill) (MIT), copiado y recortado en `public/kit/` a los archivos que la página carga. No se editan esos archivos; el estilo propio está en `public/acerca/acerca.css`.
- Lleva la misma política de seguridad que la app: nada en línea (ni `style=` ni `<script>` sin `src`), todo servido desde el propio dominio. Las tipografías son las de la app, copiadas a `public/fonts/landing/` por `scripts/copy-assets.mjs`.
- El service worker no la guarda en el shell (`kit/`, `acerca/`, `en/` quedan fuera).
- `e2e/about.spec.ts` comprueba que carga sin errores ni peticiones a otros sitios y que la política coincide con la de la app; `e2e/a11y.spec.ts` la pasa por axe.
- Para cambiar un texto, cámbialo en las dos páginas.

## Desarrollo

```bash
npm install
npm run build                    # paquetes del motor
npm run dev -w @hilvana/web      # http://localhost:5173
```

Pruebas de navegador (Playwright) contra la versión de producción:

```bash
npm run build:web
npx playwright install chromium   # una vez
npm run e2e -w @hilvana/web
```

Con un Chrome ya instalado: `CHROME_PATH=/ruta/a/chrome npm run e2e -w @hilvana/web`.

## Publicar en pdf.jorgegrajales.dev (Cloudflare)

Cloudflare publica la app como un *Worker* que solo sirve archivos estáticos (`wrangler.jsonc` en la raíz). No hay código de servidor.

Una sola vez, en el panel de Cloudflare (la misma cuenta de jorgegrajales.dev):

1. **Workers & Pages → Create application → Import a repository** y elige `gethilvana/hilvana`.
2. **Set up your application**:

   | Campo | Valor |
   |---|---|
   | Project name | `hilvana` |
   | Build command | `npm run build && npm run build:web` |
   | Deploy command | `npx wrangler deploy` |
   | Non-production branch deploy command | `npx wrangler versions upload` |
   | Path (root directory) | `/` |
   | Enable Preview builds | Activado (cada PR recibe una URL de prueba) |
   | Protect with Cloudflare Access | Desactivado (el sitio es público) |
   | Variables › Variable name / value | `NODE_VERSION` / `22` |
   | API token | *Create new token* (lo usa Cloudflare para desplegar desde GitHub) |

3. **Deploy**. Cuando termine: en el Worker, **Settings → Domains & Routes → Add → Custom domain** → `pdf.jorgegrajales.dev`. Como el dominio ya está en Cloudflare, el registro DNS se crea solo.
4. **Privacidad:** en la zona `jorgegrajales.dev`, **Rules → Configuration Rules → Create rule** con *Hostname equals* `pdf.jorgegrajales.dev`, y apaga **Rocket Loader** y **Email Obfuscation**. Inyectan scripts que la política de seguridad bloquearía. No actives Web Analytics para este sitio.

Desde ahí, cada cambio que se una a `main` se publica solo.

> **Web Analytics de Cloudflare:** si la zona tiene la configuración automática activada (por ejemplo, por el sitio personal), Cloudflare inyecta su script también en este subdominio. La política lo bloquea, pero no debe estar. Desactiva la configuración automática de la zona y activa la analítica solo en el proyecto del sitio personal (o con el fragmento manual en su código). Verifícalo abriendo la página con la pestaña Red: el único dominio debe ser `pdf.jorgegrajales.dev`.

### Comprobar la publicación

- `curl -sI https://pdf.jorgegrajales.dev | grep -i content-security-policy` debe mostrar la política con `frame-ancestors 'none'`.
- En el navegador, con las herramientas de desarrollo abiertas en la pestaña Red, procesar un archivo no debe generar peticiones fuera de `pdf.jorgegrajales.dev`.

## Tamaño

- App inicial: ~160 KB comprimidos (interfaz + vistas previas).
- Motor (*worker*): ~1,4 MB sin comprimir; se carga al agregar el primer archivo.
- Fuentes para Word y sellos (~3,8 MB en total): se descargan solo las que un documento necesita y quedan guardadas para usarlas sin conexión.
