# Plugin de Claude Code · Claude Code plugin

`plugins/hilvana` es un plugin de Claude Code con dos piezas:

- **El servidor MCP** (`.mcp.json`): `npx -y hilvana-mcp@<versión>`, la misma versión del repositorio, sin más argumentos. La carpeta del proyecto, las carpetas extra y el idioma van por el entorno (`HILVANA_ROOT`, `HILVANA_ROOTS`, `HILVANA_LANG`), porque el directorio de Anthropic pide un comando simple, sin variables. En la configuración del plugin se elige el idioma y se pueden agregar carpetas (`extra_folders`, separadas por `:`, o `;` en Windows).
- **La skill `pdf-recipes`** (`skills/pdf-recipes/SKILL.md`): cómo trabajar con Hilvana. Revisar antes de planear, la receta más pequeña, mostrar el plan, pedir permiso antes de un paso destructivo y contar el resultado tal como fue (metas sin cumplir, tamaño no alcanzado, «sin cambios»). También tiene las reglas de privacidad: nada del contenido pasa por el chat y nunca una contraseña. Si el servidor no está, usa la CLI (`npx -y hilvana@<versión>`).

El repositorio también es un marketplace (`.claude-plugin/marketplace.json`):

```
/plugin marketplace add gethilvana/hilvana
/plugin install hilvana@hilvana
```

## Cómo se mantiene al día · Keeping it current

Una parte de la skill se genera desde el código: la lista de pasos sale del esquema de recetas, y la de pasos destructivos y con secretos sale de `DESTRUCTIVE_OPS` y `SECRET_OPS`. La versión del plugin, la de `hilvana-mcp` y la de los ejemplos de la CLI siguen a `packages/mcp/package.json`.

```bash
npm run build && node scripts/plugin.mjs           # escribe lo generado
node scripts/plugin.mjs --check                    # falla si algo quedó atrás
claude plugin validate plugins/hilvana             # el manifiesto, como lo lee Claude Code
claude plugin validate .                           # el marketplace
```

`packages/mcp/test/plugin.test.ts` comprueba lo mismo en CI, más dos cosas:

- que cada paso JSON de los ejemplos de la skill pase el esquema;
- que la skill conserve sus reglas de privacidad.

## La skill sin el plugin · The skill on its own

`skills/pdf-recipes` es una carpeta de skill normal (un `SKILL.md` con `name` y `description`), así que se puede usar sin el plugin, en otros agentes que lean skills. Sin el servidor MCP trabaja con la CLI. La primera vez, `npx` descarga el paquete de npm; después nada sale del equipo.

## Directorio de Anthropic · Anthropic's directory

El [directorio](https://claude.ai/directory) es el catálogo de plugins de claude.ai y Cowork. Un plugin publicado ahí también se carga en Claude Code (como `hilvana@synced`). Lo publica Jorge, porque requiere un plan pago de claude.ai.

**El directorio no instala el plugin de `main`.** Su validador (diciembre de 2026) rechaza un comando que descarga un paquete y lo ejecuta (`npx hilvana-mcp`): todo lo que un plugin arranca debe estar dentro del plugin. Por eso hay una segunda versión del plugin, con el servidor adentro, en la rama **`plugin`**:

- `scripts/plugin-bundle.mjs` empaqueta `hilvana-mcp` y todo lo que importa en `server/lib/` (sin minificar, para que se pueda revisar), partido en archivos de menos de 5 MiB, el máximo por archivo que acepta el directorio; `server/hilvana-mcp.mjs` es un lanzador pequeño que los carga. También copia a `server/assets` lo que lee al correr: el WebAssembly de pdf.js y de MozJPEG, las fuentes, el motor de OCR y los modelos de español e inglés. Unos 24 MB. Las licencias de lo empaquetado quedan en `server/THIRD_PARTY_NOTICES.txt`. Si algún archivo pasa de 5 MiB, el script falla.
- Su `.mcp.json` corre `node ${CLAUDE_PLUGIN_ROOT}/server/hilvana-mcp.mjs`. Las opciones del plugin llegan como `CLAUDE_PLUGIN_OPTION_LANGUAGE` y `CLAUDE_PLUGIN_OPTION_EXTRA_FOLDERS`, los nombres que pide el directorio; la carpeta del proyecto es `CLAUDE_PROJECT_DIR` (Claude Code se la pasa a los servidores MCP) o, si falta, la carpeta de trabajo.
- `scripts/plugin-smoke.mjs` lo arranca como Claude Code, desde una copia sin `node_modules`, y usa cada tipo de herramienta. En CI corre en Linux, macOS y Windows (`plugin-install`).
- En cada release, el trabajo `plugin-branch` de `release.yml` lo construye desde el tag y agrega un commit a la rama `plugin` (nunca la reescribe).

Para enviarlo:

1. Portal de desarrolladores: https://claude.ai/directory/manage → **Submit new** → **Plugin bundle**.
2. En **Fuente**: repositorio `gethilvana/hilvana`, carpeta `plugins/hilvana`, rama **`plugin`**.
3. **Validar.** Lo que queda:
   - **«MCP servers that run on the user's computer only from Verified organizations»** (bloqueante): no se arregla en el código. Hay que pedir el estado Verified en el portal (**Help and appeals** → **Request verified**), o enviar y apelar: el servidor es local a propósito, para que los documentos no salgan del equipo.
   - **El servidor empaquetado queda para revisión humana**, no se rechaza.
   - **`icon`** y **servidor local (stdio)**: avisos informativos.

El marketplace de `main` (`/plugin marketplace add gethilvana/hilvana`) sigue usando `npx -y hilvana-mcp@<versión>`: es más liviano y no necesita la revisión del directorio. Los dos instalan la misma skill y el mismo servidor.

## Notas · Notes

- **Windows:** el plugin llama `npx` directamente. Si el servidor no arranca, configúralo a mano con `"command": "cmd"` y `"/c", "npx"` como primeros argumentos (ver el README).
- **Versión fija:** el plugin fija la versión de `hilvana-mcp`. Quien lo instaló recibe la nueva cuando cambia la versión del plugin, en cada release.
