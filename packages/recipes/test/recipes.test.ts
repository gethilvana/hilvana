import { describe, expect, it } from 'vitest';
import { inspect } from '@hilvana/core';
import { RecipeError, plan, recipeJsonSchema, run } from '@hilvana/recipes';
import { TINY_PNG, makePdf } from '../../core/test/helpers.js';

const files = async () => [
  { name: 'factura-1.pdf', bytes: await makePdf(2, { author: 'Contabilidad' }) },
  { name: 'factura-2.pdf', bytes: await makePdf(3) },
  { name: 'firma.png', bytes: TINY_PNG },
];

describe('plan', () => {
  it('describes a valid recipe in Spanish and English without running it', async () => {
    const recipe = { version: 1, steps: [{ op: 'sign', image: 'firma.png' }], goals: { pageCount: 5 } };
    const es = await plan(recipe, await files(), 'es');
    expect(es.ok).toBe(true);
    expect(es.steps[0]).toMatch(/Unir todos los PDF/); // implicit merge is shown
    expect(es.steps[1]).toMatch(/Firmar con "firma.png"/);
    expect(es.goals[0]).toMatch(/exactamente 5 páginas/);
    const en = await plan(recipe, await files(), 'en');
    expect(en.steps[1]).toMatch(/Sign with "firma.png" on the last page/);
  });

  it('rejects unknown fields and operations (schema)', async () => {
    const p = await plan({ version: 1, steps: [{ op: 'explode' }] }, await files(), 'en');
    expect(p.ok).toBe(false);
    expect(p.issues[0]!.code).toBe('SCHEMA');
  });

  it('catches page ranges that will not exist after earlier steps', async () => {
    const recipe = { version: 1, steps: [{ op: 'merge' }, { op: 'select', pages: '1-2' }, { op: 'stampText', text: 'x', pages: '3' }] };
    const p = await plan(recipe, await files(), 'es');
    expect(p.ok).toBe(false);
    expect(p.issues[0]).toMatchObject({ code: 'PAGE_OUT_OF_RANGE', step: 3 });
    expect(p.predictedPages).toEqual([5, 2, 2]);
  });

  it('catches references to missing or wrong-kind files', async () => {
    const p = await plan({ version: 1, steps: [{ op: 'merge', files: ['nope.pdf', 'firma.png'] }, { op: 'sign', image: 'factura-1.pdf' }] }, await files(), 'en');
    expect(p.issues.map((i) => i.code)).toEqual(['UNKNOWN_INPUT', 'NOT_A_PDF', 'NOT_AN_IMAGE']);
  });

  it('describes pages in words and hides the merge that a single PDF does not need', async () => {
    const one = [(await files()).find((f) => f.name.endsWith('.pdf'))!];
    const p = await plan({ version: 1, steps: [{ op: 'remove', pages: '1,last' }] }, one, 'es');
    expect(p.steps).toEqual(['1. Eliminar la página 1 y la última (borra contenido o información; requiere confirmación)']);
    expect(p.destructiveSteps).toEqual([1]);
    const en = await plan({ version: 1, steps: [{ op: 'select', pages: '3-last' }, { op: 'rotate', angle: 90, pages: 'last-1' }] }, one, 'en');
    expect(en.steps).toEqual(['1. Keep only pages 3 to the last (removes content or information; needs confirmation)', '2. Rotate the second to last page by 90°']);
    // With two PDFs, the merge is real and stays.
    const two = await plan({ version: 1, steps: [{ op: 'numberPages' }] }, (await files()).filter((f) => f.name.endsWith('.pdf')).slice(0, 2), 'es');
    expect(two.steps[0]).toMatch(/^1\. Unir todos los PDF/);
  });

  it('places a signature at an exact spot when x and y come together', async () => {
    const at = { version: 1, steps: [{ op: 'sign', image: 'firma.png', width: 120, x: 380, y: 92 }] };
    expect((await plan(at, await files())).ok).toBe(true);
    const res = await run(at, await files());
    expect((await inspect(res.outputs[0]!.bytes)).pageCount).toBe(5);
    const half = await plan({ version: 1, steps: [{ op: 'sign', image: 'firma.png', x: 380 }] }, await files(), 'en');
    expect(half.ok).toBe(false);
    expect(half.issues[0]!.message).toMatch(/x and y go together/);
  });

  it('points iPhone photos (HEIC) to the web or to JPEG', async () => {
    const heic = { name: 'IMG_0042.HEIC', bytes: Uint8Array.from([0, 0, 0, 24, ...new TextEncoder().encode('ftypheic'), 0, 0, 0, 0, ...new TextEncoder().encode('mif1heic')]) };
    const p = await plan({ version: 1, steps: [{ op: 'fromImages', files: ['firma.png', 'IMG_0042.HEIC'] }] }, [...await files(), heic], 'es');
    expect(p.issues).toMatchObject([{ code: 'HEIC_NOT_SUPPORTED', step: 1 }]);
    expect(p.issues[0]!.message).toContain('"IMG_0042.HEIC": Es una foto HEIC');
  });

  it('flags destructive steps', async () => {
    const p = await plan({ version: 1, steps: [{ op: 'merge' }, { op: 'remove', pages: '1' }, { op: 'stripMetadata' }] }, await files());
    expect(p.destructiveSteps).toEqual([2, 3]);
  });

  it('exports a JSON Schema for agents', () => {
    const schema = recipeJsonSchema() as { properties: Record<string, unknown> };
    expect(schema.properties).toHaveProperty('steps');
  });
});

