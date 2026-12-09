/** Runs the built `hilvana-mcp` binary as Claude Desktop does (stdio). Requires `npm run build`. */
import { describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { makePdf } from '../../core/test/helpers.js';

const BIN = fileURLToPath(new URL('../dist/main.js', import.meta.url));
const exec = (args: string[], env: NodeJS.ProcessEnv = {}) => new Promise<{ code: number; err: string; out: string }>((resolve) =>
  execFile(process.execPath, [BIN, ...args], { env: { ...process.env, HILVANA_ROOTS: '', HILVANA_ROOT: '', ...env } }, (e, out, err) => resolve({ code: e ? (e as { code?: number }).code ?? 1 : 0, out, err })));

describe('hilvana-mcp binary', { timeout: 60_000 }, () => {
  it('refuses to start without an authorized folder', async () => {
    const r = await exec([]);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/no folder authorized/);
  });

  it('fails clearly when the folder does not exist', async () => {
    const r = await exec(['--root', path.join(os.tmpdir(), 'no-existe-hilvana-xyz')]);
    expect(r.code).toBe(1);
  });

  it('prints help and version', async () => {
    expect((await exec(['--help'])).out).toMatch(/--root <folder>/);
    expect((await exec(['--version'])).out.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('serves tools over stdio with a folder from HILVANA_ROOTS', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hilvana-mcp-bin-'));
    await fs.writeFile(path.join(dir, 'x.pdf'), await makePdf(2));
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [BIN, '--lang', 'en'], env: { ...process.env, HILVANA_ROOTS: dir } as Record<string, string>, stderr: 'pipe' }));
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toContain('recipe_run');
    const listed = JSON.parse(((await client.callTool({ name: 'pdf_list', arguments: {} })) as { content: { text: string }[] }).content[0]!.text);
    expect(listed.files[0]).toMatchObject({ name: 'x.pdf', pages: 2 });
    await client.close();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('starts as the Claude Code plugin runs it: no arguments, folder and language in the environment', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hilvana plugin '));
    await fs.writeFile(path.join(dir, 'z.pdf'), await makePdf(3));
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [BIN], env: { ...process.env, HILVANA_ROOT: dir, HILVANA_ROOTS: '', HILVANA_LANG: 'en' } as Record<string, string>, stderr: 'pipe' }));
    const listed = JSON.parse(((await client.callTool({ name: 'pdf_list', arguments: {} })) as { content: { text: string }[] }).content[0]!.text);
    expect(listed.files[0]).toMatchObject({ name: 'z.pdf', pages: 3 });
    await client.close();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('starts as the directory plugin runs it: the project is its working folder, options as CLAUDE_PLUGIN_OPTION_*', async () => {
    const project = await fs.mkdtemp(path.join(os.tmpdir(), 'hilvana proyecto '));
    const extra = await fs.mkdtemp(path.join(os.tmpdir(), 'hilvana-extra-'));
    await fs.writeFile(path.join(project, 'p.pdf'), await makePdf(2));
    await fs.writeFile(path.join(extra, 'e.pdf'), await makePdf(1));
    const env = { ...process.env, HILVANA_PLUGIN: '1', HILVANA_ROOT: '', HILVANA_ROOTS: '', HILVANA_LANG: '', CLAUDE_PROJECT_DIR: '', CLAUDE_PLUGIN_OPTION_LANGUAGE: 'en', CLAUDE_PLUGIN_OPTION_EXTRA_FOLDERS: extra } as Record<string, string>;
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [BIN], cwd: project, env, stderr: 'pipe' }));
    const list = async (folder?: string) => JSON.parse(((await client.callTool({ name: 'pdf_list', arguments: folder ? { folder } : {} })) as { content: { text: string }[] }).content[0]!.text);
    expect((await list()).files[0]).toMatchObject({ name: 'p.pdf', pages: 2 });
    expect((await list(extra)).files.map((f: { name: string }) => f.name)).toEqual(['e.pdf']);
    const outside = (await client.callTool({ name: 'pdf_list', arguments: { folder: os.tmpdir() } })) as { isError?: boolean; content: { text: string }[] };
    expect(outside.isError).toBe(true);
    expect(outside.content[0]!.text).toMatch(/outside|allowed/i);
    await client.close();
    for (const d of [project, extra]) await fs.rm(d, { recursive: true, force: true });
  });

  it('takes folders as bare arguments too, as MCP bundles and the registry pass them', async () => {
    const a = await fs.mkdtemp(path.join(os.tmpdir(), 'hilvana-mcp-pos-'));
    const b = await fs.mkdtemp(path.join(os.tmpdir(), 'hilvana-mcp-pos-'));
    await fs.writeFile(path.join(b, 'y.pdf'), await makePdf(1));
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [BIN, '--lang', 'en', a, b], env: { ...process.env, HILVANA_ROOTS: '' } as Record<string, string>, stderr: 'pipe' }));
    const list = async (folder?: string) => JSON.parse(((await client.callTool({ name: 'pdf_list', arguments: folder ? { folder } : {} })) as { content: { text: string }[] }).content[0]!.text);
    expect((await list()).files).toEqual([]);
    expect((await list(b)).files.map((f: { name: string }) => f.name)).toEqual(['y.pdf']);
    await client.close();
    for (const d of [a, b]) await fs.rm(d, { recursive: true, force: true });
  });

  it('reads saved recipes from --recipes, and fails clearly when that folder does not exist', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hilvana-mcp-bin-'));
    const shelf = await fs.mkdtemp(path.join(os.tmpdir(), 'hilvana-recetas-bin-'));
    await fs.writeFile(path.join(shelf, 'numerar.json'), JSON.stringify({ version: 1, name: 'Numerar', steps: [{ op: 'numberPages' }] }));
    expect((await exec(['--root', dir, '--recipes', path.join(shelf, 'no-existe')])).err).toMatch(/Recipes folder not found/);
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [BIN, '--root', dir, '--recipes', shelf], env: { ...process.env, HILVANA_ROOTS: '' } as Record<string, string>, stderr: 'pipe' }));
    const listed = JSON.parse(((await client.callTool({ name: 'recipe_list', arguments: {} })) as { content: { text: string }[] }).content[0]!.text);
    expect(listed.recipes.map((r: { id: string }) => r.id)).toEqual(['numerar']);
    await client.close();
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(shelf, { recursive: true, force: true });
  });
});
