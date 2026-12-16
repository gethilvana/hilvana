/** The crop, flatten and sanitize steps: planned, described in both languages, and run. */
import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { plan, plannerSchema, run } from '@hilvana/recipes';
import { inspect, fillForm } from '@hilvana/core';
import { makePdf, sampleForm } from '../../core/test/helpers.js';

const recipe = (step: Record<string, unknown>) => ({ version: 1, steps: [step] });

describe('crop step', { timeout: 60_000 }, () => {
  it('describes margins in millimeters, warns that cropping hides without deleting, and runs', async () => {
    const files = [{ name: 'a.pdf', bytes: await makePdf(2) }];
    const p = await plan(recipe({ op: 'crop', margins: { top: 10, left: 5 } }), files, 'es');
    expect(p.ok).toBe(true);
    expect(p.destructiveSteps).toEqual([]);
    expect(p.steps[0]).toBe('1. Recortar 10 mm arriba, 5 mm a la izquierda en todas las páginas');
    expect(p.warnings.join(' ')).toMatch(/no lo borra/);
    const en = await plan(recipe({ op: 'crop', auto: true, pages: '1' }), files, 'en');
    expect(en.steps[0]).toBe('1. Trim blank borders on page 1');

    const res = await run(recipe({ op: 'crop', margins: { bottom: 25.4 } }), files, { lang: 'es' });
    const info = await inspect(res.outputs[0]!.bytes);
    const before = await inspect(files[0]!.bytes);
    expect(info.pages.map((pg) => Math.round(pg.height))).toEqual(before.pages.map((pg) => Math.round(pg.height) - 72));
    expect(res.notes).toContain('Se recortaron las páginas 1, 2.');
  });

  it('needs margins or auto, one of them', async () => {
    const files = [{ name: 'a.pdf', bytes: await makePdf(1) }];
    for (const step of [{ op: 'crop' }, { op: 'crop', auto: true, margins: { top: 5 } }, { op: 'crop', margins: { top: 0 } }]) {
      expect((await plan(recipe(step), files, 'es')).issues.map((i) => i.code)).toContain('CROP_MODE');
    }
  });
});

describe('flatten step', { timeout: 60_000 }, () => {
  it('asks for confirmation, then leaves the filled form drawn on the page', async () => {
    const { bytes } = await fillForm(await sampleForm(), { nombre: 'Ana' });
    const files = [{ name: 'f.pdf', bytes }];
    const p = await plan(recipe({ op: 'flatten', annotations: false }), files, 'es');
    expect(p.destructiveSteps).toEqual([1]);
    expect(p.steps[0]).toBe('1. Aplanar el formulario para que no se pueda editar (borra contenido o información; requiere confirmación)');
    await expect(run(recipe({ op: 'flatten' }), files, { lang: 'es' })).rejects.toMatchObject({ issues: [{ code: 'CONFIRMATION_REQUIRED' }] });
    const res = await run(recipe({ op: 'flatten' }), files, { lang: 'es', confirmed: true });
    expect((await inspect(res.outputs[0]!.bytes)).form).toBeUndefined();
    expect(res.notes[0]).toMatch(/^Se aplanaron \d+ campos y 0 anotaciones/);
    expect(res.unchanged).toBe(false);
  });

  it('says when nothing changed, and how many annotations it left as they were', async () => {
    const plain = await run(recipe({ op: 'flatten' }), [{ name: 'p.pdf', bytes: await makePdf(1) }], { lang: 'es', confirmed: true });
    expect(plain.unchanged).toBe(true);
    expect(plain.notes).toEqual(['No había campos ni anotaciones que aplanar.']);

    // A sticky note: its text only shows when opened, so it stays a note.
    const doc = await PDFDocument.load(await makePdf(1));
    const ctx = doc.context;
    const note = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 30, 30], Contents: PDFString.of('Revisar') }));
    doc.getPage(0).node.set(PDFName.of('Annots'), ctx.obj([note]));
    const kept = await run(recipe({ op: 'flatten' }), [{ name: 'n.pdf', bytes: await doc.save() }], { lang: 'es', confirmed: true });
    expect(kept.unchanged).toBe(true);
    expect(kept.keptAnnotations).toBe(1);
    expect(kept.notes.join(' ')).toMatch(/1 notas adhesivas o adjuntos quedaron igual/);
    expect(kept.notes.join(' ')).not.toMatch(/No había/);

    // In a longer recipe the copy is still made: another step changed the file.
    const two = await run({ version: 1, steps: [{ op: 'flatten' }, { op: 'rotate', angle: 90 }] }, [{ name: 'p.pdf', bytes: await makePdf(1) }], { lang: 'es', confirmed: true });
    expect(two.unchanged).toBe(false);
  });
});

describe('sanitize step', { timeout: 60_000 }, () => {
  it('removes scripts and outside links, and says what it removed', async () => {
    const doc = await PDFDocument.load(await makePdf(1));
    const ctx = doc.context;
    doc.catalog.set(PDFName.of('OpenAction'), ctx.obj({ S: 'JavaScript', JS: PDFString.of('app.alert(1)') }));
    const link = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], A: { S: 'URI', URI: PDFString.of('https://example.com') } }));
    doc.getPage(0).node.set(PDFName.of('Annots'), ctx.obj([link]));
    const files = [{ name: 's.pdf', bytes: await doc.save() }];

    const p = await plan(recipe({ op: 'sanitize', attachments: false }), files, 'es');
    expect(p.steps[0]).toBe('1. Sanear: quitar scripts y acciones automáticas y enlaces externos (borra contenido o información; requiere confirmación)');
    expect(p.destructiveSteps).toEqual([1]);
    const res = await run(recipe({ op: 'sanitize' }), files, { lang: 'es', confirmed: true });
    expect(res.notes).toContain('Se quitaron 1 scripts o acciones automáticas y 1 enlaces externos.');
    expect((await inspect(res.outputs[0]!.bytes)).active).toEqual({ javascript: false, attachments: 0, externalLinks: 0 });

    const clean = await run(recipe({ op: 'sanitize' }), [{ name: 'c.pdf', bytes: await makePdf(1) }], { lang: 'en', confirmed: true });
    expect(clean.notes).toContain('The file had no scripts, attachments or external links.');
    expect(clean.unchanged).toBe(true);
    expect(res.unchanged).toBe(false);
  });

  it('the three are offered to the integrated agent from prompt v3, and sanitize must name each option', () => {
    for (const op of ['"crop"', '"flatten"', '"sanitize"']) {
      expect(JSON.stringify(plannerSchema(2))).not.toContain(op);
      expect(JSON.stringify(plannerSchema(3))).toContain(op);
    }
    const sanitize = plannerSchema(3).properties.steps.items.oneOf.find((s: any) => s.properties.op.const === 'sanitize');
    expect(sanitize.required).toEqual(expect.arrayContaining(['javascript', 'attachments', 'links']));
  });
});
