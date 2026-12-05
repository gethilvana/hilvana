# Plugin de Claude Code · Claude Code plugin

`plugins/hilvana` es un plugin de Claude Code con dos piezas:

- **El servidor MCP** (`.mcp.json`): `npx -y hilvana-mcp@<versión>`, la misma versión del repositorio, con la carpeta del proyecto (`${CLAUDE_PROJECT_DIR}`) autorizada. En la configuración del plugin se elige el idioma de los mensajes y se pueden agregar otras carpetas (`extra_folders`, separadas por `:`, o `;` en Windows).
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

## Notas · Notes

- **Windows:** el plugin llama `npx` directamente. Si el servidor no arranca, configúralo a mano con `"command": "cmd"` y `"/c", "npx"` como primeros argumentos (ver el README).
- **Versión fija:** el plugin fija la versión de `hilvana-mcp`. Quien lo instaló recibe la nueva cuando cambia la versión del plugin, en cada release.
