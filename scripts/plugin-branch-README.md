# Hilvana plugin (built)

This branch is generated: do not edit it. Each release of [gethilvana/hilvana](https://github.com/gethilvana/hilvana)
adds one commit here (`.github/workflows/release.yml`, job `plugin-branch`).

`plugins/hilvana` is the Claude plugin as Anthropic's plugin directory installs it: the skill and
manifest from `main`, plus the MCP server bundled into `server/lib` (no file over 5 MiB), started by
`server/hilvana-mcp.mjs`, with the files it reads at run time in `server/assets` (pdf.js and JPEG WebAssembly, fonts, the OCR engine and
its Spanish and English models). `.mcp.json` runs it with `node ${CLAUDE_PLUGIN_ROOT}/server/hilvana-mcp.mjs`.

- Built by `scripts/plugin-bundle.mjs` and checked by `scripts/plugin-smoke.mjs` from the tagged commit.
- The server's source is `packages/mcp`, `packages/recipes`, `packages/office` and `packages/core` on `main`.
- Bundled libraries and their licenses: `plugins/hilvana/server/THIRD_PARTY_NOTICES.txt`; fonts carry
  their own licenses in `server/assets/fonts/<family>/`.
- The server reads and writes only inside the project (its working directory, or `CLAUDE_PROJECT_DIR`)
  and the extra folders the person sets, and makes no network requests.

To use Hilvana without the directory, the marketplace on `main` installs the same skill with the server
from npm: `/plugin marketplace add gethilvana/hilvana`.
