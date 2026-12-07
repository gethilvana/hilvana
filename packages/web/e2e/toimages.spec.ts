// PDF to images: pages drawn on the device, as PNG or JPEG, one file each, with a zip of all.
import { test, expect } from './test';
import { addFiles, open, runTool } from './helpers';

const size = (b: Buffer) => b[0] === 0x89 // PNG: IHDR width and height
  ? { type: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) }
  : (() => { // JPEG: first SOF marker
      for (let i = 2; i < b.length - 9;) {
        const marker = b[i + 1]!;
        const len = b.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xc3) return { type: 'jpg', h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
        i += 2 + len;
      }
      return { type: '?', w: 0, h: 0 };
    })();

async function save(page: import('@playwright/test').Page, n: number) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.result .output .btn-download').nth(n).click()]);
  const { readFile } = await import('node:fs/promises');
  return { name: dl.suggestedFilename(), bytes: await readFile((await dl.path())!) };
}

test('draws the chosen pages as PNG at 72 ppi, one file each, with a zip', async ({ page }) => {
  const net = await open(page, 'toimages');
  await addFiles(page, 'escaneo.pdf');
  await page.getByLabel('Formato').selectOption('png');
  await page.getByLabel('Resolución').selectOption('72');
  await page.getByLabel('Páginas', { exact: true }).selectOption('custom');
  await page.getByRole('textbox', { name: 'Elegir' }).fill('1-2');
  await runTool(page);
  await expect(page.locator('.result .output')).toHaveCount(2);
  await expect(page.locator('.result')).toContainText('2 imágenes a 72 ppp.');
  await expect(page.getByRole('link', { name: 'Descargar todo (.zip)' })).toHaveAttribute('download', 'escaneo-imagenes.zip');
  const first = await save(page, 0);
  expect(first.name).toBe('escaneo-pagina-1.png');
  expect(size(first.bytes)).toEqual({ type: 'png', w: 595, h: 842 });
  expect(net.external()).toEqual([]);
});

test('draws the last page as a print-quality JPEG', async ({ page }) => {
  await open(page, 'toimages', 'en');
  await addFiles(page, 'factura-noviembre.pdf');
  await page.getByLabel('Resolution').selectOption('300');
  await page.getByLabel('Pages', { exact: true }).selectOption('last');
  await runTool(page);
  const out = await save(page, 0);
  expect(out.name).toBe('factura-noviembre-page-3.jpg');
  expect(size(out.bytes)).toEqual({ type: 'jpg', w: 2480, h: 3509 });
  await expect(page.locator('.result .file-meta').first()).toContainText('2480 × 3509 px');
});

test('explains page choices that do not fit the document', async ({ page }) => {
  await open(page, 'toimages');
  await addFiles(page, 'factura-octubre.pdf');
  await page.getByLabel('Páginas', { exact: true }).selectOption('custom');
  await page.getByRole('textbox', { name: 'Elegir' }).fill('5');
  await expect(page.locator('.blocker')).toHaveText('Revisa las páginas: no coinciden con este documento.');
});

// QA, 7 December 2026 (EX-06): a 25-inch poster at 300 ppi hits the 6000-pixel limit (240 ppi) while the
// summary said "300 ppp" for every page.
test('a page that hits the size limit says which, and the resolution it got', async ({ page }) => {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.addPage([1800, 500]);
  doc.addPage([595, 842]);
  const bytes = Buffer.from(await doc.save());
  await open(page, 'toimages');
  await page.locator('.drop input[type=file]').setInputFiles([{ name: 'poster.pdf', mimeType: 'application/pdf', buffer: bytes }]);
  await expect(page.locator('.file-meta', { hasText: /Leyendo/ })).toHaveCount(0);
  await page.getByLabel('Formato').selectOption('png');
  await page.getByLabel('Resolución').selectOption('300');
  await runTool(page);
  await expect(page.locator('.result')).toContainText('2 imágenes · resolución pedida: 300 ppp.');
  await expect(page.locator('.result')).not.toContainText('imágenes a 300 ppp');
  await expect(page.locator('.result')).toContainText('La página 1 es muy grande: salió a 6000 × 1667 píxeles, unos 240 ppp');
  await expect(page.locator('.result')).not.toContainText('La página 2');
  expect(size((await save(page, 0)).bytes)).toMatchObject({ w: 6000, h: 1667 });
});
