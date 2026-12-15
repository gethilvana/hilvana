import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { plan, run } from '../src/index.js';

const garbled = new Uint8Array(readFileSync(new URL('../../core/test/fixtures/corrupted-garbled.pdf', import.meta.url)));

async function healthy(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage().drawText('Hello', { x: 72, y: 700, size: 24, font });
  return doc.save();
}

const compress = { version: 1 as const, steps: [{ op: 'compress' as const, level: 'balanced' as const }] };

describe('damaged page content', () => {
  it('warns on a rewrite, and says which page comes out blank', async () => {
    const p = await plan(compress, [{ name: 'garbled.pdf', bytes: garbled }], 'en');
    expect(p.ok).toBe(true);
    expect(p.warnings).toContain('"garbled.pdf": pages 2 are damaged and come out blank. “Repair PDF” says what was lost.');
    const es = await plan(compress, [{ name: 'garbled.pdf', bytes: garbled }], 'es');
    expect(es.warnings[0]).toMatch(/páginas 2 están dañadas y salen en blanco/);
    const res = await run(compress, [{ name: 'garbled.pdf', bytes: garbled }], { lang: 'en', confirmed: true });
    expect(res.pageCount).toBe(12);
    expect(res.warnings).toEqual(p.warnings);
    // The same warning on every tool that rewrites the file and used to finish with only "Done".
    const tools = [
      { version: 1 as const, steps: [{ op: 'numberPages' as const, format: 'Page {n}' }] },
      { version: 1 as const, steps: [{ op: 'rotate' as const, angle: 90 as const }] },
      { version: 1 as const, steps: [{ op: 'stripMetadata' as const }] },
      { version: 1 as const, steps: [{ op: 'split' as const }] },
    ];
    for (const recipe of tools) {
      const planned = await plan(recipe, [{ name: 'garbled.pdf', bytes: garbled }], 'en');
      expect(planned.warnings.join('\n'), recipe.steps[0]!.op).toContain('pages 2 are damaged and come out blank');
    }
  });

  it('stays quiet for a healthy file, and leaves the warning to Repair PDF when that is the tool', async () => {
    const ok = await plan(compress, [{ name: 'ok.pdf', bytes: await healthy() }], 'en');
    expect(ok.warnings.join(' ')).not.toMatch(/blank|damaged/);
    const repaired = await plan({ version: 1, steps: [{ op: 'repair' }] }, [{ name: 'garbled.pdf', bytes: garbled }], 'en');
    expect(repaired.warnings.join(' ')).not.toContain('come out blank. “Repair PDF”');
    expect(repaired.warnings.join(' ')).toMatch(/page\(s\) 2|blank/i);
  });
});
