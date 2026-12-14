/** The repair step (F-33): a damaged PDF becomes a clean copy, and the result says what was lost. */
import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFRef, PDFWriter } from 'pdf-lib';
import { inspect } from '@hilvana/core';
import { plan, run } from '@hilvana/recipes';
import { makePdf } from '../../core/test/helpers.js';

const enc = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

/** Three pages; the second one's page object is gone, and the file has junk before its header. */
async function damaged(): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await makePdf(3));
  doc.context.delete(doc.getPage(1).ref as PDFRef);
  const bytes = await PDFWriter.forContext(doc.context, 50).serializeToBuffer();
  const out = new Uint8Array(bytes.length + 20);
  out.set(enc('garbage-before-pdf\n\n'));
  out.set(bytes, 20);
  return out;
}

describe('repair step', () => {
  it('repairs a damaged PDF, then the next steps work on the clean copy', async () => {
    const files = [{ name: 'roto.pdf', bytes: await damaged() }];
    const recipe = { version: 1, steps: [{ op: 'repair' }, { op: 'numberPages' }], output: { filename: '{name}-reparado' } };
    const p = await plan(recipe, files, 'es');
    expect(p.ok).toBe(true);
    expect(p.predictedPages).toEqual([2, 2]);
    expect(p.steps[0]).toBe('1. Reparar el PDF dañado y seguir con una copia limpia');
    expect(p.warnings[0]).toMatch(/^Se reparó "roto.pdf" \(datos extraños antes del inicio.*\)\. Quedan 2 página\(s\)\.$/);
    expect(p.warnings).toContain('"roto.pdf": faltan 1 de sus 3 página(s); no se encontraron en el archivo.');
    const res = await run(recipe, files);
    expect(res.filename).toBe('roto-reparado.pdf');
    expect(res.pageCount).toBe(2);
    expect(res.unchanged).toBe(false);
    expect((await inspect(res.bytes)).pageCount).toBe(2);
  });

  it('without the repair step, the same file is refused as damaged', async () => {
    const p = await plan({ version: 1, steps: [{ op: 'numberPages' }] }, [{ name: 'roto.pdf', bytes: await damaged() }], 'en');
    expect(p.ok).toBe(false);
  });

  it('leaves a healthy file as it is and says so', async () => {
    const bytes = await makePdf(2);
    const res = await run({ version: 1, steps: [{ op: 'repair' }] }, [{ name: 'sano.pdf', bytes }], { lang: 'en' });
    expect(res.warnings).toEqual(['"sano.pdf" had nothing to repair: it is used as it is.']);
    expect(res.unchanged).toBe(true);
    expect(res.bytes).toBe(bytes);
  });

  it('works on exactly one PDF, comes first, and says when nothing can be recovered', async () => {
    const two = await plan({ version: 1, steps: [{ op: 'repair' }] }, [{ name: 'a.pdf', bytes: await makePdf(1) }, { name: 'b.pdf', bytes: await makePdf(1) }], 'en');
    expect(two.issues).toEqual([{ code: 'REPAIR_ONE_PDF', message: 'Repairing works on one PDF at a time.', step: 1 }]);
    const late = await plan({ version: 1, steps: [{ op: 'rotate', angle: 90 }, { op: 'repair' }] }, [{ name: 'a.pdf', bytes: await makePdf(1) }], 'en');
    expect(late.issues.map((i) => i.code)).toContain('SOURCE_NOT_FIRST');
    const hopeless = await plan({ version: 1, steps: [{ op: 'repair' }] }, [{ name: 'nada.pdf', bytes: enc('%PDF-1.7\nnothing here\n') }], 'es');
    expect(hopeless.issues[0]).toMatchObject({ code: 'UNREPAIRABLE', message: '"nada.pdf": No se pudo recuperar ninguna página de este PDF: está demasiado dañado.' });
    expect(hopeless.destructiveSteps).toEqual([]);
  });
});
