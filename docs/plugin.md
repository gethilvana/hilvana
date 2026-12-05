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

El [directorio](https://claude.ai/directory) es el catálogo de plugins de claude.ai y Cowork. Un plugin publicado ahí también se carga en Claude Code (como `hilvana@synced`). Lo publica Jorge, porque requiere un plan pago de claude.ai:

1. Abre el portal de desarrolladores: https://claude.ai/directory/manage → **Submit new** → **Plugin bundle**.
2. En **Source**, pon el repositorio `gethilvana/hilvana`, la carpeta del plugin `plugins/hilvana` y la rama `main`.
3. Pulsa **Validate**. Si sale algo marcado **Blocking**, hay que corregirlo y pulsar **Re-validate**. Se espera un aviso para revisión humana, **Runs a pinned npx package**: no es un rechazo, porque todo paquete que `npx` descarga lo revisa una persona.
4. Envía el plugin. Cada versión nueva (cada release, que sube la versión del plugin) pasa por el escaneo de seguridad antes de publicarse.

Lo que ya cumple, con su prueba (`packages/mcp/test/plugin.test.ts`):

- **README** de más de 40 palabras en la carpeta del plugin, con lo que corre, descarga y envía.
- **Licencia** MIT en el manifiesto e ícono (`icon.svg`) dentro del plugin.
- **Versión exacta** en `npx`, sin `@latest`.
- **Comando sin variables:** todo va por el entorno.
- **Sin credenciales ni registros de paquetes propios.**
- **Validación estricta:** pasa `claude plugin validate --strict` (en la CLI de Claude Code).

En claude.ai y Cowork, la skill funciona sin el servidor: usa la CLI con `npx`. Que el servidor MCP local corra ahí depende de cada app. Revisa la [tabla de componentes por app](https://claude.com/docs/plugins/platform-support) antes de anunciarlo como «funciona en todas partes».

## Notas · Notes

- **Windows:** el plugin llama `npx` directamente. Si el servidor no arranca, configúralo a mano con `"command": "cmd"` y `"/c", "npx"` como primeros argumentos (ver el README).
- **Versión fija:** el plugin fija la versión de `hilvana-mcp`. Quien lo instaló recibe la nueva cuando cambia la versión del plugin, en cada release.
