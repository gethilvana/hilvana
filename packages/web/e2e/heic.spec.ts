import { PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import type { Page } from '@playwright/test';
import { test, expect } from './test';
import { addFiles, download, open, runTool } from './helpers';

/*
 * foto.heic is Hilvana's own test picture stored the way an iPhone stores photos: a 2×2 grid of
 * 128×96 HEVC tiles cut down to 240×180, turned a quarter clockwise like a portrait. Its tiles are
 * red, green, blue and yellow (top-left, top-right, bottom-left, bottom-right), so after the turn
 * the photo reads blue, red / yellow, green and is 180×240.
 */
const TURNED = { topLeft: 'blue', topRight: 'red', bottomLeft: 'yellow', bottomRight: 'green' };

/** Colour names of the four corners of the converted photo, as the file list shows it. */
async function corners(page: Page) {
  return page.locator('.file .thumb img').first().evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const name = (x: number, y: number) => {
      const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
      if (r! > 180 && g! > 160 && b! < 100) return 'yellow';
      if (r! > 150 && g! < 90) return 'red';
      if (g! > 110 && r! < 110 && b! < 110) return 'green';
      if (b! > 150 && r! < 90) return 'blue';
      return `rgb(${r},${g},${b})`;
    };
    const w = c.width, h = c.height;
    return { size: [w, h], topLeft: name(8, 8), topRight: name(w - 8, 8), bottomLeft: name(8, h - 8), bottomRight: name(w - 8, h - 8) };
  });
}

/** Size of the one image in a PDF. */
function imageSize(pdf: Awaited<ReturnType<typeof download>>['pdf']) {
  const img = [...pdf.context.enumerateIndirectObjects()].map(([, o]) => o)
    .find((o) => o instanceof PDFRawStream && String(o.dict.get(PDFName.of('Subtype'))) === '/Image') as PDFRawStream;
  return [img.dict.get(PDFName.of('Width')), img.dict.get(PDFName.of('Height'))].map((n) => (n as PDFNumber).asNumber());
}

test('turns an iPhone photo (HEIC) into a PDF with the system decoder, upright', async ({ page }) => {
  // Stands in for the system's HEVC decoder, which CI machines lack: each tile comes out in its
  // known colour, so the test checks what Hilvana does with the frames (layout, turn, JPEG).
  await page.addInitScript(() => {
    const colours = ['#d62828', '#2a9d3f', '#1d4ed8', '#f5c518'];
    class FakeDecoder {
      state = 'unconfigured';
      private queue: number[] = [];
      private output: (frame: unknown) => void;
      static async isConfigSupported(config: { codec: string }) { return { supported: config.codec.startsWith('hvc1.'), config }; }
      constructor(init: { output: (frame: unknown) => void }) { this.output = init.output; }
      configure(config: { description?: BufferSource }) {
        if (!config.description) throw new Error('needs the hvcC record');
        this.state = 'configured';
      }
      decode(chunk: { type: string; timestamp: number }) {
        if (chunk.type !== 'key') throw new Error('tiles are key frames');
        this.queue.push(chunk.timestamp);
      }
      async flush() {
        for (const i of this.queue.splice(0)) {
          const frame = Object.assign(document.createElement('canvas'), { width: 128, height: 96 });
          const ctx = frame.getContext('2d')!;
          ctx.fillStyle = colours[i % 4]!;
          ctx.fillRect(0, 0, 128, 96);
          this.output(Object.assign(frame, { close() { /* nothing to free */ } }));
        }
      }
      close() { this.state = 'closed'; }
    }
    class FakeChunk { type: string; timestamp: number; constructor(init: { type: string; timestamp: number }) { this.type = init.type; this.timestamp = init.timestamp; } }
    Object.assign(window, { VideoDecoder: FakeDecoder, EncodedVideoChunk: FakeChunk });
  });
  const net = await open(page, 'images');
  await addFiles(page, 'foto.heic');
  await expect(page.locator('.file-error')).toHaveCount(0);
  expect(await corners(page)).toEqual({ size: [180, 240], ...TURNED });
  await runTool(page);
  const out = await download(page);
  expect(out.name).toBe('foto-imagenes.pdf');
  expect(imageSize(out.pdf)).toEqual([180, 240]);
  expect(net.external()).toEqual([]);
});

test('says what to do when the browser cannot decode HEIC', async ({ page }) => {
  await page.addInitScript(() => { Object.assign(window, { VideoDecoder: undefined }); });
  await open(page, 'images');
  await addFiles(page, 'foto.heic');
  // Safari decodes HEIC itself; there the photo simply works. Everywhere else, the message.
  await expect(page.locator('.file-error, .file .thumb img').first()).toBeVisible();
  if (await page.locator('.file-error').count()) {
    await expect(page.locator('.file-error')).toContainText('Este navegador no puede abrir fotos HEIC');
    await expect(page.locator('.action .btn-primary')).toBeDisabled();
  } else {
    expect(await corners(page)).toEqual({ size: [180, 240], ...TURNED });
  }
});

test('explains a damaged HEIC photo', async ({ page }) => {
  await open(page, 'images');
  await page.locator('.drop input[type=file]').setInputFiles({
    name: 'rota.heic',
    mimeType: 'image/heic',
    buffer: Buffer.from([0, 0, 0, 24, ...Buffer.from('ftypheic'), 0, 0, 0, 0, ...Buffer.from('mif1heic'), 0, 0, 0, 99, ...Buffer.from('meta')]),
  });
  await expect(page.locator('.file-error')).toContainText('dañada');
});

// Runs only where the machine really decodes HEVC (for example, Chrome on a Mac with CHROME_PATH):
// checks the whole path with real pixels.
test('decodes a real HEIC photo where the system can', async ({ page }) => {
  await open(page, 'images');
  const real = await page.evaluate(async () => typeof VideoDecoder !== 'undefined'
    && (await VideoDecoder.isConfigSupported({ codec: 'hvc1.1.6.L30.90' }).catch(() => ({ supported: false }))).supported === true);
  test.skip(!real, 'this browser has no HEVC decoder');
  await addFiles(page, 'foto.heic');
  expect(await corners(page)).toEqual({ size: [180, 240], ...TURNED });
});
