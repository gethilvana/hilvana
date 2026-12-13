/** Amazon KDP in recipes: the kdpPrepare step and the kdp goal. */
import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, rgb } from 'pdf-lib';
import { plan, run } from '@hilvana/recipes';
import { TINY_PNG } from '../../core/test/helpers.js';

async function book(pages: number, w = 612, h = 792) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (let i = 0; i < pages; i++) doc.addPage([w, h]).drawRectangle({ x: 2, y: 2, width: w - 4, height: h - 4, borderColor: rgb(0, 0, 0), borderWidth: 1 });
  return doc.save();
}
const prepare = { op: 'kdpPrepare', binding: 'paperback', trim: '8.5x11' } as const;

describe('KDP in recipes', () => {
  it('plans kdpPrepare as destructive and predicts an even page count', async () => {
    const p = await plan({ version: 1, steps: [prepare] }, [{ name: 'libro.pdf', bytes: await book(25) }], 'es');
    expect(p.ok).toBe(true);
    expect(p.destructiveSteps).toEqual([1]);
    expect(p.predictedPages).toEqual([25, 26]);
    expect(p.steps[0]).toMatch(/Preparar el interior para KDP \(tapa blanda 8.5x11" sin sangrado\)/);
  });

  it('says it removed the bookmarks and metadata of the file given', async () => {
    const doc = await PDFDocument.load(await book(24));
    doc.setProducer('Canva');
    const item = doc.context.obj({ Title: 'Capítulo 1', Dest: [doc.getPage(0).ref, PDFName.of('Fit')] });
    const outlines = doc.context.obj({ Type: 'Outlines', First: doc.context.register(item), Count: 1 });
    doc.catalog.set(PDFName.of('Outlines'), doc.context.register(outlines));
    const res = await run({ version: 1, steps: [prepare] }, [{ name: 'muestra.pdf', bytes: await doc.save() }], { confirmed: true, lang: 'es' });
    expect(res.notes).toContain('Se quitaron los marcadores y los metadatos.');
    expect(res.allGoalsMet).toBe(true);
  });

  it('refuses formats KDP does not offer, before running', async () => {
    const p = await plan({ version: 1, steps: [{ ...prepare, binding: 'hardcover' }] }, [{ name: 'libro.pdf', bytes: await book(80) }], 'en');
    expect(p.issues).toEqual([{ code: 'KDP_UNSUPPORTED', message: 'KDP does not print 8.5x11" hardcover books with black ink on white paper.', step: 1 }]);
  });

  it('prepares the interior, says what it changed, and checks the result as a goal', async () => {
    const res = await run({ version: 1, steps: [prepare] }, [{ name: 'libro.pdf', bytes: await book(25) }], { confirmed: true, lang: 'es' });
    expect(res.pageCount).toBe(26);
    expect(res.notes.join(' ')).toMatch(/dentro de los márgenes/);
    expect(res.notes).toContain('Se agregó una página en blanco al final.');
    expect(res.goals.map((g) => g.message)).toEqual(['✓ Cumple los requisitos de KDP para tapa blanda 8.5x11" sin sangrado']);
    expect(res.allGoalsMet).toBe(true);
    expect(res.kdp?.ok).toBe(true);
  });

  it('names the fix the caller offers, such as a button in the app', async () => {
    const res = await run({ version: 1, steps: [{ op: 'merge' }], goals: { kdp: { binding: 'paperback', trim: '6x9' } } }, [{ name: 'libro.pdf', bytes: await book(23) }],
      { lang: 'es', kdpHints: { fix: '«Preparar para KDP»', pad: 'la opción «Completar con páginas en blanco»' } });
    const text = res.goals.map((g) => g.message).join('\n');
    expect(text).toContain('Se ajustan con «Preparar para KDP».');
    expect(text).toContain('Se pueden completar con páginas en blanco: la opción «Completar con páginas en blanco».');
    expect(text).not.toMatch(/CLI|kdpPrepare/);
  });

  it('as a goal alone, reports every problem with its pages', async () => {
    const res = await run({ version: 1, steps: [{ op: 'merge' }], goals: { kdp: { binding: 'paperback', trim: '6x9' } } }, [{ name: 'libro.pdf', bytes: await book(23) }], { lang: 'en' });
    expect(res.allGoalsMet).toBe(false);
    expect(res.goals.map((g) => g.message)).toEqual([
      '✗ It has 23 pages and KDP needs at least 24. Blank pages can be added with padToMinimum in kdpPrepare (or --fix --pad in the CLI).',
      '⚠ It has 23 pages: KDP adds a blank one at the end to make them even.',
      '✗ Pages 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12… (23): the page size must be 6 × 9". They are fitted with the kdpPrepare step (or --fix in the CLI).',
    ]);
  });
});

describe('KDP font messages (QA 6 Dec, second pass)', () => {
  it('does not say all visible text is embedded when another font is used without being embedded', async () => {
    const { kdpGoals } = await import('@hilvana/recipes');
    const spec = { binding: 'paperback' as const, trim: '6x9' };
    const declared = { code: 'KDP_FONTS_DECLARED' as const, severity: 'warning' as const, pages: [1], details: { fonts: 'Helvetica' } };
    const used = { code: 'KDP_FONTS_NOT_EMBEDDED' as const, severity: 'error' as const, pages: [1], details: { fonts: 'Helvetica-Bold' } };
    const alone = kdpGoals({ ok: true, issues: [declared] } as never, spec, 'es').map((g) => g.message);
    expect(alone[0]).toMatch(/todo el texto visible usa fuentes incrustadas/);
    const both = kdpGoals({ ok: false, issues: [used, declared] } as never, spec, 'es').map((g) => g.message);
    expect(both[0]).toMatch(/^✗ .*Helvetica-Bold/);
    expect(both[1]).toMatch(/^⚠ .*además declaran .*Helvetica/);
    expect(both.join(' ')).not.toMatch(/todo el texto visible/);
    const en = kdpGoals({ ok: false, issues: [used, declared] } as never, spec, 'en').map((g) => g.message);
    expect(en.join(' ')).not.toMatch(/all visible text/);
  });
});

describe('kdpColoring: a coloring book interior from drawings', () => {
  const coloring = { op: 'kdpColoring', binding: 'paperback', trim: '8.5x11' } as const;
  const drawings = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `dibujo-${i + 1}.png`, bytes: TINY_PNG }));

  it('plans as a source step, predicts the padded page count and describes itself', async () => {
    const p = await plan({ version: 1, steps: [coloring] }, drawings(3), 'es');
    expect(p.ok).toBe(true);
    expect(p.destructiveSteps).toEqual([]);
    expect(p.predictedPages).toEqual([24]);
    expect(p.steps[0]).toMatch(/libro para colorear/i);
    const en = await plan({ version: 1, steps: [{ ...coloring, singleSided: false, padToMinimum: false }] }, drawings(30), 'en');
    expect(en.predictedPages).toEqual([30]);
    expect(en.steps[0]).toMatch(/coloring book/i);
  });

  it('builds the interior and the kdp goal checks it without being asked', async () => {
    const res = await run({ version: 1, steps: [coloring] }, drawings(3), { confirmed: true, lang: 'es' });
    expect(res.pageCount).toBe(24);
    expect(res.kdp).toBeDefined();
    expect(res.kdp?.issues.map((i) => i.code)).toContain('KDP_LOW_RESOLUTION');
    expect(res.kdp?.issues.map((i) => i.code)).not.toContain('KDP_PAGE_SIZE');
    expect(res.kdp?.issues.map((i) => i.code)).not.toContain('KDP_MARGINS');
    expect(res.notes.join(' ')).toMatch(/3 dibujos/);
    expect(res.allGoalsMet).toBe(false);
    expect(res.goals.map((g) => g.message)).toContain('✗ El PDF termina con 19 páginas en blanco seguidas; KDP permite hasta 10. Agrega dibujos o contenido antes de subirlo.');
    const en = await run({ version: 1, steps: [coloring] }, drawings(3), { confirmed: true, lang: 'en' });
    expect(en.goals.map((g) => g.message)).toContain('✗ The PDF ends with 19 consecutive blank pages; KDP allows up to 10. Add drawings or content before uploading.');
  });

  it('uses only the files it names, in that order', async () => {
    const files = [...drawings(2), { name: 'texto.pdf', bytes: await book(2) }];
    const res = await run({ version: 1, steps: [{ ...coloring, files: ['dibujo-2.png'], padToMinimum: false }] }, files, { confirmed: true, lang: 'en' });
    expect(res.pageCount).toBe(2);
  });

  it('refuses formats KDP does not offer and files that are not pictures', async () => {
    const p = await plan({ version: 1, steps: [{ ...coloring, binding: 'hardcover' }] }, drawings(2), 'en');
    expect(p.issues.map((i) => i.code)).toContain('KDP_UNSUPPORTED');
    const q = await plan({ version: 1, steps: [{ ...coloring, files: ['texto.pdf'] }] }, [{ name: 'texto.pdf', bytes: await book(2) }], 'en');
    expect(q.ok).toBe(false);
  });
});
