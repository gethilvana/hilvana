/** Amazon KDP print interiors: the checks KDP runs, and the corrections Hilvana can make. */
import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDocument, PDFName, PDFString, StandardFonts, rgb } from 'pdf-lib';
import { kdpCheck, kdpMargins, kdpPageRange, kdpPrepare, type KdpSpec } from '@hilvana/core';
import { TINY_PNG } from './helpers.js';

const LETTER: KdpSpec = { binding: 'paperback', trim: '8.5x11' };
const codes = (r: { issues: { code: string }[] }) => r.issues.map((i) => i.code);
/** pdf-lib's standard fonts are never embedded; tests that only draw text for its position skip that issue. */
const notFonts = (c: string) => c !== 'KDP_FONTS_NOT_EMBEDDED';

/** A book of `pages` pages of `w`×`h` points, each with a drawing inside the KDP margins. */
async function book(pages: number, w = 612, h = 792, draw?: (p: import('pdf-lib').PDFPage, i: number, doc: PDFDocument) => Promise<void> | void) {
  const doc = await PDFDocument.create({ updateMetadata: false }); // no producer: metadata is tested on its own
  for (let i = 0; i < pages; i++) {
    const p = doc.addPage([w, h]);
    p.drawRectangle({ x: 0, y: 0, width: w, height: h, color: rgb(1, 1, 1) }); // white background: not content
    p.drawCircle({ x: w / 2, y: h / 2, size: Math.min(w, h) / 4, borderColor: rgb(0, 0, 0), borderWidth: 2 });
    await draw?.(p, i, doc);
  }
  return doc.save();
}

describe('KDP specifications', () => {
  it('knows the page ranges by binding, trim and ink', () => {
    expect(kdpPageRange(LETTER)).toEqual({ min: 24, max: 590 });
    expect(kdpPageRange({ binding: 'paperback', trim: '6x9' })).toEqual({ min: 24, max: 828 });
    expect(kdpPageRange({ binding: 'paperback', trim: '6x9', ink: 'black-cream' })).toEqual({ min: 24, max: 776 });
    expect(kdpPageRange({ binding: 'paperback', trim: '6x9', ink: 'standard-color' })).toEqual({ min: 72, max: 600 });
    expect(kdpPageRange({ binding: 'paperback', trim: '8.27x11.69', ink: 'standard-color' })).toBeUndefined();
    expect(kdpPageRange({ binding: 'hardcover', trim: '8.25x11' })).toEqual({ min: 75, max: 550 });
    expect(kdpPageRange({ binding: 'hardcover', trim: '8.5x11' })).toBeUndefined();
    expect(kdpPageRange({ binding: 'paperback', trim: '7.2x10' })).toEqual({ min: 24, max: 828 }); // custom size
  });

  it('widens the gutter with the page count', () => {
    expect(kdpMargins(24, false)).toEqual({ inside: 0.375, outside: 0.25, top: 0.25, bottom: 0.25 });
    expect(kdpMargins(151, false).inside).toBe(0.5);
    expect(kdpMargins(400, true)).toEqual({ inside: 0.625, outside: 0.375, top: 0.375, bottom: 0.375 });
    expect(kdpMargins(828, false).inside).toBe(0.875);
  });
});

