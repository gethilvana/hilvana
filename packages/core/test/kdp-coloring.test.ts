/** The KDP coloring book template: drawings in, a KDP-ready interior out. */
import { describe, expect, it } from 'vitest';
import { encodePng, HilvanaError, inspect, kdpCheck, kdpColoringBook, type KdpSpec } from '@hilvana/core';
import { TINY_PNG } from './helpers.js';

const LETTER: KdpSpec = { binding: 'paperback', trim: '8.5x11' };

/** Line art `w`×`h` px, grayscale: a white page with a black frame and a cross, as a drawing would look. */
function drawing(w: number, h: number): Uint8Array {
  const data = new Uint8Array(w * h).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const frame = x < 8 || y < 8 || x >= w - 8 || y >= h - 8;
    const cross = Math.abs(x * h - y * w) < 6 * Math.max(w, h);
    if (frame || cross) data[y * w + x] = 0;
  }
  return encodePng(w, h, 1, data);
}

// 7.75 × 10.5" is the area inside the margins of a 24-page 8.5 × 11" book: at 300 DPI, 2325 × 3150 px.
const SHARP = drawing(2400, 3200);
const sizes = async (bytes: Uint8Array) => [...new Set((await inspect(bytes)).pages.map((p) => `${Math.round(p.width)}x${Math.round(p.height)}`))];

describe('kdpColoringBook', () => {
  it('keeps blank backs and reports excess blank pages after the last drawing', async () => {
    const { bytes, report } = await kdpColoringBook([SHARP, SHARP, SHARP], LETTER);
    expect(report.drawings).toEqual([1, 3, 5]);
    expect(report.pageCount).toBe(24);
    expect(report.added).toBe(18);
    expect(report.margins).toEqual({ inside: 0.375, outside: 0.25, top: 0.25, bottom: 0.25 });
    expect(report.minDpi).toBeGreaterThanOrEqual(300);
    expect(await sizes(bytes)).toEqual(['612x792']);
    const check = await kdpCheck(bytes, LETTER);
    expect(check.issues).toEqual([{
      code: 'KDP_TRAILING_BLANK_PAGES', severity: 'error',
      pages: Array.from({ length: 19 }, (_, i) => i + 6), details: { count: 19, max: 10 },
    }]);
    expect(check.ok).toBe(false);
  });

  it.each([
    { count: 7, singleSided: true, trailing: 11 },
    { count: 8, singleSided: true, trailing: 9 },
    { count: 14, singleSided: false, trailing: 10 },
  ])('checks the trailing-blank limit on a 24-page PDF: $trailing blank', async ({ count, singleSided, trailing }) => {
    const { bytes, report } = await kdpColoringBook(Array.from({ length: count }, () => SHARP), LETTER, { singleSided });
    expect(report.drawings.at(-1)).toBe(24 - trailing);
    const check = await kdpCheck(bytes, LETTER);
    expect(check.pageCount).toBe(24);
    expect(check.ok).toBe(trailing <= 10);
    expect(check.issues.map((i) => i.code)).toEqual(trailing > 10 ? ['KDP_TRAILING_BLANK_PAGES'] : []);
  });

  it('puts drawings on both sides when asked', async () => {
    const { report } = await kdpColoringBook([TINY_PNG, TINY_PNG, TINY_PNG], LETTER, { singleSided: false });
    expect(report.drawings).toEqual([1, 2, 3]);
    expect(report.pageCount).toBe(24);
  });

  it('leaves the page count alone, made even, when padding is off; the check then reports it', async () => {
    const one = await kdpColoringBook([SHARP], LETTER, { singleSided: false, padToMinimum: false });
    expect(one.report.pageCount).toBe(2); // one drawing and a blank back: KDP prints in pairs
    expect(one.report.added).toBe(1);
    const check = await kdpCheck(one.bytes, LETTER);
    expect(check.issues.map((i) => i.code)).toEqual(['KDP_PAGE_COUNT_LOW']);
  });

  it('widens the gutter when the book passes 150 pages, and the margins check still passes', async () => {
    const { bytes, report } = await kdpColoringBook(Array.from({ length: 80 }, () => TINY_PNG), LETTER);
    expect(report.pageCount).toBe(160);
    expect(report.margins.inside).toBe(0.5);
    const codes = (await kdpCheck(bytes, LETTER)).issues.map((i) => i.code);
    expect(codes).not.toContain('KDP_MARGINS');
    expect(codes).toContain('KDP_LOW_RESOLUTION'); // a 2 × 1 px image stretched to the page
  });

  it('reports the sharpness of the least sharp drawing, which the check flags under 300 DPI', async () => {
    const { bytes, report } = await kdpColoringBook([SHARP, drawing(600, 800)], LETTER);
    expect(report.minDpi).toBeLessThan(300);
    const low = (await kdpCheck(bytes, LETTER)).issues.find((i) => i.code === 'KDP_LOW_RESOLUTION');
    expect(low?.pages).toEqual([3]);
  });

  it('sizes the pages with bleed, and other trims and bindings', async () => {
    const bleed = await kdpColoringBook([SHARP], { ...LETTER, bleed: true });
    expect(await sizes(bleed.bytes)).toEqual(['621x810']); // 8.625 × 11.25"
    expect(bleed.report.margins.outside).toBe(0.375);
    const hard = await kdpColoringBook([SHARP], { binding: 'hardcover', trim: '8.25x11' });
    expect(hard.report.pageCount).toBe(76); // minimum 75, made even
    expect(await sizes(hard.bytes)).toEqual(['594x792']);
  });

  it('carries nothing KDP asks to remove: no metadata, fonts or annotations', async () => {
    const { bytes } = await kdpColoringBook([SHARP], LETTER);
    const info = await inspect(bytes);
    expect(info.hasMetadata).toBe(false);
    const codes = (await kdpCheck(bytes, LETTER)).issues.map((i) => i.code);
    for (const c of ['KDP_METADATA', 'KDP_FONTS_NOT_EMBEDDED', 'KDP_ANNOTATIONS', 'KDP_PAGE_SIZE']) expect(codes).not.toContain(c);
  });

  it('refuses no images and images it cannot read', async () => {
    await expect(kdpColoringBook([], LETTER)).rejects.toMatchObject({ code: 'NO_INPUTS' });
    const err = await kdpColoringBook([new TextEncoder().encode('not an image')], LETTER).catch((e) => e);
    expect(err).toBeInstanceOf(HilvanaError);
    expect(err.code).toBe('UNSUPPORTED_IMAGE');
  });
});