describe('run', () => {
  it('runs a full chain and verifies goals', async () => {
    const recipe = {
      version: 1,
      name: 'Expediente',
      steps: [
        { op: 'merge', files: ['factura-2.pdf', 'factura-1.pdf'] },
        { op: 'stampText', text: 'Recibido {date}', pages: '1', anchor: 'top-right' },
        { op: 'numberPages', format: '{n}/{total}' },
        { op: 'sign', image: 'firma.png' },
        { op: 'stripMetadata' },
      ],
      output: { filename: 'expediente-{date}' },
      goals: { pageCount: 5, maxBytes: 5_000_000, noMetadata: true },
    };
    const res = await run(recipe, await files(), { confirmed: true });
    expect(res.pageCount).toBe(5);
    expect(res.allGoalsMet).toBe(true);
    expect(res.filename).toMatch(/^expediente-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect((await inspect(res.bytes)).hasMetadata).toBe(false);
  });

  it('refuses destructive recipes without confirmation', async () => {
    const recipe = { version: 1, steps: [{ op: 'remove', pages: '1' }] };
    await expect(run(recipe, await files())).rejects.toBeInstanceOf(RecipeError);
    await expect(run(recipe, await files())).rejects.toMatchObject({ issues: [{ code: 'CONFIRMATION_REQUIRED' }] });
    const res = await run(recipe, await files(), { confirmed: true });
    expect(res.pageCount).toBe(4);
  });

  it('reports unmet goals honestly instead of failing silently', async () => {
    const res = await run({ version: 1, steps: [{ op: 'optimize' }], goals: { maxBytes: 10 } }, await files(), { lang: 'en' });
    expect(res.allGoalsMet).toBe(false);
    expect(res.goals[0]!.message).toMatch(/^✗ Is at most 10 B/);
  });

  it('never mutates the input bytes', async () => {
    const input = await files();
    const before = input.map((f) => Buffer.from(f.bytes).toString('base64'));
    await run({ version: 1, steps: [{ op: 'rotate', angle: 90 }] }, input);
    expect(input.map((f) => Buffer.from(f.bytes).toString('base64'))).toEqual(before);
  });

  it('builds a PDF from images', async () => {
    const res = await run({ version: 1, steps: [{ op: 'fromImages', pageSize: 'letter' }] }, await files());
    expect(res.pageCount).toBe(1);
  });
});

describe('D5 · output names from shared recipes stay inside the folder', () => {
  it('strips folders, "..", absolute paths and reserved names', async () => {
    const { safeFilename } = await import('@hilvana/recipes');
    expect(safeFilename('../../etc/passwd')).toBe('passwd');
    expect(safeFilename('/tmp/abs.pdf')).toBe('abs.pdf');
    expect(safeFilename('C:\\Windows\\system32\\x.pdf')).toBe('x.pdf');
    expect(safeFilename('..')).toBe('documento-hilvana');
    expect(safeFilename('con.pdf')).toBe('documento-hilvana');
    expect(safeFilename('a<b>c:"d|e?f*.pdf')).toBe('a-b-c--d-e-f-.pdf');
    expect(safeFilename('.oculto.pdf')).toBe('oculto.pdf');
  });

  it('applies to recipe output names', async () => {
    const res = await run({ version: 1, steps: [{ op: 'rotate', angle: 90 }], output: { filename: '../../salir/{date}' } }, await files());
    expect(res.filename).toMatch(/^\d{4}-\d{2}-\d{2}\.pdf$/);
  });
});

describe('signed inputs', () => {
  it('warn in plan and run that the signature will not be kept, in both languages', async () => {
    const { makeSignedPdf } = await import('../../core/test/helpers.js');
    const files = [{ name: 'contrato-firmado.pdf', bytes: await makeSignedPdf(2) }, { name: 'anexo.pdf', bytes: await makePdf(1) }];
    const recipe = { version: 1, steps: [{ op: 'merge' }] };
    const es = await plan(recipe, files, 'es');
    expect(es.ok).toBe(true);
    expect(es.warnings).toEqual(['"contrato-firmado.pdf" está firmado digitalmente. El resultado es un archivo nuevo y no conserva esa firma. Si la página muestra una leyenda de firma escrita por otra herramienta o por una versión anterior de Hilvana (como «Firmado digitalmente por…»), la copia la seguirá mostrando aunque ya no sea una firma: guarda y comparte el original firmado.']);
    expect((await plan(recipe, files, 'en')).warnings[0]).toMatch(/is digitally signed/);
    expect((await run(recipe, files)).warnings).toHaveLength(1);
  });
});
