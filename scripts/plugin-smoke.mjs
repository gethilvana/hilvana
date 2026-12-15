// Starts the bundled plugin server the way Claude Code does and uses each kind of tool, from a copy
// outside this checkout so nothing can be found in node_modules: the bundle must carry everything.
//   node scripts/plugin-smoke.mjs <plugin folder>      (after node scripts/plugin-bundle.mjs)
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = path.resolve(process.argv[2] ?? path.join(root, 'dist-plugin', 'plugins', 'hilvana'));
const work = mkdtempSync(path.join(tmpdir(), 'hilvana-plugin-'));
const plugin = path.join(work, 'plugin');
const project = path.join(work, 'project');
cpSync(source, plugin, { recursive: true });
const fixtures = path.join(root, 'packages/web/e2e/fixtures');
for (const f of ['factura-octubre.pdf', 'contrato.docx', 'escaneo.pdf']) cpSync(path.join(fixtures, f), path.join(project, f));

// .mcp.json as Claude Code reads it: ${CLAUDE_PLUGIN_ROOT} and ${user_config.*} substituted.
const config = JSON.parse(readFileSync(path.join(plugin, '.mcp.json'), 'utf8')).mcpServers.hilvana;
const sub = (s) => s.replaceAll('${CLAUDE_PLUGIN_ROOT}', plugin).replace('${user_config.language}', 'en').replace('${user_config.extra_folders}', '');
const transport = new StdioClientTransport({
  command: config.command,
  args: config.args.map(sub),
  cwd: project,
  env: { PATH: process.env.PATH, CLAUDE_PROJECT_DIR: project, CLAUDE_PLUGIN_ROOT: plugin, ...Object.fromEntries(Object.entries(config.env).map(([k, v]) => [k, sub(v)])) },
  stderr: 'pipe',
});
const client = new Client({ name: 'plugin-smoke', version: '1' });
let failed = false;
const check = async (label, name, args, ok) => {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content?.[0]?.text ?? '';
  const good = !res.isError && ok(text);
  if (!good) failed = true;
  console.log(`${good ? 'ok  ' : 'FAIL'} ${label}${good ? '' : `: ${text.slice(0, 300)}`}`);
};
try {
  await client.connect(transport);
  const tools = (await client.listTools()).tools.map((t) => t.name);
  console.log(`tools: ${tools.join(', ')}`);
  await check('lists the project', 'pdf_list', {}, (t) => t.includes('factura-octubre.pdf'));
  await check('reads a PDF (pdf.js)', 'pdf_inspect', { path: 'factura-octubre.pdf' }, (t) => t.includes('"pageCount": 2'));
  await check('Word to PDF (fonts)', 'word_to_pdf', { path: 'contrato.docx' }, () => existsSync(path.join(project, 'contrato.pdf')));
  await check('PDF to Word', 'pdf_to_word', { path: 'factura-octubre.pdf' }, () => existsSync(path.join(project, 'factura-octubre.docx')));
  await check('PDF to Excel', 'pdf_to_excel', { path: 'factura-octubre.pdf' }, () => existsSync(path.join(project, 'factura-octubre.xlsx')));
  await check('OCR and JPEG compression (WebAssembly, models)', 'recipe_run', {
    files: [{ path: 'escaneo.pdf' }], output: 'escaneo-ocr.pdf',
    recipe: { version: 1, steps: [{ op: 'ocr', language: 'spa' }, { op: 'compress', level: 'max' }] },
  }, (t) => t.includes('"ran": true'));
  await check('KDP check', 'kdp_check', { path: 'factura-octubre.pdf', binding: 'paperback', trim: '6x9' }, (t) => t.includes('KDP_'));
  const outside = await client.callTool({ name: 'pdf_inspect', arguments: { path: path.join(work, 'plugin', 'icon.svg') } });
  if (!outside.isError) { failed = true; console.log('FAIL reads a file outside the project'); } else console.log('ok   refuses files outside the project');
} finally {
  await client.close().catch(() => {});
  rmSync(work, { recursive: true, force: true });
}
if (failed) process.exit(1);
console.log('Plugin server works from its own files.');
