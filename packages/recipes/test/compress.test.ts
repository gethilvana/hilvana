import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import jpeg from 'jpeg-js';
import { plan, run } from '@hilvana/recipes';

let photoPdf: Uint8Array | undefined;
async function photo(): Promise<Uint8Array> {
  if (photoPdf) return photoPdf;
  const w = 2000, h = 1300;
  const data = new Uint8Array(w * h * 4);
  let s = 1;
  const r = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) % 40) - 20;
  for (let i = 0; i < w * h; i++) { data[i * 4] = 120 + r(); data[i * 4 + 1] = ((i % w) / 8 + r()) & 255; data[i * 4 + 2] = 90 + r(); data[i * 4 + 3] = 255; }
  const doc = await PDFDocument.create();
  const img = await doc.embedJpg(new Uint8Array(jpeg.encode({ data, width: w, height: h }, 92).data));
  doc.addPage([612, 792]).drawImage(img, { x: 36, y: 300, width: 540, height: 351 });
  return (photoPdf = await doc.save());
}

describe('compress step', { timeout: 60_000 }, () => {
  it('compresses the file given, not a rewritten copy: one PDF goes through the implicit merge unchanged', async () => {
    // A text-only PDF carrying an unreferenced stream: compressing drops it, and there is no image to compress.
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]).drawText('Cronograma', { x: 50, y: 700 });
    doc.context.register(doc.context.flateStream(new Uint8Array(200_000).map((_, i) => (i * 7919) % 251), {}));
    const bytes = await doc.save({ useObjectStreams: false });
    const res = await run({ version: 1, steps: [{ op: 'compress', level: 'balanced' }] }, [{ name: 'cronograma.pdf', bytes }]);
    expect(res.byteLength).toBeLessThan(bytes.byteLength * 0.9);
    expect(res.notes).toEqual([expect.stringMatching(new RegExp(`^Compresión: ${(bytes.byteLength / 1024).toFixed(1)} KB → `))]);
  });

  it('describes itself, and aims for goals.maxBytes when no level is given', async () => {
    const files = [{ name: 'escaneo.pdf', bytes: await photo() }];
    const recipe = { version: 1, steps: [{ op: 'compress' }], goals: { maxBytes: 300_000 } };
    const p = await plan(recipe, files, 'es');
    expect(p.steps[0]).toBe('1. Comprimir hasta 293.0 KB como máximo');
    const res = await run(recipe, files);
    expect(res.allGoalsMet).toBe(true);
    expect(res.notes[0]).toMatch(/^Compresión: .* → .*nivel/);
  });

  it('reports honestly when the goal cannot be reached', async () => {
    const res = await run({ version: 1, steps: [{ op: 'compress' }], goals: { maxBytes: 2_000 } }, [{ name: 'e.pdf', bytes: await photo() }], { lang: 'en' });
    expect(res.allGoalsMet).toBe(false);
    expect(res.notes.join(' ')).toMatch(/was not reached/);
    expect(res.targetMissed).toBe(true);
  });

  it('flags a size target missed by the step itself, as the Compress tool asks for it', async () => {
    const missed = await run({ version: 1, steps: [{ op: 'compress', targetBytes: 2_000 }] }, [{ name: 'e.pdf', bytes: await photo() }], { lang: 'es' });
    expect(missed.targetMissed).toBe(true);
    expect(missed.allGoalsMet).toBe(true); // no recipe goal: only the step's target says it was missed
    const met = await run({ version: 1, steps: [{ op: 'compress', targetBytes: 50_000_000 }] }, [{ name: 'e.pdf', bytes: await photo() }], { lang: 'es' });
    expect(met.targetMissed).toBe(false);
  });

  it('does not call a compression that barely changed the file a success (QA 6 Dec, HIL-02)', async () => {
    // Text only, saved compact: the clean-up saves a few bytes at most.
    const doc = await PDFDocument.create();
    for (let i = 0; i < 3; i++) doc.addPage([612, 792]).drawText(`Página ${i + 1} con algo de texto`, { x: 50, y: 700 });
    const text = await doc.save();
    const res = await run({ version: 1, steps: [{ op: 'compress', level: 'max' }] }, [{ name: 't.pdf', bytes: text }], { lang: 'es' });
    if (res.unchanged) {
      // Nothing smaller at all: no copy, as with flatten or sanitize with nothing to do.
      expect(res.notes).toContain('La compresión no logró reducir el archivo; se dejó igual.');
    } else {
      expect(res.barelyReduced).toBe(true);
      expect(res.notes.join(' ')).toMatch(/casi no se redujo/);
    }
    // A real photo: a success, not flagged.
    const photoRes = await run({ version: 1, steps: [{ op: 'compress', level: 'max' }] }, [{ name: 'f.pdf', bytes: await photo() }], { lang: 'es' });
    expect(photoRes.barelyReduced).toBe(false);
    expect(photoRes.unchanged).toBe(false);
  });

  it('respects an explicit level and is not a destructive step', async () => {
    const p = await plan({ version: 1, steps: [{ op: 'compress', level: 'lossless' }] }, [{ name: 'e.pdf', bytes: await photo() }], 'en');
    expect(p.steps[0]).toBe('1. Compress (lossless level)');
    expect(p.destructiveSteps).toEqual([]);
  });
});
