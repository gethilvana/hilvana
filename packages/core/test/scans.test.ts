/** Blank pages and straightening scans, on synthetic scans drawn here pixel by pixel. */
import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { addTextLayer, deskew, findBlankPages, removeBlankPages } from '@hilvana/core';
import { H, W, scan, scannedPdf, type Draw } from './scan-helpers.js';
import { estimateSkew, inkRatio, toGray } from '../src/ink.js';

describe('ink', () => {
  const ink = (d: Draw) => inkRatio(toGray(scan(d), W, H, 1, 1600), { minSpeck: 4 }) * 100;

  it('sees no ink on blank scans with grain, dust, show-through or a page number in the margin', () => {
    expect(ink({})).toBe(0);
    expect(ink({ grain: 30, specks: 400 })).toBe(0);
    expect(ink({ lines: 18, ink: 200, grain: 20 })).toBe(0);
    expect(ink({ pageNumber: true, grain: 10 })).toBe(0);
  });

  it('sees one word, and a page of text', () => {
    expect(ink({ word: true })).toBeGreaterThan(0.1);
    expect(ink({ lines: 18 })).toBeGreaterThan(10);
  });

  it('counts dark paper as full: it is not blank', () => {
    expect(inkRatio({ data: new Uint8Array(100 * 100).fill(40), width: 100, height: 100 })).toBe(1);
  });
});

describe('estimateSkew', () => {
  it('measures the slant of lines of text within a tenth of a degree', () => {
    for (const degrees of [0, 0.4, -1.5, 3, -6, 9]) {
      const s = estimateSkew(toGray(scan({ lines: 18, degrees, grain: 20, specks: 200 }), W, H, 1, 1600));
      expect(s, `${degrees}°`).toBeDefined();
      expect(Math.abs(s!.degrees - degrees), `${degrees}°`).toBeLessThanOrEqual(0.1);
    }
  });

  it('finds no lines on a blank scan or past the angle searched', () => {
    expect(estimateSkew(toGray(scan({ grain: 30, specks: 400 }), W, H, 1, 1600))).toBeUndefined();
    expect(estimateSkew(toGray(scan({ lines: 18, degrees: 14 }), W, H, 1, 1600), 10)).toBeUndefined();
  });
});

describe('findBlankPages / removeBlankPages', () => {
  it('finds blank scans and empty pages, and keeps pages with text, a word or a drawing', async () => {
    const scans = await scannedPdf([scan({ lines: 18 }), scan({ grain: 30, specks: 300 }), scan({ word: true }), scan({ lines: 18, ink: 200, pageNumber: true, grain: 20 })]);
    const doc = await PDFDocument.load(scans);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc.addPage([612, 792]); // 5: nothing at all
    const white = doc.addPage([612, 792]); // 6: only a white background
    white.drawRectangle({ x: 0, y: 0, width: 612, height: 792, color: rgb(1, 1, 1) });
    doc.addPage([612, 792]).drawText('Capitulo 2', { x: 72, y: 700, size: 12, font }); // 7: text
    doc.addPage([612, 792]).drawLine({ start: { x: 100, y: 100 }, end: { x: 300, y: 100 }, thickness: 1, color: rgb(0, 0, 0) }); // 8: a rule
    doc.addPage([612, 792]).drawRectangle({ x: 0, y: 0, width: 612, height: 792, color: rgb(0, 0, 0) }); // 9: a black page
    const bytes = await doc.save();

    const report = await findBlankPages(bytes);
    expect(report.blank.map((b) => [b.page, b.kind])).toEqual([[2, 'scan'], [4, 'scan'], [5, 'empty'], [6, 'empty']]);
    expect(report.unmeasured).toEqual([]);
    expect(report.checked).toBe(9);

    const out = await removeBlankPages(bytes);
    expect((await PDFDocument.load(out.bytes)).getPageCount()).toBe(5);
    // The input is never modified.
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(9);
  });

  it('does not count an invisible OCR layer as content', async () => {
    const scans = await scannedPdf([scan({ grain: 20 }), scan({ lines: 18 })]);
    // What OCR leaves on a blank scan: a stray "word" from the grain, in invisible text.
    const bytes = await addTextLayer(scans, [{ page: 1, words: [{ text: 'ruido', quad: [[100, 400], [150, 400], [100, 412]] }] }]);
    expect((await findBlankPages(bytes)).blank.map((b) => b.page)).toEqual([1]);
  });

  it('takes a higher limit for scans with a little ink, and only the pages asked', async () => {
    const bytes = await scannedPdf([scan({ word: true }), scan({}), scan({ lines: 18 })]);
    expect((await findBlankPages(bytes, { maxInk: 1 })).blank.map((b) => b.page)).toEqual([1, 2]);
    expect((await findBlankPages(bytes, { pages: '1,3' })).blank).toEqual([]);
  });

  it('returns a document without blank pages as it was, and refuses to empty one', async () => {
    const full = await scannedPdf([scan({ lines: 18 })]);
    const same = await removeBlankPages(full);
    expect(same.bytes).toBe(full);
    expect(same.report.blank).toEqual([]);
    await expect(removeBlankPages(await scannedPdf([scan({}), scan({ grain: 20 })]))).rejects.toMatchObject({ code: 'WOULD_REMOVE_ALL_PAGES' });
  });

  it('refuses a limit out of range', async () => {
    await expect(findBlankPages(await scannedPdf([scan({})]), { maxInk: -1 })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });
});

describe('deskew', () => {
  it('turns slanted scans level, leaves straight ones, and the result measures level', async () => {
    const bytes = await scannedPdf([scan({ lines: 18, degrees: 3 }), scan({ lines: 18 }), scan({ lines: 18, degrees: -1.5 }), scan({ grain: 20 })]);
    const { bytes: out, report } = await deskew(bytes);
    // Lines going down to the right (in the image) lean clockwise on the page: they turn counterclockwise.
    expect(report.straightened.map((s) => s.page)).toEqual([1, 3]);
    expect(report.straightened[0]!.degrees).toBeCloseTo(3, 0);
    expect(report.straightened[1]!.degrees).toBeCloseTo(-1.5, 0);
    expect(report.level).toEqual([2]);
    expect(report.skipped).toEqual([4]); // a blank scan has no lines to measure
    // Turned pages keep their scan as it was (no resampling): measured again, they are level.
    const again = await deskew(out);
    expect(again.report.straightened).toEqual([]);
    expect(again.report.level).toEqual([1, 2, 3]);
    expect(again.bytes).toBe(out);
  });

  it('leaves pages that are not a single scan', async () => {
    const doc = await PDFDocument.load(await scannedPdf([scan({ lines: 18, degrees: 4 })]));
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc.getPage(0).drawText('Sello', { x: 72, y: 72, size: 12, font });
    doc.addPage([612, 792]).drawText('Texto', { x: 72, y: 700, size: 12, font });
    const { report } = await deskew(await doc.save());
    expect(report.skipped).toEqual([1, 2]);
    expect(report.straightened).toEqual([]);
  });

  it('refuses an angle out of range', async () => {
    await expect(deskew(await scannedPdf([scan({})]), { maxAngle: 45 })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });
});