describe('kdpCheck', () => {
  it('passes a clean 8.5x11 paperback without bleed', async () => {
    const r = await kdpCheck(await book(24), LETTER);
    expect(r).toMatchObject({ ok: true, issues: [], pageCount: 24, pageSize: { width: 8.5, height: 11 } });
  });

  it('expects bleed added to the width and twice to the height', async () => {
    const r = await kdpCheck(await book(24, 8.625 * 72, 11.25 * 72), { ...LETTER, bleed: true });
    expect(codes(r)).toEqual([]);
    expect(codes(await kdpCheck(await book(24), { ...LETTER, bleed: true }))).toContain('KDP_PAGE_SIZE');
  });

  it('reports page count, size, margins, fonts, resolution, annotations, bookmarks and metadata', async () => {
    const bytes = await book(23, 612, 792, async (p, i, doc) => {
      if (i === 0) p.drawText('Titulo', { x: 4, y: 700, size: 20, font: await doc.embedFont(StandardFonts.Helvetica) });
      if (i === 2) p.drawImage(await doc.embedPng(TINY_PNG), { x: 200, y: 200, width: 144, height: 72 });
      if (i === 3) {
        const annot = doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [300, 300, 320, 320], Contents: PDFString.of('nota') });
        p.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(annot)]));
      }
      if (i === 0) { doc.setTitle('Mi libro'); doc.catalog.set(PDFName.of('Outlines'), doc.context.register(doc.context.obj({ Type: 'Outlines', Count: 0 }))); }
    });
    const r = await kdpCheck(bytes, LETTER);
    expect(r.ok).toBe(false);
    expect(Object.fromEntries(r.issues.map((i) => [i.code, i.pages ?? i.severity]))).toEqual({
      KDP_PAGE_COUNT_LOW: 'error',
      KDP_PAGE_COUNT_ODD: 'warning',
      KDP_MARGINS: [1],
      KDP_LOW_RESOLUTION: [3],
      KDP_FONTS_NOT_EMBEDDED: [1],
      KDP_ANNOTATIONS: [4],
      KDP_BOOKMARKS: 'error',
      KDP_METADATA: 'warning',
    });
    expect(r.issues.find((i) => i.code === 'KDP_FONTS_NOT_EMBEDDED')!.details).toEqual({ fonts: 'Helvetica' });
  });

  it('tells a font that is only declared from one that draws text (QA 6 Dec, HIL-04)', async () => {
    /** A book whose first page lists Helvetica (not embedded) and runs `content`; `form` is drawn as /Fm. */
    const withFont = (content: string, form?: string) => book(24, 612, 792, (p, i, doc) => {
      if (i !== 0) return;
      const ctx = doc.context;
      const font = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
      const fonts = ctx.obj({ F9: font });
      const xobjects = form ? ctx.obj({ Fm: ctx.register(ctx.flateStream(form, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 612, 792], Resources: { Font: fonts } })) }) : undefined;
      // The form's own resources hold the font; the page lists it as well, as most producers do.
      const resources = p.node.Resources()!;
      resources.set(PDFName.of('Font'), fonts);
      if (xobjects) resources.set(PDFName.of('XObject'), xobjects);
      const contents = p.node.Contents()!;
      p.node.set(PDFName.of('Contents'), ctx.obj([...(contents instanceof PDFArray ? contents.asArray() : [p.node.get(PDFName.of('Contents'))!]), ctx.register(ctx.flateStream(content))]));
    });
    const issues = async (bytes: Uint8Array) => Object.fromEntries((await kdpCheck(bytes, LETTER)).issues.map((i) => [i.code, i.severity]));

    // Selected for an empty text block (ReportLab writes one at the top of every page): only declared.
    const declared = await kdpCheck(await withFont('BT /F9 12 Tf 14.4 TL ET'), LETTER);
    expect(declared.ok).toBe(true);
    expect(declared.issues.find((i) => i.code === 'KDP_FONTS_DECLARED')).toMatchObject({ severity: 'warning', pages: [1], details: { fonts: 'Helvetica' } });
    expect(codes(declared)).not.toContain('KDP_FONTS_NOT_EMBEDDED');
    // An empty string draws nothing either.
    expect(await issues(await withFont('BT /F9 12 Tf 72 400 Td () Tj [()] TJ ET'))).toMatchObject({ KDP_FONTS_DECLARED: 'warning' });

    // Text drawn with it, directly, after q/Q, through ' and TJ, or inside a form: still an error.
    for (const content of ['BT /F9 12 Tf 72 400 Td (Hola) Tj ET', 'q BT /F9 12 Tf ET Q BT /F9 9 Tf 72 400 Td [(H) -20 (ola)] TJ ET', "BT /F9 12 Tf 14 TL 72 400 Td (Hola) ' ET"]) {
      const r = await issues(await withFont(content));
      expect(r).toMatchObject({ KDP_FONTS_NOT_EMBEDDED: 'error' });
      expect(r).not.toHaveProperty('KDP_FONTS_DECLARED');
    }
    expect(await issues(await withFont('q /Fm Do Q', 'BT /F9 12 Tf 72 400 Td (Hola) Tj ET'))).toMatchObject({ KDP_FONTS_NOT_EMBEDDED: 'error' });
    // Content that cannot be read is treated as before: every listed font counts as used.
    expect(await issues(await withFont('BT /F9 12 Tf (sin cerrar Tj ET'))).toMatchObject({ KDP_FONTS_NOT_EMBEDDED: 'error' });
  });

  it('checks the gutter on the inside of each page: left on right-hand pages, right on left-hand ones', async () => {
    // A mark 0.3" from the left edge: fine on page 2 (outside margin 0.25"), too close on page 1 (gutter 0.375").
    const bytes = await book(24, 612, 792, (p) => p.drawRectangle({ x: 0.3 * 72, y: 300, width: 10, height: 10, color: rgb(0, 0, 0) }));
    expect((await kdpCheck(bytes, LETTER)).issues.find((i) => i.code === 'KDP_MARGINS')!.pages).toEqual([1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23]);
  });

  it('with bleed, art may reach the edges but text may not', async () => {
    const W = 8.625 * 72, H = 11.25 * 72;
    const art = await book(24, W, H, (p) => p.drawRectangle({ x: 0, y: 0, width: W, height: 40, color: rgb(0.2, 0.4, 0.8) }));
    expect(codes(await kdpCheck(art, { ...LETTER, bleed: true }))).toEqual([]);
  });

  it('rejects formats KDP does not offer', async () => {
    expect(codes(await kdpCheck(await book(24), { binding: 'hardcover', trim: '8.5x11' }))).toContain('KDP_TRIM_UNSUPPORTED');
    expect(codes(await kdpCheck(await book(80, 6 * 72, 9 * 72), { binding: 'hardcover', trim: '6x9', ink: 'standard-color' }))).toContain('KDP_INK_UNSUPPORTED');
  });

  it("recognizes a browser's print header and footer, without reporting their text", async () => {
    // As Chrome and Edge print it: date and title at the top, address and "n/N" at the bottom.
    const printed = await book(24, 612, 792, async (p, i, doc) => {
      const f = await doc.embedFont(StandardFonts.Helvetica);
      p.drawText('29/11/26, 2:28 a. m.', { x: 24, y: 776, size: 8, font: f });
      p.drawText('Mi libro', { x: 280, y: 776, size: 8, font: f });
      p.drawText('localhost:3000/books/7cf1/formatter?trim=8.5x11', { x: 24, y: 12, size: 8, font: f });
      p.drawText(`${i + 1}/24`, { x: 570, y: 12, size: 8, font: f });
    });
    const r = await kdpCheck(printed, LETTER);
    const issue = r.issues.find((x) => x.code === 'KDP_BROWSER_HEADERS');
    expect(issue).toMatchObject({ severity: 'error', details: { signs: 'counter,datetime,url' } });
    expect(issue?.pages).toHaveLength(24);
    expect(JSON.stringify(r)).not.toContain('localhost');
    // kdpPrepare can only shrink it into the margins: it is still there afterwards.
    const { bytes } = await kdpPrepare(printed, LETTER);
    expect(codes(await kdpCheck(bytes, LETTER)).filter(notFonts)).toEqual(['KDP_BROWSER_HEADERS']);
  });

  it("leaves an ordinary running footer alone: a page number, or the author's website", async () => {
    const footer = await book(24, 612, 792, async (p, i, doc) => {
      const f = await doc.embedFont(StandardFonts.Helvetica);
      p.drawText('www.autora.com', { x: 40, y: 24, size: 9, font: f });
      p.drawText(String(i + 1), { x: 560, y: 24, size: 9, font: f });
      p.drawText(`Capítulo ${i + 1} · 12/03/2026`, { x: 40, y: 760, size: 9, font: f }); // a date, but no time
    });
    expect(codes(await kdpCheck(footer, LETTER)).filter(notFonts)).toEqual([]);
  });
});

