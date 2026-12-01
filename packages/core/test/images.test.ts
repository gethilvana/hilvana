/** Extracting embedded images: JPEGs as they are, the rest as PNG, each image once. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PDFDocument, PDFName } from 'pdf-lib';
import { encodePng, extractImages } from '@hilvana/core';

/** A 60×40 RGB JPEG (red) encoded by jpeg-js, so the test does not depend on a fixture file. */
async function redJpeg() {
  const jpeg = (await import('jpeg-js')).default;
  const data = new Uint8Array(60 * 40 * 4).map((_, i) => (i % 4 === 0 || i % 4 === 3 ? 255 : 0));
  return new Uint8Array(jpeg.encode({ data, width: 60, height: 40 }, 90).data);
}

const pngSize = (b: Uint8Array) => ({ w: new DataView(b.buffer, b.byteOffset).getUint32(16), h: new DataView(b.buffer, b.byteOffset).getUint32(20), type: b[25] });

describe('encodePng', () => {
  it('writes a PNG other tools can read', async () => {
    const png = encodePng(3, 2, 3, new Uint8Array(18).fill(200));
    expect([...png.slice(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const doc = await PDFDocument.create();
    const img = await doc.embedPng(png); // pdf-lib parses it
    expect([img.width, img.height]).toEqual([3, 2]);
  });
});

describe('extractImages', () => {
  it('returns a JPEG with its own bytes, once even when several pages use it, and skips tiny images', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const jpg = await redJpeg();
    const img = await doc.embedJpg(jpg);
    const dot = await doc.embedPng(encodePng(4, 4, 1, new Uint8Array(16)));
    for (let i = 0; i < 2; i++) {
      const p = doc.addPage([300, 300]);
      p.drawImage(img, { x: 10, y: 10, width: 80, height: 60 });
      p.drawImage(dot, { x: 200, y: 200, width: 4, height: 4 });
    }
    const r = await extractImages(await doc.save());
    expect(r.images).toHaveLength(1);
    expect(r.images[0]).toMatchObject({ page: 1, index: 1, format: 'jpg', width: 60, height: 40 });
    expect(Buffer.from(r.images[0]!.bytes).equals(Buffer.from(jpg))).toBe(true);
    expect(r.small).toBe(1);
  });

  it('decodes other images to PNG, keeping transparency, and finds images inside form XObjects', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const rgba = new Uint8Array(50 * 40 * 4).map((_, i) => (i % 4 === 3 ? (i % 8 === 3 ? 255 : 0) : 120));
    const png = await doc.embedPng(encodePng(50, 40, 4, rgba));
    const page = doc.addPage([300, 300]);
    const inner = await PDFDocument.create();
    inner.addPage([100, 100]).drawImage(await inner.embedPng(encodePng(60, 60, 3, new Uint8Array(60 * 60 * 3).fill(30))), { x: 0, y: 0, width: 100, height: 100 });
    const [form] = await doc.embedPdf(await inner.save()); // a page drawn as a form XObject
    page.drawImage(png, { x: 0, y: 0, width: 50, height: 40 });
    page.drawPage(form!, { x: 100, y: 100 });
    const r = await extractImages(await doc.save(), { pages: '1' });
    expect(r.images.map((i) => [i.format, i.width, i.height, pngSize(i.bytes).type])).toEqual([['png', 50, 40, 6], ['png', 60, 60, 2]]);
  });

  it('reads 1-bit scans and indexed colors', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const page = doc.addPage([200, 200]);
    const ctx = doc.context;
    const bits = new Uint8Array(8 * 64).fill(0b10101010); // 64×64, 1 bit per pixel, stripes
    const scan = ctx.register(ctx.flateStream(bits, { Type: 'XObject', Subtype: 'Image', Width: 64, Height: 64, ColorSpace: 'DeviceGray', BitsPerComponent: 1 }));
    const palette = ctx.register(ctx.flateStream(new Uint8Array(40 * 40).fill(1), { Type: 'XObject', Subtype: 'Image', Width: 40, Height: 40, BitsPerComponent: 8, ColorSpace: ctx.obj([PDFName.of('Indexed'), PDFName.of('DeviceRGB'), 1, ctx.flateStream(new Uint8Array([0, 0, 0, 0, 128, 255]))]) }));
    page.node.set(PDFName.of('Resources'), ctx.obj({ XObject: { S: scan, P: palette } }));
    page.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(new TextEncoder().encode('q 64 0 0 64 0 0 cm /S Do Q q 40 0 0 40 100 100 cm /P Do Q'))));
    const r = await extractImages(await doc.save());
    expect(r.images.map((i) => [i.width, i.height, pngSize(i.bytes).type])).toEqual([[64, 64, 0], [40, 40, 2]]);
  });

  it('reads JBIG2 and JPEG 2000 images with pdf.js, when the benchmark corpus is present', async () => {
    const dir = new URL('../../../bench/.cache/pdfjs/test/pdfs/', import.meta.url);
    let jbig2: Uint8Array, jpx: Uint8Array;
    try { jbig2 = readFileSync(new URL('perf_codecs_jbig2.pdf', dir)); jpx = readFileSync(new URL('bug_jpx.pdf', dir)); } catch { return; }
    expect((await extractImages(new Uint8Array(jbig2))).images[0]).toMatchObject({ format: 'png', width: 2550, height: 3300 });
    expect((await extractImages(new Uint8Array(jpx))).images[0]).toMatchObject({ format: 'png', width: 128, height: 64 });
  }, 60_000);
});
