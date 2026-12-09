// Hilvana MCP server, bundled for the Claude plugin. Source: https://github.com/gethilvana/hilvana
// Version 0.29.19. MIT license; bundled libraries are listed in THIRD_PARTY_NOTICES.txt.
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url));
process.env.HILVANA_ASSETS ||= path.join(here, 'assets');
process.env.HILVANA_VERSION ||= "0.29.19";
process.env.HILVANA_PLUGIN ||= '1';
await import('./lib/main.mjs');
