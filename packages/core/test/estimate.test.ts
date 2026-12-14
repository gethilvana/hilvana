import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import jpeg from 'jpeg-js';
import { compress, estimateCompression, type CompressionLevel } from '@hilvana/core';

/** A photo-like image: smooth gradients plus noise, so its JPEG is as hard to shrink as a real photo. */
function photoJpeg(w: number, h: number, seed: number): Uint8Array {
  const data = new Uint8Array(w * h * 4);
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 24;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = Math.max(0, Math.min(255, 128 + 100 * Math.sin(x / 70) + rand()));
      data[i + 1] = Math.max(0, Math.min(255, 128 + 100 * Math.cos(y / 50) + rand()));
      data[i + 2] = Math.max(0, Math.min(255, (x + y) % 256 + rand()));
      data[i + 3] = 255;
    }
  }
  return new Uint8Array(jpeg.encode({ data, width: w, height: h }, 92).data);
}

/** One page per photo, each drawn across most of the page. */
async function photosPdf(count: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < count; i++) {
    const page = doc.addPage([612, 792]);
    page.drawImage(await doc.embedJpg(photoJpeg(1800 - i * 100, 1200, 7 + i)), { x: 36, y: 300, width: 540, height: 360 });
    page.drawText(`Página ${i + 1}`, { x: 36, y: 100, size: 12, font });
  }
  return doc.save();
}

const LOSSY: CompressionLevel[] = ['balanced', 'strong', 'max'];

describe('estimateCompression', { timeout: 120_000 }, () => {
  it('gives each level the size compression gives it, when every image is measured', async () => {
    const src = await photosPdf(2);
    const est = await estimateCompression(src);
    expect(est.before).toBe(src.byteLength);
    expect(est.images).toEqual({ eligible: 2, measured: 2 });
    expect(est.exact).toBe(true);
    for (const level of [...LOSSY, 'lossless'] as CompressionLevel[]) {
      const real = (await compress(src, { level })).bytes.byteLength;
      expect(Math.abs(est.levels[level] - real) / real, level).toBeLessThan(0.03);
    }
    expect(est.levels.max).toBeLessThan(est.levels.strong);
    expect(est.levels.strong).toBeLessThan(est.levels.balanced);
  });

  it('measures only the largest images within its budget and scales the rest', async () => {
    const src = await photosPdf(4);
    const est = await estimateCompression(src, { maxImages: 2 });
    expect(est.images).toEqual({ eligible: 4, measured: 2 });
    expect(est.exact).toBe(false);
    for (const level of LOSSY) {
      const real = (await compress(src, { level })).bytes.byteLength;
      expect(Math.abs(est.levels[level] - real) / real, level).toBeLessThan(0.15);
    }
  });

  it('measures at least one image even with no time to spare', async () => {
    const est = await estimateCompression(await photosPdf(2), { timeBudgetMs: 0 });
    expect(est.images.measured).toBeGreaterThanOrEqual(1);
  });

  it('says every level stays the same for a text-only PDF', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    page.drawText('Solo texto', { x: 50, y: 700, size: 14, font: await doc.embedFont(StandardFonts.Helvetica) });
    const src = await doc.save();
    const est = await estimateCompression(src);
    expect(est.images).toEqual({ eligible: 0, measured: 0 });
    for (const level of [...LOSSY, 'lossless'] as CompressionLevel[]) expect(est.levels[level]).toBeLessThanOrEqual(src.byteLength);
    expect(new Set(Object.values(est.levels)).size).toBe(1);
  });

  it('leaves the input untouched', async () => {
    const src = await photosPdf(1);
    const copy = src.slice();
    await estimateCompression(src);
    expect(src).toEqual(copy);
  });
});