describe('kdpPrepare', () => {
  it('fits letter pages to 6x9 without distorting them, evens the page count and cleans the file', async () => {
    const src = await book(25, 612, 792, (p, i, doc) => { if (i === 0) doc.setTitle('Mi libro'); });
    const { bytes, report } = await kdpPrepare(src, { binding: 'paperback', trim: '6x9' });
    expect(report.resized).toHaveLength(25);
    expect(report.added).toBe(1);
    expect(report.metadataRemoved).toBe(true);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(26);
    expect(doc.getPages().every((p) => Math.round(p.getWidth()) === 432 && Math.round(p.getHeight()) === 648)).toBe(true);
    expect((await kdpCheck(bytes, { binding: 'paperback', trim: '6x9' })).ok).toBe(true);
  });

  it('moves or scales content that crosses the margins into the safe area, page by page', async () => {
    const frame = await book(24, 612, 792, (p) => p.drawRectangle({ x: 1, y: 1, width: 610, height: 790, borderColor: rgb(0, 0, 0), borderWidth: 1 }));
    expect(codes(await kdpCheck(frame, LETTER))).toEqual(['KDP_MARGINS']);
    const { bytes, report } = await kdpPrepare(frame, LETTER);
    expect(report.fitted).toHaveLength(24);
    expect(report.fitted[0]!.scale).toBeLessThan(1);
    expect((await kdpCheck(bytes, LETTER)).ok).toBe(true);
  });

  it('adds pages up to the minimum only when asked', async () => {
    expect((await kdpPrepare(await book(10), LETTER)).report.added).toBe(0);
    const { bytes, report } = await kdpPrepare(await book(10), LETTER, { padToMinimum: true });
    expect(report.added).toBe(14);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(24);
  });

  it('removes annotations and bookmarks, and leaves fitting to books without bleed', async () => {
    const src = await book(24, 8.625 * 72, 11.25 * 72, (p, i, doc) => {
      if (i === 0) doc.catalog.set(PDFName.of('Outlines'), doc.context.register(doc.context.obj({ Type: 'Outlines', Count: 0 })));
      p.drawRectangle({ x: 0, y: 0, width: 30, height: 30, color: rgb(0, 0, 0) }); // art in the bleed: meant to be there
    });
    const { report } = await kdpPrepare(src, { ...LETTER, bleed: true });
    expect(report).toMatchObject({ resized: [], fitted: [], bookmarksRemoved: true });
  });
});
