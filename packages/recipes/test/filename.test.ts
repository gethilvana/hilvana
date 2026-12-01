/** Output names with patterns (F-09). */
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { contentTokens, filenameProblems, fillFilename, plan, run, runBatch } from '@hilvana/recipes';
import { makePdf, sampleForm } from '../../core/test/helpers.js';

const now = new Date(2026, 11, 1);
const ctx = { name: 'factura', n: 7, pages: 3, now };

describe('fillFilename', () => {
  it('fills every token', () => {
    expect(fillFilename('{name}-{date}', ctx)).toBe('factura-2026-12-01');
    expect(fillFilename('{date:YYYYMMDD}_{name}', ctx)).toBe('20261201_factura');
    expect(fillFilename('{date:YYYY-MM} {name} ({pages} p)', ctx)).toBe('2026-12 factura (3 p)');
    expect(fillFilename('lote-{n:3}.pdf', ctx)).toBe('lote-007.pdf');
    expect(fillFilename('{name}-{part}', { ...ctx, part: '1-3' })).toBe('factura-1-3');
    expect(fillFilename('{title} - {field:cedula}', { ...ctx, title: 'Contrato de arriendo', field: (f) => (f === 'cedula' ? '1020304' : undefined) })).toBe('Contrato de arriendo - 1020304');
  });

  it('leaves no doubled or dangling separators when a value is empty, and keeps values on one line', () => {
    expect(fillFilename('{name}-{title}-{n}', ctx)).toBe('factura-7');
    expect(fillFilename('{title}_{name}.pdf', ctx)).toBe('factura.pdf');
    expect(fillFilename('{field:x}', { ...ctx, field: () => 'línea 1\nlínea 2 / B' })).toBe('línea 1 línea 2 - B');
  });

  it('names unknown or malformed tokens, and which ones carry content', () => {
    expect(filenameProblems('{name}-{fecha}-{n:x}-{field}-{pages:2}-{date:hh}')).toEqual(['{fecha}', '{n:x}', '{field}', '{pages:2}', '{date:hh}']);
    expect(filenameProblems('{name}-{date:YYYY_MM}-{n:2}-{field:nombre}')).toEqual([]);
    expect(contentTokens('{name}-{title}-{field:cedula}')).toEqual(['{title}', '{field:cedula}']);
  });
});

describe('output names in recipes', { timeout: 60_000 }, () => {
  it('refuses unknown tokens before running', async () => {
    const p = await plan({ version: 1, steps: [{ op: 'numberPages' }], output: { filename: '{nombre}' } }, [{ name: 'a.pdf', bytes: await makePdf(1) }], 'es');
    expect(p.issues[0]).toMatchObject({ code: 'FILENAME_PATTERN' });
    expect(p.issues[0]!.message).toContain('{nombre}');
  });

  it('numbers a batch, counts pages and places split parts', async () => {
    const files = [{ name: 'enero.pdf', bytes: await makePdf(2) }, { name: 'febrero.pdf', bytes: await makePdf(3) }];
    const batch = await runBatch({ version: 1, steps: [{ op: 'numberPages' }], output: { filename: 'extracto-{n:2}-{name}-{pages}p' } }, files, { lang: 'es' });
    expect(batch.outputs.map((o) => o.filename)).toEqual(['extracto-01-enero-2p.pdf', 'extracto-02-febrero-3p.pdf']);
    const split = await run({ version: 1, steps: [{ op: 'split', ranges: ['1', '2-3'] }], output: { filename: 'parte {part} de {name}' } }, [files[1]!], { lang: 'es' });
    expect(split.outputs.map((o) => o.filename)).toEqual(['parte 1 de febrero.pdf', 'parte 2-3 de febrero.pdf']);
    const plain = await run({ version: 1, steps: [{ op: 'split', ranges: ['1'] }], output: { filename: '{name}' } }, [files[1]!], { lang: 'es' });
    expect(plain.outputs[0]!.filename).toBe('febrero-1.pdf'); // without {part}, as before
  });

  it('names a filled form by one of its fields, even once flattened, and by its title', async () => {
    const res = await run({ version: 1, steps: [{ op: 'fillForm', values: { nombre: 'Ana Gómez', cedula: '1020304' }, flatten: true }], output: { filename: 'solicitud {field:nombre} {field:cedula}' } }, [{ name: 'form.pdf', bytes: await sampleForm() }], { lang: 'es', confirmed: true });
    expect(res.filename).toBe('solicitud Ana Gómez 1020304.pdf');
    const doc = await PDFDocument.load(await makePdf(1));
    doc.setTitle('Informe anual');
    const titled = await run({ version: 1, steps: [{ op: 'numberPages' }], output: { filename: '{title}' } }, [{ name: 'x.pdf', bytes: await doc.save() }], { lang: 'es' });
    expect(titled.filename).toBe('Informe anual.pdf');
  });
});
