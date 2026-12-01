# Distribución del servidor MCP · Decisión D28

Dónde aparece `hilvana-mcp`, qué es automático y qué necesita una inscripción hecha por Jorge. Revisado el 28 de noviembre de 2026.

## Automático en cada versión

| Canal | Cómo llega | Qué hace falta |
|---|---|---|
| npm (`npx -y hilvana-mcp`) | Flujo *Release* | Nada |
| Extensión de Claude Desktop (`.mcpb`) en el release de GitHub | Flujo *Release*, trabajo `distribute` | Nada |
| Registro oficial de MCP (`io.github.gethilvana/hilvana`) | Flujo *Release*, con OIDC de GitHub | Nada: el espacio `io.github.gethilvana/` sale de que el repositorio es de la organización `gethilvana` |
| Directorios que copian el registro oficial (PulseMCP, el registro de GitHub y la galería `@mcp` de VS Code, entre otros) | Leen el registro oficial por su cuenta | Esperar unos días después de la primera publicación |

## Inscripción manual (una vez)

En orden de prioridad. Todos usan la cuenta de Jorge; Claude prepara el material, pero no envía formularios ni abre PRs en repositorios ajenos sin que Jorge lo pida.

1. **Directorio de extensiones de Claude Desktop (Anthropic).** Formulario para extensiones de escritorio: https://clau.de/desktop-extention-submission. Antes de enviar:
   - Instalar el `.mcpb` del release en Windows y en macOS y probar las herramientas (por ejemplo, listar una carpeta, unir dos PDFs y pasar OCR a un escaneo).
   - El manifiesto ya trae icono, enlace a la política de privacidad (`PRIVACY.md`), soporte, documentación y la lista de herramientas. Todas las herramientas tienen título y anotaciones (`readOnlyHint`, `destructiveHint`).
   - Anthropic revisa cada envío y la cola varía.
2. **Glama** (glama.ai/mcp). Indexa solo los repositorios públicos de GitHub. Hay que reclamar la ficha con la cuenta de GitHub y revisar su puntuación (licencia, CI, `SECURITY.md`, descripciones de herramientas).
3. **awesome-mcp-servers** (github.com/punkpeye/awesome-mcp-servers, que también alimenta mcpservers.org). Es un PR con una línea en la categoría de archivos o documentos; ver el texto abajo.
4. **mcp.so.** Botón *Submit* o un issue en su repositorio.
5. **MCP Market** (mcpmarket.com). Formulario de envío.
6. **mcprush** (mcprush.com). Listado desde el 1 de diciembre de 2026, con insignia en el README.
6. **Smithery.** Desde el 31 de octubre de 2026 es solo un directorio, sin alojamiento. Baja prioridad: Hilvana es local, y Smithery está pensado sobre todo para servidores remotos.

Cada inscripción lleva los enlaces al repositorio, al release y al registro, nunca a una URL con datos de un usuario.

## Textos para las fichas

Posicionamiento (decisión D29, análisis de competencia v1.0): **recetas de PDF verificables, en tu equipo**, con KDP como primer caso de uso. La primera línea de cada ficha dice lo que ningún otro servidor junta: recetas que se validan y se verifican, y KDP. La privacidad va como garantía, no como eslogan (decisión D30).

**Nombre:** Hilvana (no «hilvana-mcp»: hay varios «pdf-toolkit-mcp» y «pdf-toolbox-mcp»)

**Una línea (en, máximo 100 caracteres, la de `server.json`):** Verifiable PDF recipes on your machine: merge, sign, OCR, redact, compress, prepare KDP books.

**Una línea (es):** Recetas de PDF verificables en tu equipo: unir, firmar, OCR, tachar, comprimir y preparar libros para KDP.

**Descripción (en):**
Describe the result you want and your AI agent builds a recipe: a short list of steps such as merge, number pages, compress, redact, recognize text (Spanish and English) or prepare an Amazon KDP interior. Hilvana checks the recipe against your real files before touching anything, asks before any step that removes information, runs it on your machine and verifies the goals at the end (size, pages, no metadata, KDP requirements). The agent sees structure (pages, size, whether a file is scanned or protected), never content, and Hilvana only reaches the folders you choose. OCR, fonts and Word conversion are included: nothing else to install. The same engine runs the web app, the command line and the Claude Desktop extension. Open source (MIT).

**Descripción (es):**
Describe el resultado que quieres y tu agente de IA arma una receta: una lista corta de pasos como unir, numerar, comprimir, tachar, reconocer texto (español e inglés) o preparar un interior para Amazon KDP. Hilvana revisa la receta contra tus archivos reales antes de tocar nada, pregunta antes de cualquier paso que borre información, la ejecuta en tu equipo y comprueba las metas al final (peso, páginas, sin metadatos, requisitos de KDP). El agente ve la estructura (páginas, tamaño, si el archivo está escaneado o protegido), nunca el contenido, y Hilvana solo llega a las carpetas que eliges. OCR, fuentes y conversión de Word vienen incluidos: nada más que instalar. El mismo motor corre la web, la terminal y la extensión de Claude Desktop. Código abierto (MIT).

**Etiquetas:** pdf, recipes, privacy, local, kdp, ocr, redact, compress, word

**Herramientas:** `pdf_list`, `pdf_inspect`, `kdp_check`, `word_to_pdf`, `recipe_plan`, `recipe_run`, `recipe_list` (si hay recetas guardadas)

**Línea para awesome-mcp-servers** (sección File Systems, antes de GuruPDF):

```markdown
- [gethilvana/hilvana](https://github.com/gethilvana/hilvana) [![hilvana-mcp MCP server](https://glama.ai/mcp/servers/gethilvana/hilvana/badges/score.svg)](https://glama.ai/mcp/servers/gethilvana/hilvana) 📇 🏠 🍎 🪟 🐧 - Verifiable PDF recipes on your machine: the agent proposes the steps (merge, sign, OCR, redact, compress, prepare Amazon KDP interiors), Hilvana checks them against your files, runs them locally and verifies the result. The agent sees structure, never content. `npx -y hilvana-mcp <folder>`
```

(📇 TypeScript, 🏠 servicio local, 🍎 🪟 🐧 macOS, Windows y Linux, según la leyenda de esa lista.)

## Cómo medirlo

Las mismas señales públicas de la decisión D13: descargas de `hilvana-mcp` en npm, descargas del `.mcpb` en los releases de GitHub (`gh api repos/gethilvana/hilvana/releases`), estrellas, y la ficha en cada directorio. La extensión no envía telemetría.
