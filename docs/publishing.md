# Publicar en npm

Los cinco paquetes se publican solos desde GitHub Actions cuando se sube una etiqueta de versión (`v0.1.0`). Cada versión queda con **procedencia** (*provenance*): npm muestra que se construyó desde este repositorio y este flujo, no desde un computador cualquiera.

| Paquete | Para qué |
|---|---|
| `@hilvana/core` | Motor PDF |
| `@hilvana/office` | Word → PDF |
| `@hilvana/recipes` | Recetas |
| `hilvana` | CLI (`npx hilvana ...`) |
| `hilvana-mcp` | Servidor MCP (`npx -y hilvana-mcp ...`) |

## Una sola vez

1. **Cuenta de npm.** Crea una en npmjs.com y activa la verificación en dos pasos (*Account → Two-Factor Authentication*, modo "Authorization and writes").
2. **Organización `hilvana`.** En npmjs.com: *Add Organization* → nombre `hilvana` → plan gratuito (paquetes públicos). Es la que permite publicar `@hilvana/...`.
   - Si el nombre ya estuviera tomado, usa `gethilvana` y cambia `@hilvana/` por `@gethilvana/` en los `package.json` (Claude puede hacerlo).
3. **Publicación de confianza (*trusted publishing*).** No se guarda ningún token: GitHub Actions obtiene una credencial de un solo uso en cada publicación. En npmjs.com, para **cada uno** de los cinco paquetes: *Settings → Trusted Publisher → GitHub Actions* y llena:

   | Campo | Valor |
   |---|---|
   | Organization or user | `gethilvana` |
   | Repository | `hilvana` |
   | Workflow filename | `release.yml` |
   | Environment name | (vacío) |

   En **Allowed actions**, marca **Allow npm publish** (deja *Allow npm dist-tag* sin marcar). Sin esa casilla, el *trusted publisher* solo puede preparar versiones (`npm stage publish`), y el flujo de publicación falla con `E404` o `ENEEDAUTH`.

   Luego, en la misma página, *Publishing access → Require two-factor authentication and disallow tokens*.

   Para comprobar la configuración sin publicar: **Actions → Release → Run workflow**. Cada paquete debe responder `HTTP 201`.
   - npm solo permite configurarlo en paquetes que ya existen. Para un paquete **nuevo**, publícalo una vez con un token granular temporal (*Read and write*, *Bypass 2FA*, vencimiento corto, secreto `NPM_TOKEN` con `NODE_AUTH_TOKEN` en el paso de publicar), configura el *trusted publisher* y borra el token y el secreto.

## Cada versión

1. Cambia `version` en los cinco `package.json` y en las dependencias internas (`"@hilvana/core": "0.2.0"`, etc.), y también en `server.json` (las dos entradas) y en `packages/mcp/manifest.json`. Después corre `npm run build && node scripts/plugin.mjs`, que pone la versión en el plugin de Claude Code (`plugins/hilvana`) y regenera su skill. Dos pruebas (`packages/mcp/test/distribution.test.ts` y `plugin.test.ts`) fallan si algo queda atrás. Claude puede hacerlo.
2. Une los cambios a `main`.
3. Crea la etiqueta, desde GitHub (*Releases → Draft a new release → Choose a tag: v0.2.0*) o en la terminal:
   ```bash
   git tag v0.2.0 && git push origin v0.2.0
   ```
4. El flujo *Release* compila, corre las pruebas y la política de licencias, verifica que la etiqueta coincida con las versiones y publica en npm en orden.
5. Después, el mismo flujo (trabajo `distribute`):
   - arma la extensión de Claude Desktop (`hilvana-mcp-<versión>.mcpb`) con `scripts/build-mcpb.mjs`;
   - la instala como lo haría Claude Desktop y la usa (`scripts/mcpb-smoke.mjs`: herramientas y un OCR sin conexión);
   - la adjunta al release de GitHub con su `.sha256`;
   - completa `server.json` con la versión y el SHA-256 y publica en el [registro oficial de MCP](https://registry.modelcontextprotocol.io) como `io.github.gethilvana/hilvana`.

   El registro se autentica con OIDC de GitHub Actions: no hay token ni secreto que configurar. Comprueba que el paquete de npm tenga `mcpName`, así que siempre va después de npm.

## Instalar

- **Claude Desktop, con la extensión:** descarga `hilvana-mcp-<versión>.mcpb` del release y ábrelo. Claude Desktop pide las carpetas que Hilvana puede usar y el idioma. La extensión trae todo, incluido el OCR, y usa el Node.js de Claude Desktop.
- **Cualquier cliente MCP, con npx:**
  ```json
  { "mcpServers": { "hilvana": { "command": "npx", "args": ["-y", "hilvana-mcp", "--lang", "es", "C:/Users/Gooni/OneDrive/Documentos/PDFs"] } } }
  ```
  Las carpetas pueden ir sueltas (como arriba) o con `--root`.

Para armar la extensión en tu equipo: `npm run build && node scripts/build-mcpb.mjs` (queda en `dist-mcpb/`).

Directorios y textos para inscribir el servidor: [`docs/distribucion-mcp.md`](distribucion-mcp.md).
