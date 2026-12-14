// Blank pages and slanted scans: the blank pages are shown, and can be kept, before anything is removed.
import { test, expect } from './test';
import { PDFDocument } from 'pdf-lib';
import { addBuffers, download, makePdf, open, recipe, runTool } from './helpers';

/** Three pages of text with an empty page after the first and after the second. */
async function withBlanks(): Promise<Buffer> {
  const doc = await PDFDocument.load(await makePdf(3, 'Informe'));
  doc.insertPage(1, [595, 842]);
  doc.insertPage(3, [595, 842]);
  return Buffer.from(await doc.save());
}

test('shows the blank pages, keeps the one tapped, and removes the rest', async ({ page }) => {
  const net = await open(page, 'scans');
  await addBuffers(page, [{ name: 'informe.pdf', buffer: await withBlanks() }]);
  await expect(page.getByRole('status').filter({ hasText: 'Hay 2 páginas en blanco' })).toBeVisible();
  await expect(page.locator('.scans .grid-summary')).toHaveText('Se quitan 2 de 5 páginas');
  await page.getByRole('button', { name: 'Página 4, Se quita' }).click();
  await expect(page.getByRole('button', { name: 'Página 4, Se queda' })).toHaveAttribute('aria-pressed', 'false');
  await runTool(page);
  expect((await recipe(page)).steps).toEqual([{ op: 'deskew' }, { op: 'remove', pages: '2' }]);
  const out = await download(page);
  expect(out.name).toBe('informe-limpio.pdf');
  expect(out.pdf.getPageCount()).toBe(4);
  expect(net.external()).toEqual([]);
});

test('says when there is nothing to do', async ({ page }) => {
  await open(page, 'scans', 'en');
  await addBuffers(page, [{ name: 'simple.pdf', buffer: await makePdf(2, 'Simple') }]);
  await expect(page.getByRole('status').filter({ hasText: 'There are no blank pages.' })).toBeVisible();
  await page.getByLabel('Straighten slanted scanned pages').uncheck();
  await expect(page.locator('.action')).toContainText('There are no blank pages left to remove.');
});
