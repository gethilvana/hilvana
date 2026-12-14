/** The removeBlank and deskew steps: the plan says which pages go, both languages, and runs. */
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { plan, plannerSchema, run } from '@hilvana/recipes';
import { inspect } from '@hilvana/core';
import { makePdf } from '../../core/test/helpers.js';
import { scan, scannedPdf } from '../../core/test/scan-helpers.js';

const recipe = (...steps: Record<string, unknown>[]) => ({ version: 1, steps });

/** A scanned page of text, a blank scan with dust, another page of text, and a blank page with nothing on it. */
async function withBlanks(): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await scannedPdf([scan({ lines: 12 }), scan({ grain: 20, specks: 200 }), scan({ lines: 6 })]));
  doc.addPage([612, 792]);
  return doc.save();
}

describe('removeBlank step', { timeout: 120_000 }, () => {
  it('plans which pages will go, asks for confirmation, and removes them', async () => {
    const files = [{ name: 'scan.pdf', bytes: await withBlanks() }];
    const p = await plan(recipe({ op: 'removeBlank' }), files, 'es');
    expect(p.ok).toBe(true);
    expect(p.steps).toEqual(['1. Quitar las páginas en blanco (borra contenido o información; requiere confirmación)']);
    expect(p.destructiveSteps).toEqual([1]);
    expect(p.blankPages).toEqual({ step: 1, pages: [2, 4], unmeasured: [] });
    expect(p.warnings).toContain('Se quitarán las páginas 2, 4: están en blanco.');
    expect(p.predictedPages).toEqual([4, 2]);

    await expect(run(recipe({ op: 'removeBlank' }), files, { lang: 'es' })).rejects.toThrow(/Confírmala/);
    const res = await run(recipe({ op: 'removeBlank' }), files, { lang: 'es', confirmed: true });
    expect((await inspect(res.outputs[0]!.bytes)).pageCount).toBe(2);
    expect(res.notes).toContain('Se quitaron las páginas en blanco 2, 4.');
  });

  it('numbers pages across merged files and keeps to the pages asked for', async () => {
    const files = [{ name: 'a.pdf', bytes: await makePdf(2) }, { name: 'b.pdf', bytes: await withBlanks() }];
    const all = await plan(recipe({ op: 'merge' }, { op: 'removeBlank' }), files, 'en');
    expect(all.blankPages?.pages).toEqual([4, 6]);
    expect(all.warnings).toContain('Pages 4, 6 will be removed: they are blank.');
    const some = await plan(recipe({ op: 'removeBlank', pages: '1-5' }), files, 'en');
    expect(some.blankPages?.pages).toEqual([4]);
    expect(some.steps[1]).toMatch(/^2\. Remove the blank pages \(pages 1 to 5\)/);
    expect(some.warnings).toContain('Page 4 will be removed: it is blank.');
  });

  it('says so when there is nothing to remove, and when it can only tell later', async () => {
    const files = [{ name: 'a.pdf', bytes: await makePdf(2) }];
    const none = await plan(recipe({ op: 'removeBlank' }), files, 'es');
    expect(none.blankPages?.pages).toEqual([]);
    expect(none.warnings).toContain('No hay páginas en blanco: el documento quedará igual.');
    const res = await run(recipe({ op: 'removeBlank' }), files, { lang: 'es', confirmed: true });
    expect(res.notes).toContain('No había páginas en blanco.');
    expect(res.unchanged).toBe(true);

    const later = await plan(recipe({ op: 'rotate', angle: 90 }, { op: 'removeBlank' }, { op: 'remove', pages: '9' }), files, 'es');
    expect(later.blankPages).toBeUndefined();
    expect(later.warnings.join(' ')).toMatch(/al aplicar este paso/);
    expect(later.ok).toBe(true); // the page count after it is unknown, so page 9 cannot be refused yet
  });

  it('refuses to remove every page', async () => {
    const doc = await PDFDocument.create();
    doc.addPage(); doc.addPage();
    const p = await plan(recipe({ op: 'removeBlank' }), [{ name: 'b.pdf', bytes: await doc.save() }], 'es');
    expect(p.issues.map((i) => i.code)).toContain('WOULD_REMOVE_ALL_PAGES');
  });
});

describe('deskew step', { timeout: 120_000 }, () => {
  it('straightens a slanted scan and says by how much', async () => {
    const files = [{ name: 'scan.pdf', bytes: await scannedPdf([scan({ lines: 18, degrees: 3 }), scan({ lines: 18 })]) }];
    const p = await plan(recipe({ op: 'deskew' }, { op: 'ocr' }), files, 'en');
    expect(p.ok).toBe(true);
    expect(p.destructiveSteps).toEqual([]);
    expect(p.steps[0]).toBe('1. Straighten the slanted scanned pages');
    const res = await run(recipe({ op: 'deskew' }), files, { lang: 'es' });
    expect(res.notes).toContain('Se enderezaron la página 1 (3.0°).');
    expect((await inspect(res.outputs[0]!.bytes)).pageCount).toBe(2);
  });

  it('leaves documents that are not scans as they were', async () => {
    const res = await run(recipe({ op: 'deskew' }), [{ name: 'a.pdf', bytes: await makePdf(2) }], { lang: 'en' });
    expect(res.notes).toContain('There were no scanned pages to straighten: only pages that are a scanned image are straightened.');
    expect(res.unchanged).toBe(true);
  });

  it('neither is offered to the integrated agent yet', () => {
    const schema = JSON.stringify(plannerSchema());
    for (const op of ['"removeBlank"', '"deskew"']) expect(schema).not.toContain(op);
  });
});
