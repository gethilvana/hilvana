// Extract images: the images inside a PDF as separate files, decoded in the worker, on the device.
import { test, expect } from './test';
import { readFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';
import { addBuffers, open, runTool } from './helpers';

async function withImages() {
  const doc = await PDFDocument.create();
  const png = await doc.embedPng(await readFile(new URL('./fixtures/foto.png', import.meta.url)));
  for (let i = 0; i < 2; i++) doc.addPage([400, 400]).drawImage(png, { x: 50, y: 50, width: 200, height: 200 });
  return Buffer.from(await doc.save());
}

test('extracts each image once, as a file and in a zip, without network', async ({ page }) => {
  const net = await open(page, 'extract');
  await addBuffers(page, [{ name: 'album.pdf', buffer: await withImages() }]);
  await expect(page.locator('.hint', { hasText: 'sin perder calidad' })).toBeVisible();
  await runTool(page);
  await expect(page.locator('.result .output')).toHaveCount(1); // the same image on both pages comes out once
  await expect(page.locator('.result')).toContainText('Se extrajo 1 imagen.');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.result .output .btn-download').first().click()]);
  expect(dl.suggestedFilename()).toBe('album-pagina-1-imagen-1.png');
  const bytes = await readFile((await dl.path())!);
  expect([...bytes.subarray(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
  expect(net.external()).toEqual([]);
});

test('says so when there is nothing to extract', async ({ page }) => {
  await open(page, 'extract', 'en');
  await page.locator('.drop input[type=file]').setInputFiles(new URL('./fixtures/factura-octubre.pdf', import.meta.url).pathname);
  await expect(page.locator('.file-meta', { hasText: /Reading/ })).toHaveCount(0, { timeout: 60_000 });
  await runTool(page);
  await expect(page.locator('.result')).toContainText('This PDF has no images to extract on those pages.');
});
