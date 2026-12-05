/** Crop, flatten and sanitize: page-level cleanup. */
import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFName, PDFString, degrees, rgb } from 'pdf-lib';
import { crop, fillForm, flatten, inspect, sanitize } from '@hilvana/core';
import { sampleForm } from './helpers.js';

const open = (b: Uint8Array) => PDFDocument.load(b, { updateMetadata: false });
const box = (p: import('pdf-lib').PDFPage) => { const b = p.getMediaBox(); return [b.x, b.y, b.width, b.height].map((v) => Math.round(v)); };
const text = (b: Uint8Array) => Buffer.from(b).toString('latin1');

async function pagesWith(draw: (p: import('pdf-lib').PDFPage, i: number) => void, n = 2) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (let i = 0; i < n; i++) draw(doc.addPage([612, 792]), i);
  return doc.save();
}

describe('crop', () => {
  it('cuts margins given on the page as it is shown, rotated pages included', async () => {
    const src = await pagesWith((p, i) => { if (i === 1) p.setRotation(degrees(90)); });
    const { bytes, report } = await crop(src, { margins: { top: 72, left: 36 } });
    expect(report.cropped).toEqual([1, 2]);
    const doc = await open(bytes);
    expect(box(doc.getPage(0))).toEqual([36, 0, 576, 720]);
    // Shown rotated 90°, the visible top is the stored left side, and the visible left is the stored bottom.
    expect(box(doc.getPage(1))).toEqual([72, 36, 540, 756]);
    expect(doc.getPage(0).getCropBox()).toMatchObject({ x: 36, width: 576 });
  });

  it('cuts to what each page draws, with padding, and leaves blank pages alone', async () => {
    const src = await pagesWith((p, i) => { if (i === 0) p.drawRectangle({ x: 100, y: 200, width: 100, height: 50, color: rgb(0, 0, 0) }); });
    const { bytes, report } = await crop(src, { auto: true, padding: 10 });
    expect(report).toEqual({ cropped: [1], blank: [2], unmeasured: [] });
    expect(box((await open(bytes)).getPage(0))).toEqual([90, 190, 120, 70]);
  });

  it('counts form fields as content, and never trims below half an inch a side', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const page = doc.addPage([612, 792]);
    doc.getForm().createTextField('nombre').addToPage(page, { x: 300, y: 400, width: 200, height: 20 });
    doc.addPage([612, 792]).drawCircle({ x: 300, y: 300, size: 2, color: rgb(0, 0, 0) });
    const { bytes } = await crop(await doc.save(), { auto: true, padding: 0 });
    const out = await open(bytes);
    const [x, y, w, h] = box(out.getPage(0));
    expect([x, y, h]).toEqual([300, 392, 36]); // the field is 20 high: grown to 36 around its middle (410)
    expect(Math.abs(w! - 200)).toBeLessThanOrEqual(1);
    expect(box(out.getPage(1))).toEqual([282, 282, 36, 36]); // a 4 pt dot at (300, 300), grown to 36 around it
  });

  it('leaves a page already smaller than the minimum alone in automatic mode (issue4402_reduced.pdf)', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    doc.addPage([215, 28]).drawRectangle({ x: 10, y: 5, width: 100, height: 10, color: rgb(0, 0, 0) });
    const { report } = await crop(await doc.save(), { auto: true, padding: 0 });
    expect(report.cropped).toEqual([1]); // trimmed sideways; its 28 pt height stays
  });

  it('only the chosen pages, and never down to nothing', async () => {
    const src = await pagesWith(() => {});
    const { report } = await crop(src, { margins: { bottom: 50 }, pages: '2' });
    expect(report.cropped).toEqual([2]);
    await expect(crop(src, { margins: { left: 300, right: 300 } })).rejects.toMatchObject({ code: 'CROP_TOO_SMALL', details: { page: 1 } });
    await expect(crop(src, {})).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });
});

/** A page with a drawn square annotation, its pop-up, a hidden note and a web link. */
async function annotated() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage([612, 792]);
  const ctx = doc.context;
  const ap = ctx.register(ctx.stream('0 0 1 rg 0 0 50 50 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 50, 50] }));
  const square = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [100, 100, 200, 200], AP: { N: ap } }));
  const popup = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [300, 300, 400, 400], Parent: square }));
  const hidden = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 30, 30], F: 2, Contents: PDFString.of('oculta') }));
  const link = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 700, 200, 720], A: { S: 'URI', URI: PDFString.of('https://example.com') } }));
  page.node.set(PDFName.of('Annots'), ctx.obj([square, popup, hidden, link]));
  return doc.save();
}

