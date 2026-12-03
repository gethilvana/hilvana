// PDF to Word: a .docx built in the worker, on the device; scans get a pointer to OCR.
import { test, expect } from './test';
import { readFile } from 'node:fs/promises';
import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { addBuffers, open, runTool } from './helpers';

test('turns a PDF into an editable Word document without network', async ({ page }) => {
  const net = await open(page, 'toword');
  await page.locator('.drop input[type=file]').setInputFiles(new URL('./fixtures/factura-octubre.pdf', import.meta.url).pathname);
  await expect(page.locator('.file-meta', { hasText: /Leyendo/ })).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator('.hint', { hasText: 'documento de Word editable' })).toBeVisible();
  await runTool(page);
  await expect(page.locator('.result')).toContainText('Documento de Word con');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.result .output .btn-download').first().click()]);
  expect(dl.suggestedFilename()).toBe('factura-octubre.docx');
  const files = unzipSync(new Uint8Array(await readFile((await dl.path())!)));
  expect(strFromU8(files['word/document.xml']!)).toContain('<w:body>');
  expect(net.external()).toEqual([]);
});

test('points scans to OCR first', async ({ page }) => {
  await open(page, 'toword', 'en');
  // A page that is only a picture, like a scanner's output.
  const doc = await PDFDocument.create();
  const png = await doc.embedPng(await readFile(new URL('./fixtures/foto.png', import.meta.url)));
  doc.addPage([400, 500]).drawImage(png, { x: 0, y: 0, width: 400, height: 500 });
  await addBuffers(page, [{ name: 'scan.pdf', buffer: Buffer.from(await doc.save()) }]);
  await runTool(page);
  await expect(page.locator('.result')).toContainText('Recognize text (OCR)');
});
