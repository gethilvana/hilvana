# hilvana-mcp

**Verifiable PDF recipes for AI agents, run on your machine.** Describe the result; the agent proposes a recipe (merge, sign, number, compress, redact, OCR, prepare an Amazon KDP interior…), Hilvana checks it against your real files, asks before any step that removes information, runs it locally and verifies the goals at the end. Files never leave your computer, and the agent only sees structure, never content.

**Claude Desktop:** download `hilvana-mcp-<version>.mcpb` from the [latest release](https://github.com/gethilvana/hilvana/releases/latest) and open it. Claude Desktop asks which folders Hilvana may use; the extension ships everything it needs, OCR included, and runs on Claude Desktop's own Node.js.

**Any MCP client:**

```json
{
  "mcpServers": {
    "hilvana": { "command": "npx", "args": ["-y", "hilvana-mcp", "--lang", "es", "/path/to/your/PDFs"] }
  }
}
```

Folders can be given bare (as above, one or more) or with `--root`. They can also come from the environment: `HILVANA_ROOTS` (several, separated by `:`, or `;` on Windows) or `HILVANA_ROOT` (one). `HILVANA_LANG` stands for `--lang`.

**Claude Code plugin:** `/plugin marketplace add gethilvana/hilvana`, then `/plugin install hilvana@hilvana`. It adds a skill that teaches the agent the workflow. Listed in the [official MCP registry](https://registry.modelcontextprotocol.io) as `io.github.gethilvana/hilvana`.

Tools: `pdf_list`, `pdf_inspect`, `kdp_check`, `word_to_pdf`, `recipe_plan`, `recipe_run` · Resource: `hilvana://recipe-schema` · MIT

`pdf_inspect` returns structure only: which metadata fields are set (`metadataFields`), never their values.

**Saved recipes:** put recipe `.json` files (as the web app exports them from *My recipes*) in `~/.hilvana/recetas`, or pass `--recipes <folder>` (or `HILVANA_RECIPES`). The agent then gets `recipe_list`, a `hilvana://recipes/{id}` resource per recipe, and can run one with `saved: "<id>"` in `recipe_plan` and `recipe_run`. The folder is only read; passwords in a hand-written recipe are never shown, and recipes that need one are refused.