describe('flatten', () => {
  it('draws annotations into the page with their appearance, keeps links and drops pop-ups and hidden notes', async () => {
    const { bytes, report } = await flatten(await annotated());
    expect(report).toEqual({ fields: 0, annotations: 1, removed: 2, kept: { noAppearance: 0, notes: 0 } });
    const page = (await open(bytes)).getPage(0);
    expect(page.node.Annots()!.size()).toBe(1); // the link
    const xobjects = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict);
    expect(xobjects.keys().map(String).some((k) => k.startsWith('/Flat'))).toBe(true);
  });

  it('turns a filled form into page content: same look, no fields left', async () => {
    const { bytes: filled } = await fillForm(await sampleForm(), { nombre: 'Ana Pérez', acepta: true });
    const { bytes, report } = await flatten(filled, { annotations: false });
    expect(report.fields).toBeGreaterThanOrEqual(7);
    const info = await inspect(bytes);
    expect(info.form).toBeUndefined();
    const doc = await open(bytes);
    expect(doc.catalog.has(PDFName.of('AcroForm'))).toBe(false);
    expect(doc.getPages().every((p) => !p.node.Annots())).toBe(true);
  });

  it('leaves alone what it cannot draw as shown: a highlight with no appearance, a sticky note and its pop-up', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const page = doc.addPage([612, 792]);
    const ctx = doc.context;
    const ap = ctx.register(ctx.stream('BT /F1 12 Tf (hola) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 20] }));
    const freeText = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'FreeText', Rect: [50, 600, 150, 620], AP: { N: ap }, Contents: PDFString.of('hola') }));
    // Made by a viewer that draws highlights itself: no /AP, so drawing it would lose it.
    const highlight = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Highlight', Rect: [50, 500, 200, 515], QuadPoints: [50, 515, 200, 515, 50, 500, 200, 500], C: [1, 1, 0] }));
    const icon = ctx.register(ctx.stream('1 1 0 rg 0 0 20 20 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 20, 20] }));
    const note = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [300, 300, 320, 320], AP: { N: icon }, Contents: PDFString.of('Revisar la cifra') }));
    const popup = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [330, 300, 500, 400], Parent: note }));
    page.node.set(PDFName.of('Annots'), ctx.obj([freeText, highlight, note, popup]));

    const { bytes, report } = await flatten(await doc.save(), { forms: false });
    expect(report).toEqual({ fields: 0, annotations: 1, removed: 0, kept: { noAppearance: 1, notes: 1 } });
    const annots = (await open(bytes)).getPage(0).node.Annots()!;
    const kinds = annots.asArray().map((r) => String((annots.context.lookup(r, PDFDict)).get(PDFName.of('Subtype'))));
    expect(kinds.sort()).toEqual(['/Highlight', '/Popup', '/Text']);
  });

  it('reports nothing to do on a page with nothing to flatten', async () => {
    const { report } = await flatten(await pagesWith(() => {}));
    expect(report).toEqual({ fields: 0, annotations: 0, removed: 0, kept: { noAppearance: 0, notes: 0 } });
  });

  it('can leave the form and flatten only annotations', async () => {
    const { report } = await flatten(await sampleForm(), { forms: false });
    expect(report.fields).toBe(0);
  });
});

/** A file with scripts on open, a page event, an embedded file, a web link and a link inside the document. */
async function risky() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const p1 = doc.addPage([612, 792]);
  doc.addPage([612, 792]);
  const ctx = doc.context;
  doc.catalog.set(PDFName.of('OpenAction'), ctx.register(ctx.obj({ S: 'JavaScript', JS: PDFString.of('app.alert("hola-script")') })));
  p1.node.set(PDFName.of('AA'), ctx.obj({ O: { S: 'JavaScript', JS: PDFString.of('app.beep(0)') } }));
  await doc.attach(new TextEncoder().encode('ADJUNTO-SECRETO'), 'notas.txt', { mimeType: 'text/plain' });
  const web = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 700, 200, 720], A: { S: 'URI', URI: PDFString.of('https://example.com/rastreo') } }));
  const inner = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 600, 200, 620], Dest: [doc.getPage(1).ref, PDFName.of('Fit')] }));
  p1.node.set(PDFName.of('Annots'), ctx.obj([web, inner]));
  return doc.save({ useObjectStreams: false });
}

describe('sanitize', () => {
  it('inspect counts scripts, attachments and outside links without showing them', async () => {
    const info = await inspect(await risky());
    expect(info.active).toEqual({ javascript: true, attachments: 1, externalLinks: 1 });
    expect(JSON.stringify(info)).not.toMatch(/hola-script|notas\.txt|rastreo/);
  });

  it('removes scripts, embedded files and outside links, and deletes their bytes from the file', async () => {
    const { bytes, report } = await sanitize(await risky());
    expect(report.javascript).toBeGreaterThanOrEqual(2);
    expect(report.attachments).toBe(1);
    expect(report.links).toBe(1);
    expect((await inspect(bytes)).active).toEqual({ javascript: false, attachments: 0, externalLinks: 0 });
    // Saved without object streams, so the text would be visible if it were still there.
    const doc = await open(bytes);
    const plain = await doc.save({ useObjectStreams: false });
    expect(text(plain)).not.toMatch(/hola-script|app\.beep|ADJUNTO-SECRETO|rastreo/);
    expect(doc.getPage(0).node.Annots()!.size()).toBe(1); // the link to page 2 stays
  });

  it('each part can be kept', async () => {
    const { bytes, report } = await sanitize(await risky(), { links: false, attachments: false });
    expect(report.links).toBe(0);
    expect((await inspect(bytes)).active).toMatchObject({ javascript: false, attachments: 1, externalLinks: 1 });
  });
});
