import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { FolderGuard } from '../src/fsguard.js';
import { createServer } from '../src/server.js';
import { TINY_PNG, makePdf, sampleForm } from '../../core/test/helpers.js';
import { sampleContract } from '../../office/test/fixtures.js';

let dir: string;
let outside: string;
let client: Client;
let hasSymlink = true;

type ToolResult = { isError?: boolean; content: { type: string; text: string }[] };
const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as ToolResult;
const json = (r: ToolResult) => JSON.parse(r.content[0]!.text);

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hilvana-mcp-'));
  outside = await fs.mkdtemp(path.join(os.tmpdir(), 'hilvana-outside-'));
  await fs.writeFile(path.join(dir, 'a.pdf'), await makePdf(2, { author: 'Ana' }));
  await fs.writeFile(path.join(dir, 'b.pdf'), await makePdf(3));
  await fs.writeFile(path.join(dir, 'firma.png'), TINY_PNG);
  await fs.writeFile(path.join(dir, 'contrato.docx'), await sampleContract());
  await fs.writeFile(path.join(outside, 'secret.pdf'), await makePdf(1));
  // Windows CI runners usually cannot create symlinks without admin rights.
  await fs.symlink(path.join(outside, 'secret.pdf'), path.join(dir, 'link.pdf')).catch(() => { hasSymlink = false; });

  const server = createServer(await FolderGuard.create([dir]), { lang: 'en', engine: 'native' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([server.connect(a), client.connect(b)]);
});

afterAll(async () => {
  await client?.close();
  await fs.rm(dir, { recursive: true, force: true });
  await fs.rm(outside, { recursive: true, force: true });
});

