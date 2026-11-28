#!/usr/bin/env node
// Installs a built .mcpb the way Claude Desktop does (unzip, expand the manifest's arguments) and uses it:
// the tools it lists must match the manifest, and it must recognize a scan with the OCR data it carries.
//   node scripts/mcpb-smoke.mjs dist-mcpb/hilvana-mcp-<version>.mcpb
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundle = path.resolve(process.argv[2] ?? '');
const work = mkdtempSync(path.join(tmpdir(), 'hilvana-mcpb-smoke-'));
const fail = (msg) => { throw new Error(msg); };
try {
  const ext = path.join(work, 'extension');
  const folder = path.join(work, 'Mis PDFs');
  // Quoted for Windows, where npx runs through the shell.
  const q = (a) => (process.platform === 'win32' ? `"${a}"` : a);
  execFileSync('npx', ['--yes', '@anthropic-ai/mcpb@2.1.2', 'unpack', q(bundle), q(ext)], { stdio: 'ignore', shell: process.platform === 'win32' });
  mkdirSync(folder);
  copyFileSync(path.join(root, 'packages/web/e2e/fixtures/escaneo-ocr.pdf'), path.join(folder, 'escaneo.pdf'));

  // What Claude Desktop runs: ${__dirname} is the extension, a "multiple" directory expands in place.
  const manifest = JSON.parse(readFileSync(path.join(ext, 'manifest.json'), 'utf8'));
  const config = { lang: 'en', folders: [folder] };
  const args = manifest.server.mcp_config.args.flatMap((a) => {
    const whole = /^\$\{user_config\.(\w+)\}$/.exec(a);
    if (whole) return config[whole[1]];
    return a.replace('${__dirname}', ext);
  });
  if (manifest.server.mcp_config.command !== 'node') fail('the bundle must use the Node.js that ships with Claude Desktop');

  const client = new Client({ name: 'mcpb-smoke', version: '0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args, env: { PATH: process.env.PATH ?? '', HILVANA_ROOTS: '' }, stderr: 'inherit' }));
  const listed = (await client.listTools()).tools.map((t) => t.name).sort();
  const declared = manifest.tools.map((t) => t.name).filter((n) => n !== 'recipe_list').sort();
  if (JSON.stringify(listed) !== JSON.stringify(declared)) fail(`tools ${listed} do not match the manifest ${declared}`);

  const call = async (name, args) => {
    const r = await client.callTool({ name, arguments: args });
    const text = r.content[0].text;
    if (r.isError) fail(`${name}: ${text}`);
    return JSON.parse(text);
  };
  const files = (await call('pdf_list', {})).files;
  if (files[0]?.name !== 'escaneo.pdf') fail(`pdf_list: ${JSON.stringify(files)}`);
  const run = await call('recipe_run', { recipe: { version: 1, steps: [{ op: 'ocr', language: 'spa' }] }, files: [{ path: 'escaneo.pdf' }], output: 'escaneo-buscable.pdf' });
  await client.close();
  const ocr = JSON.stringify(run);
  if (!/escaneo-buscable\.pdf/.test(ocr)) fail(`recipe_run: ${ocr.slice(0, 400)}`);
  console.log(`ok: ${path.basename(bundle)} lists ${listed.length} tools and ran OCR offline (${run.notes?.join(' ') ?? ''})`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
