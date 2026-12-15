// Amazon KDP interiors: the check shown while choosing the format, and the prepared file.
import { test, expect } from './test';
import type { Page } from '@playwright/test';
import { encode } from 'fast-png';
import { addBuffers, addFiles, download, open, recipe, runTool } from './helpers';

/** A coloring-book stand-in: line art drawn close to the edges of A4 pages, with a title in the metadata. */
async function coloringBook(pages: number): Promise<Buffer> {
  const { PDFDocument, rgb } = await import('pdf-lib');
  const d = await PDFDocument.create();
  d.setTitle('Gatos para colorear');
  for (let i = 0; i < pages; i++) {
    const p = d.addPage([595, 842]);
    p.drawEllipse({ x: 297, y: 421, xScale: 285, yScale: 400, borderColor: rgb(0, 0, 0), borderWidth: 3 });
    p.drawCircle({ x: 297, y: 520, size: 120, borderColor: rgb(0, 0, 0), borderWidth: 3 });
  }
  return Buffer.from(await d.save());
}

const status = (page: Page) => page.locator('.kdp-report [role=status]');

test('checks a coloring book against KDP and prepares it: 8.5 x 11", margins, page count, no metadata', async ({ page }) => {
  const net = await open(page, 'kdp');
  await addBuffers(page, [{ name: 'gatos.pdf', buffer: await coloringBook(20) }]);
  await expect(status(page)).toHaveText(/por corregir antes de subirlo/, { timeout: 30_000 });
  const report = page.locator('.kdp-lines');
  await expect(report).toContainText('el tamaño debe ser 8.5 × 11". Se ajustan con «Preparar para KDP».');
  await expect(report).toContainText('Tiene 20 páginas y KDP pide al menos 24. Se pueden completar con páginas en blanco: la opción «Completar con páginas en blanco».');
  await expect(report).toContainText('Tiene metadatos');
  await expect(report).not.toContainText(/CLI|kdpPrepare/);

  await page.getByLabel('Completar con páginas en blanco').check();
  await runTool(page);
  const out = await download(page);
  expect(out.name).toBe('gatos-kdp.pdf');
  expect(out.pdf.getPageCount()).toBe(24);
  for (const p of out.pdf.getPages()) expect(p.getSize()).toEqual({ width: 612, height: 792 });
  expect(out.pdf.getTitle()).toBeUndefined();
  await expect(page.locator('.result')).not.toContainText('✗');
  await expect(page.locator('#result-title')).toHaveText('Listo');
  expect((await recipe(page)).steps).toEqual([{ op: 'kdpPrepare', binding: 'paperback', trim: '8.5x11', ink: 'black-white', padToMinimum: true }]);
  expect(net.external()).toEqual([]);
});

test('a prepared file that still fails a KDP check says fixes remain, not "Done"', async ({ page }) => {
  // Helvetica is a standard font: pdf-lib writes it without embedding it, which KDP refuses and only the
  // source can fix. The file is made (pages padded, size fitted), but it is not ready to upload.
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 2; i++) d.addPage([612, 792]).drawText(`Page ${i + 1}`, { x: 100, y: 400, size: 24, font });
  await open(page, 'kdp');
  await addBuffers(page, [{ name: 'libro.pdf', buffer: Buffer.from(await d.save()) }]);
  await expect(status(page)).toHaveText(/por corregir antes de subirlo/, { timeout: 30_000 });
  await page.getByLabel('Completar con páginas en blanco').check();
  await runTool(page);
  const out = await download(page);
  expect(out.pdf.getPageCount()).toBe(24);
  await expect(page.locator('#result-title')).toHaveText('PDF generado · quedan correcciones');
  await expect(page.locator('.result .notes')).toContainText(/fuente/i);
});

test('checks again when the format changes, in English too', async ({ page }) => {
  await open(page, 'kdp', 'en');
  await addBuffers(page, [{ name: 'book.pdf', buffer: await coloringBook(30) }]);
  await expect(status(page)).toHaveText(/to fix before uploading it/, { timeout: 30_000 });
  await expect(page.locator('.kdp-report .hint')).toContainText('8.5 × 11 in pages · 30 pages (KDP allows 24 to');
  await page.getByLabel('Trim size').selectOption('6x9');
  await expect(page.locator('.kdp-report .hint')).toContainText('6 × 9 in pages');
  await expect(page.locator('.kdp-lines')).toContainText('the page size must be 6 × 9". They are fitted with “Prepare for KDP”.');
  await page.getByLabel('With bleed').check();
  await expect(page.locator('.kdp-report .hint')).toContainText('6.125 × 9.25 in pages');
  await expect(page.getByLabel('Fit content inside the margins')).toHaveCount(0);
  // Hardcover has no 8.5 x 11": the trim moves to one it offers.
  await page.getByLabel('Trim size').selectOption('8.5x11');
  await page.getByLabel('Binding').selectOption('hardcover');
  await expect(page.getByLabel('Trim size')).toHaveValue('8.25x11');
});

test('builds a coloring book interior from a drawing: right-hand pages, padded to 24, checked against KDP', async ({ page }) => {
  const net = await open(page, 'coloring');
  await addFiles(page, 'foto.png');
  await expect(page.getByLabel('Cada dibujo con el reverso en blanco')).toBeChecked();
  await expect(page.getByLabel('Completar con páginas en blanco')).toBeChecked();
  await runTool(page);
  const out = await download(page);
  expect(out.name).toBe('foto-kdp-colorear.pdf');
  expect(out.pdf.getPageCount()).toBe(24);
  for (const p of out.pdf.getPages()) expect(p.getSize()).toEqual({ width: 612, height: 792 });
  await expect(page.locator('.result')).toContainText('Un dibujo en 24 páginas');
  expect((await recipe(page)).steps).toEqual([{ op: 'kdpColoring', binding: 'paperback', trim: '8.5x11', ink: 'black-white', files: ['foto.png'] }]);
  expect(net.external()).toEqual([]);
});


for (const count of [7, 8]) {
  test(`coloring book: ${count} drawings preserve blank backs and check the trailing limit`, async ({ page }, info) => {
    const net = await open(page, 'coloring');
    const width = 2400, height = 3200;
    const data = new Uint8Array(width * height).fill(255);
    for (let y = 400; y < 2800; y++) data.fill(0, y * width + 1100, y * width + 1150);
    const buffer = Buffer.from(encode({ width, height, channels: 1, data }));
    await addBuffers(page, Array.from({ length: count }, (_, i) => ({
      name: `dibujo-${i + 1}.png`, buffer, mimeType: 'image/png',
    })));
    await runTool(page);
    const notes = page.locator('.result .notes');
    if (count === 7) {
      await expect(page.locator('#result-title')).toHaveText('PDF generado · quedan correcciones');
      await expect(notes).toContainText('El PDF termina con 11 páginas en blanco seguidas; KDP permite hasta 10.');
    } else {
      await expect(page.locator('#result-title')).toHaveText('Listo');
      await expect(notes).not.toContainText('páginas en blanco seguidas');
    }
    const out = await download(page);
    expect(out.pdf.getPageCount()).toBe(24);
    expect(out.pdf.getPages().flatMap((p, i) => p.node.Contents() ? [i + 1] : [])).toEqual(
      Array.from({ length: count }, (_, i) => 2 * i + 1),
    );
    await info.attach('Interior sintético descargado', { body: out.bytes, contentType: 'application/pdf' });
    expect(net.external()).toEqual([]);
  });
}
