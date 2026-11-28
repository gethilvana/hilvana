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
6. **Smithery.** Desde el 31 de octubre de 2026 es solo un directorio, sin alojamiento. Baja prioridad: Hilvana es local, y Smithery está pensado sobre todo para servidores remotos.

Cada inscripción lleva los enlaces al repositorio, al release y al registro, nunca a una URL con datos de un usuario.

## Textos para las fichas

**Nombre:** Hilvana

**Una línea (en):** Private, local PDF workflows for AI agents: merge, sign, OCR, redact, compress and check KDP books. Files never leave your computer.

**Una línea (es):** Flujos de PDF privados y locales para agentes de IA: unir, firmar, OCR, tachar, comprimir y revisar libros para KDP. Tus archivos no salen de tu equipo.

**Descripción (en):**
Hilvana lets an AI agent work with your PDF and Word files without sending them anywhere. The agent sees only structure (pages, size, whether a file is scanned or protected), never content, and proposes a recipe: a short JSON list of steps such as merge, select pages, number, stamp, compress, redact, recognize text (Spanish and English) or prepare an Amazon KDP interior. Hilvana runs it on your machine, verifies the result against the recipe's goals, and asks before any step that removes information. It only reaches the folders you choose. Open source (MIT), with a web app and a CLI that run the same recipes.

**Descripción (es):**
Hilvana le permite a un agente de IA trabajar con tus PDF y documentos de Word sin enviarlos a ningún lado. El agente ve solo la estructura (páginas, tamaño, si el archivo está escaneado o protegido), nunca el contenido, y propone una receta: una lista corta de pasos en JSON, como unir, elegir páginas, numerar, sellar, comprimir, tachar, reconocer texto (español e inglés) o preparar un interior para Amazon KDP. Hilvana la ejecuta en tu equipo, comprueba el resultado contra las metas de la receta y pregunta antes de cualquier paso que borre información. Solo llega a las carpetas que eliges. Código abierto (MIT), con una web y una CLI que ejecutan las mismas recetas.

**Etiquetas:** pdf, privacy, local, ocr, redact, compress, word, kdp, documents

**Herramientas:** `pdf_list`, `pdf_inspect`, `kdp_check`, `word_to_pdf`, `recipe_plan`, `recipe_run`, `recipe_list` (si hay recetas guardadas)

**Línea para awesome-mcp-servers:**

```markdown
- [gethilvana/hilvana](https://github.com/gethilvana/hilvana) 📇 🏠 🍎 🪟 🐧 - Private, local PDF and Word workflows: merge, sign, OCR, redact, compress and check Amazon KDP books through verifiable recipes. Files never leave your computer.
```

(📇 TypeScript, 🏠 servicio local, 🍎 🪟 🐧 macOS, Windows y Linux, según la leyenda de esa lista.)

## Cómo medirlo

Las mismas señales públicas de la decisión D13: descargas de `hilvana-mcp` en npm, descargas del `.mcpb` en los releases de GitHub (`gh api repos/gethilvana/hilvana/releases`), estrellas, y la ficha en cada directorio. La extensión no envía telemetría.