describe('hilvana-mcp', () => {
  it('exposes the tools and the recipe schema', async () => {
    const tools = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(tools).toEqual(['kdp_check', 'pdf_inspect', 'pdf_list', 'pdf_to_excel', 'pdf_to_word', 'recipe_plan', 'recipe_run', 'word_to_pdf']);
    const res = await client.readResource({ uri: 'hilvana://recipe-schema' });
    expect((res.contents[0] as { text: string }).text).toContain('"steps"');
  });

  it('tells agents every step, the one-step tasks, and why there is no text extraction', async () => {
    const text = client.getInstructions() ?? '';
    for (const op of ['sanitize', 'flatten', 'crop', 'fillForm', 'kdpPrepare', 'signDigital']) expect(text).toContain(op);
    expect(text).toContain('{"op":"sanitize"}');
    expect(text).toMatch(/deliberately no tool that returns page text/);
    expect(text).toContain('pdf_to_word');
    expect(text).toContain('pdf_to_excel');
    expect(text).toMatch(/Destructive steps \(.*redact.*sanitize/);
    const tools = (await client.listTools()).tools;
    const run = tools.find((t) => t.name === 'recipe_run')!;
    // Glama review: pdf_inspect and kdp_check overlap; each says when to use the other.
    expect(tools.find((t) => t.name === 'pdf_inspect')!.description).toMatch(/use kdp_check instead/);
    expect(tools.find((t) => t.name === 'kdp_check')!.description).toMatch(/^Only for a book interior.*use pdf_inspect/);
    expect(run.description).toContain('{"op":"sanitize"}');
  });

  // Audit 2026-11-24, finding 5: metadata values (a title, an author) can be as confidential as the text.
  it('pdf_inspect says which metadata fields are set, never their values', async () => {
    const res = json(await call('pdf_inspect', { path: 'a.pdf' }));
    expect(res.metadataFields).toContain('author');
    expect(res.metadata).toBeUndefined();
    expect(JSON.stringify(res)).not.toContain('Ana');
  });

  it('checks a PDF for Amazon KDP without reading its text', async () => {
    const res = json(await call('kdp_check', { path: 'b.pdf', binding: 'paperback', trim: '8.5x11', lang: 'en' }));
    expect(res.ok).toBe(false);
    expect(res.issues.map((i: { code: string }) => i.code)).toContain('KDP_PAGE_COUNT_LOW');
    expect(res.summary[0]).toMatch(/KDP needs at least 24/);
  });

  it('lists regular files with page counts and skips symlinks', async () => {
    const res = json(await call('pdf_list', {}));
    expect(res.files.map((f: { name: string; pages?: number }) => [f.name, f.pages])).toEqual([
      ['a.pdf', 2], ['b.pdf', 3], ['contrato.docx', undefined], ['firma.png', undefined],
    ]);
  });

  it('refuses paths outside the allowed folders, including through symlinks', async () => {
    expect((await call('pdf_inspect', { path: path.join(outside, 'secret.pdf') })).isError).toBe(true);
    if (!hasSymlink) return;
    const viaLink = await call('pdf_inspect', { path: 'link.pdf' });
    expect(viaLink.isError).toBe(true);
    expect(viaLink.content[0]!.text).toMatch(/Outside the allowed folders/);
  });

  it('plans without writing anything', async () => {
    const before = await fs.readdir(dir);
    const res = json(await call('recipe_plan', {
      recipe: { version: 1, steps: [{ op: 'merge' }, { op: 'sign', image: 'firma.png' }] },
      files: [{ path: 'a.pdf' }, { path: 'b.pdf' }, { path: 'firma.png' }],
    }));
    expect(res.ok).toBe(true);
    expect(res.steps).toHaveLength(2);
    expect(await fs.readdir(dir)).toEqual(before);
  });

  it('runs a recipe into a new file and verifies goals', async () => {
    const res = json(await call('recipe_run', {
      recipe: { version: 1, steps: [{ op: 'merge' }, { op: 'numberPages' }, { op: 'sign', image: 'firma.png' }], goals: { pageCount: 5 } },
      files: [{ path: 'a.pdf' }, { path: 'b.pdf' }, { path: 'firma.png' }],
      output: 'out.pdf',
    }));
    expect(res).toMatchObject({ ran: true, pageCount: 5, allGoalsMet: true });
    expect((await fs.stat(path.join(dir, 'out.pdf'))).size).toBeGreaterThan(0);
  });

  it('writes each part of a split into the output folder', async () => {
    await fs.mkdir(path.join(dir, 'partes'));
    const res = json(await call('recipe_run', {
      recipe: { version: 1, steps: [{ op: 'merge' }, { op: 'split', ranges: ['1-2', '3-last'] }], output: { filename: 'lote' } },
      files: [{ path: 'a.pdf' }, { path: 'b.pdf' }],
      output: 'partes',
    }));
    expect(res.ran).toBe(true);
    expect(res.outputs.map((o: { pageCount: number }) => o.pageCount)).toEqual([2, 3]);
    expect((await fs.readdir(path.join(dir, 'partes'))).sort()).toEqual(['lote-1-2.pdf', 'lote-3-last.pdf']);
  });

  it('requires an existing folder inside the allowed ones for a split', async () => {
    const recipe = { version: 1, steps: [{ op: 'split' }] };
    const missing = await call('recipe_run', { recipe, files: [{ path: 'a.pdf' }], output: 'no-existe' });
    expect(missing.content[0]!.text).toMatch(/Folder not found/);
    const aFile = await call('recipe_run', { recipe, files: [{ path: 'a.pdf' }], output: 'b.pdf' });
    expect(aFile.content[0]!.text).toMatch(/Not a folder/);
    const outside = await call('recipe_run', { recipe, files: [{ path: 'a.pdf' }], output: os.tmpdir() });
    expect(outside.content[0]!.text).toMatch(/Outside the allowed folders/);
  });

  it('writes no part when one of them would overwrite a file', async () => {
    await fs.mkdir(path.join(dir, 'partes2'));
    await fs.writeFile(path.join(dir, 'partes2', 'a-hilvana-2.pdf'), 'existing');
    const res = await call('recipe_run', { recipe: { version: 1, steps: [{ op: 'split' }] }, files: [{ path: 'a.pdf' }], output: 'partes2' });
    expect(res.content[0]!.text).toMatch(/already exists/);
    expect(await fs.readdir(path.join(dir, 'partes2'))).toEqual(['a-hilvana-2.pdf']);
  });

  it('runs a recipe on each document into a folder (batch)', async () => {
    await fs.mkdir(path.join(dir, 'lote'));
    const recipe = { version: 1, steps: [{ op: 'numberPages' }], output: { filename: '{name}-num' } };
    const files = [{ path: 'a.pdf' }, { path: 'b.pdf' }, { path: 'contrato.docx' }];
    const p = json(await call('recipe_plan', { recipe, files, each: true }));
    expect(p).toMatchObject({ ok: true, documents: ['a.pdf', 'b.pdf', 'contrato.docx'], outputCount: 3 });
    const res = json(await call('recipe_run', { recipe, files, output: 'lote', each: true }));
    expect(res).toMatchObject({ ran: true, succeeded: 3, failed: 0 });
    expect((await fs.readdir(path.join(dir, 'lote'))).sort()).toEqual(['a-num.pdf', 'b-num.pdf', 'contrato-num.pdf']);
    const named = await call('recipe_run', { recipe: { version: 1, steps: [{ op: 'merge', files: ['a.pdf'] }] }, files, output: 'lote', each: true });
    expect(named.isError).toBe(true);
    expect(named.content[0]!.text).toMatch(/BATCH_NAMED_FILES/);
  });

  it('names a batch with a counter, but refuses names built from document content (M3)', async () => {
    await fs.mkdir(path.join(dir, 'numerados'));
    const files = [{ path: 'a.pdf' }, { path: 'b.pdf' }];
    const ok = json(await call('recipe_run', { recipe: { version: 1, steps: [{ op: 'numberPages' }], output: { filename: 'doc-{n:2}-{pages}p' } }, files, output: 'numerados', each: true }));
    expect(ok).toMatchObject({ ran: true, succeeded: 2 });
    expect((await fs.readdir(path.join(dir, 'numerados'))).sort()).toEqual(['doc-01-2p.pdf', 'doc-02-3p.pdf']);
    for (const tool of ['recipe_plan', 'recipe_run']) {
      const res = await call(tool, { recipe: { version: 1, steps: [{ op: 'numberPages' }], output: { filename: '{name}-{field:cedula}' } }, files, output: 'numerados', each: true });
      expect(res.isError).toBe(true);
      expect(json(res).issues[0].code).toBe('CONTENT_IN_NAME');
      expect(res.content[0]!.text).toContain('{field:cedula}');
    }
  });

  it('refuses recipes that need a secret, but allows restricting use', async () => {
    const sign = { version: 1, steps: [{ op: 'signDigital', certificate: 'ana.p12' }] };
    const pw = { version: 1, steps: [{ op: 'protect', password: 'x' }] };
    for (const recipe of [sign, pw]) {
      for (const tool of ['recipe_plan', 'recipe_run']) {
        const res = await call(tool, { recipe, files: [{ path: 'a.pdf' }], output: 'secreto.pdf' });
        expect(res.isError).toBe(true);
        expect(json(res).issues[0].code).toBe('SECRET_NOT_ALLOWED');
        expect(res.content[0]!.text).toMatch(/Do not ask for it in the chat/);
      }
    }
    await expect(fs.stat(path.join(dir, 'secreto.pdf'))).rejects.toThrow();
    const res = json(await call('recipe_run', { recipe: { version: 1, steps: [{ op: 'protect', allowModify: false }] }, files: [{ path: 'a.pdf' }], output: 'restringido.pdf' }));
    expect(res.ran).toBe(true);
    expect(res.steps.at(-1)).toBe('1. Restrict use: no changes');
    expect(json(await call('pdf_inspect', { path: 'restringido.pdf' })).protection).toBe('permissions');
  });

  it('reports signatures in pdf_inspect and warns before changing a signed PDF', async () => {
    const { makeSignedPdf } = await import('../../core/test/helpers.js');
    await fs.writeFile(path.join(dir, 'firmado.pdf'), await makeSignedPdf(1));
    expect(json(await call('pdf_inspect', { path: 'firmado.pdf' })).signatures).toBe(1);
    const p = json(await call('recipe_plan', { recipe: { version: 1, steps: [{ op: 'numberPages' }] }, files: [{ path: 'firmado.pdf' }], lang: 'en' }));
    expect(p.warnings).toEqual(['"firmado.pdf" is digitally signed. The result is a new file and does not keep that signature. If the page shows a signature line written by another tool or an earlier version of Hilvana (such as "Digitally signed by…"), the copy will still show it although it is no longer a signature: keep and share the signed original.']);
  });

  it('opens PDFs with only restrictions, and never asks for passwords through the chat', async () => {
    const { readFile } = await import('node:fs/promises');
    const enc = (n: string) => readFile(new URL(`../../core/test/fixtures/encrypted/${n}`, import.meta.url));
    await fs.writeFile(path.join(dir, 'extracto.pdf'), await enc('permisos-aes256.pdf'));
    await fs.writeFile(path.join(dir, 'privado.pdf'), await enc('contrasena-aes256.pdf'));
    expect(json(await call('pdf_inspect', { path: 'extracto.pdf' }))).toMatchObject({ pageCount: 3, protection: 'permissions' });
    const locked = await call('pdf_inspect', { path: 'privado.pdf' });
    expect(locked.isError).toBe(true);
    expect(JSON.parse(locked.content[0]!.text)).toMatchObject({ code: 'PASSWORD_REQUIRED', hint: expect.stringContaining('Do not ask for it in the chat') });
    const p = json(await call('recipe_plan', { recipe: { version: 1, steps: [{ op: 'merge' }] }, files: [{ path: 'privado.pdf' }], lang: 'en' }));
    expect(p.hint).toMatch(/Do not ask for it in the chat/);
    const res = json(await call('recipe_run', { recipe: { version: 1, steps: [{ op: 'numberPages' }] }, files: [{ path: 'extracto.pdf' }], output: 'extracto-numerado.pdf' }));
    expect(res).toMatchObject({ ran: true, pageCount: 3 });
    expect(res.warnings[0]).toMatch(/had usage restrictions/);
    // The password field is not part of the tool's input: a file reference only has a path (and a name).
    const tools = await client.listTools();
    expect(JSON.stringify(tools.tools.find((x) => x.name === 'recipe_run')!.inputSchema)).not.toContain('password');
  });

  it('asks for confirmation before destructive steps', async () => {
    const args = {
      recipe: { version: 1, steps: [{ op: 'remove', pages: '1' }] },
      files: [{ path: 'b.pdf' }],
      output: 'trimmed.pdf',
    };
    const first = json(await call('recipe_run', args));
    expect(first).toMatchObject({ ran: false, needsConfirmation: true, destructiveSteps: [1] });
    await expect(fs.stat(path.join(dir, 'trimmed.pdf'))).rejects.toThrow();
    const second = json(await call('recipe_run', { ...args, confirm: true }));
    expect(second).toMatchObject({ ran: true, pageCount: 2 });
  });

  it('never overwrites inputs or existing files', async () => {
    const recipe = { version: 1, steps: [{ op: 'rotate', angle: 90 }] };
    const onInput = await call('recipe_run', { recipe, files: [{ path: 'a.pdf' }], output: 'a.pdf' });
    expect(onInput.content[0]!.text).toMatch(/overwrite an input/);
    const existing = await call('recipe_run', { recipe, files: [{ path: 'a.pdf' }], output: 'out.pdf' });
    expect(existing.content[0]!.text).toMatch(/already exists/);
  });

  it('returns validation issues instead of throwing', async () => {
    const res = await call('recipe_run', {
      recipe: { version: 1, steps: [{ op: 'select', pages: '9' }] },
      files: [{ path: 'a.pdf' }],
      output: 'nine.pdf',
      confirm: true,
    });
    expect(res.isError).toBe(true);
    expect(JSON.parse(res.content[0]!.text).issues[0].code).toBe('PAGE_OUT_OF_RANGE');
  });

  it('converts Word to a new PDF', async () => {
    const res = json(await call('word_to_pdf', { path: 'contrato.docx' }));
    expect(res).toMatchObject({ pageCount: 2, engine: 'native', warnings: [] });
    expect(res.output).toMatch(/contrato\.pdf$/);
    const again = await call('word_to_pdf', { path: 'contrato.docx' });
    expect(again.content[0]!.text).toMatch(/already exists/);
  });

  it('rejects non-Word files in word_to_pdf', async () => {
    const res = await call('word_to_pdf', { path: 'a.pdf', output: 'x.pdf' });
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toMatch(/not a Word document/);
  });

  it('converts a PDF to a new Word document, returning counts and no text', async () => {
    const res = json(await call('pdf_to_word', { path: 'a.pdf', pages: '1' }));
    expect(res).toMatchObject({ pages: 1, scannedPages: [], unreadablePages: [], notes: [] });
    expect(res.output).toMatch(/a\.docx$/);
    expect(Object.keys(res)).not.toContain('text');
    const again = await call('pdf_to_word', { path: 'a.pdf' });
    expect(again.content[0]!.text).toMatch(/already exists/);
    const notPdf = await call('pdf_to_word', { path: 'contrato.docx', output: 'x.docx' });
    expect(notPdf.isError).toBe(true);
  });

  it('converts a PDF to a new Excel workbook, returning counts and no content', async () => {
    const res = json(await call('pdf_to_excel', { path: 'a.pdf', sheets: 'single' }));
    expect(res).toMatchObject({ sheets: 1, tables: 0, scannedPages: [], unreadablePages: [] });
    expect(res.output).toMatch(/a\.xlsx$/);
    expect(Object.keys(res)).not.toContain('text');
    const again = await call('pdf_to_excel', { path: 'a.pdf' });
    expect(again.content[0]!.text).toMatch(/already exists/);
    const wrongExt = await call('pdf_to_excel', { path: 'a.pdf', output: 'a.csv' });
    expect(wrongExt.isError).toBe(true);
    const notPdf = await call('pdf_to_excel', { path: 'contrato.docx', output: 'y.xlsx' });
    expect(notPdf.isError).toBe(true);
  });

  it('runs recipes that mix Word and PDF', async () => {
    const res = json(await call('recipe_run', {
      recipe: { version: 1, steps: [{ op: 'merge', files: ['contrato.docx', 'a.pdf'] }], goals: { pageCount: 4 } },
      files: [{ path: 'contrato.docx' }, { path: 'a.pdf' }],
      output: 'mixto.pdf',
    }));
    expect(res).toMatchObject({ ran: true, pageCount: 4, allGoalsMet: true });
  });

  it('reports compression results as notes', async () => {
    const res = json(await call('recipe_run', {
      recipe: { version: 1, steps: [{ op: 'merge' }, { op: 'compress', level: 'lossless' }] },
      files: [{ path: 'a.pdf' }, { path: 'b.pdf' }],
      output: 'comprimido.pdf',
    }));
    expect(res.ran).toBe(true);
    expect(res.notes).toHaveLength(1);
  });

  it('D7 · refuses to write through a symlink at the output name (outside the root or onto an input)', async () => {
    if (!hasSymlink) return;
    const recipe = { version: 1, steps: [{ op: 'rotate', angle: 90 }] };
    await fs.symlink(path.join(outside, 'secret.pdf'), path.join(dir, 'trap.pdf'));
    const before = await fs.readFile(path.join(outside, 'secret.pdf'));
    const res = await call('recipe_run', { recipe, files: [{ path: 'a.pdf' }], output: 'trap.pdf', overwrite: true });
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toMatch(/symbolic link/);
    expect(await fs.readFile(path.join(outside, 'secret.pdf'))).toEqual(before);
  });

  it('replaces an existing output only with overwrite, without leaving temporary files', async () => {
    const recipe = { version: 1, steps: [{ op: 'rotate', angle: 90 }] };
    await fs.writeFile(path.join(dir, 'reemplazar.pdf'), 'viejo');
    const res = json(await call('recipe_run', { recipe, files: [{ path: 'a.pdf' }], output: 'reemplazar.pdf', overwrite: true }));
    expect(res.ran).toBe(true);
    expect((await fs.readFile(path.join(dir, 'reemplazar.pdf'))).subarray(0, 4).toString()).toBe('%PDF');
    expect((await fs.readdir(dir)).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('lists form fields without their values, and fills the form through a recipe', async () => {
    await fs.writeFile(path.join(dir, 'solicitud.pdf'), await sampleForm());
    const info = json(await call('pdf_inspect', { path: 'solicitud.pdf' }));
    expect(info.form.fields.map((f: { name: string }) => f.name)).toContain('ciudad');
    expect(JSON.stringify(info)).not.toMatch(/Texto previo|R-001/); // values already in the form stay out
    const res = json(await call('recipe_run', { recipe: { version: 1, steps: [{ op: 'fillForm', values: { nombre: 'Ana', ciudad: 'Cali', acepta: true } }] }, files: [{ path: 'solicitud.pdf' }], output: 'solicitud-llena.pdf' }));
    expect(res.ran).toBe(true);
    expect(res.notes).toContain('Filled in 3 form fields.');
    const flat = json(await call('recipe_run', { recipe: { version: 1, steps: [{ op: 'fillForm', values: { nombre: 'Ana' }, flatten: true }] }, files: [{ path: 'solicitud.pdf' }], output: 'solicitud-plana.pdf' }));
    expect(flat.needsConfirmation).toBe(true); // flattening removes the fields
  });
});
