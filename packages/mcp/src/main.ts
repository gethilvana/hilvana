#!/usr/bin/env node
import path from 'node:path';
import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { FolderGuard } from './fsguard.js';
import { VERSION, createServer } from './server.js';
import { DEFAULT_RECIPES_FOLDER, RecipeShelf } from './recipes.js';

const HELP = `hilvana-mcp ${VERSION}: MCP server for private, local PDF workflows.

Usage:
  hilvana-mcp --root <folder> [--root <folder> ...] [--recipes <folder>] [--lang es|en] [--engine auto|native|libreoffice]
  hilvana-mcp <folder> [<folder> ...] [options]

Only files inside the given folders can be read or written.
You can also set HILVANA_ROOTS (separated by "${path.delimiter}"), and HILVANA_ROOT for one folder
(no separator, so any path works). HILVANA_LANG (es|en) stands for --lang.

Saved recipes (.json, as the web app exports them) are read from --recipes, HILVANA_RECIPES,
or ${DEFAULT_RECIPES_FOLDER} when it exists. That folder is only read, and only for recipes.
`;

async function main() {
  const { values, positionals } = parseArgs({
    // Folders can also be given bare, as MCP bundles (.mcpb) and the MCP registry pass them.
    allowPositionals: true,
    options: {
      root: { type: 'string', multiple: true },
      lang: { type: 'string' },
      engine: { type: 'string' },
      recipes: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.help) return void process.stdout.write(HELP);
  if (values.version) return void process.stdout.write(VERSION + '\n');

  // Plugins pass folders and the language through the environment, so the command stays a plain one.
  // The Claude plugin directory names a plugin's options CLAUDE_PLUGIN_OPTION_<NAME>, and the project
  // is the server's working directory (Claude Code starts it there); CLAUDE_PROJECT_DIR when it is set.
  const env = process.env;
  const plugin = env.HILVANA_PLUGIN === '1';
  const projectRoot = env.HILVANA_ROOT || (plugin ? env.CLAUDE_PROJECT_DIR || process.cwd() : undefined);
  const extra = env.HILVANA_ROOTS || env.CLAUDE_PLUGIN_OPTION_EXTRA_FOLDERS;
  const roots = [...(values.root ?? []), ...positionals, ...(projectRoot ? [projectRoot] : []), ...(extra?.split(path.delimiter).filter(Boolean) ?? [])];
  if (roots.length === 0) {
    process.stderr.write('hilvana-mcp: no folder authorized. Pass --root <folder> or set HILVANA_ROOTS.\n');
    process.exit(2);
  }
  const langOption = values.lang ?? (env.HILVANA_LANG || env.CLAUDE_PLUGIN_OPTION_LANGUAGE);
  const lang = langOption === 'en' ? 'en' : langOption === 'es' ? 'es' : undefined;
  const guard = await FolderGuard.create(roots);
  const engine = values.engine === 'native' || values.engine === 'libreoffice' ? values.engine : 'auto';
  const recipes = await RecipeShelf.open(values.recipes ?? (process.env.HILVANA_RECIPES || undefined));
  const server = createServer(guard, { lang, engine, recipes });
  await server.connect(new StdioServerTransport());
  // stdout carries the protocol; diagnostics go to stderr.
  process.stderr.write(`hilvana-mcp ${VERSION} ready. Allowed folders: ${guard.roots.join(', ')}${recipes ? `. Saved recipes: ${recipes.folder}` : ''}\n`);
}

main().catch((err) => {
  process.stderr.write(`hilvana-mcp: ${(err as Error).message}\n`);
  process.exit(1);
});
