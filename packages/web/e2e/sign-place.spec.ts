import { PDFArray, PDFRawStream, PDFRef, decodePDFRawStream, type PDFDocument } from 'pdf-lib';
import type { Page } from '@playwright/test';
import { test, expect } from './test';
import { addFiles, download, open, runTool } from './helpers';

/*
 * Placing the signature on a preview of the page: what the person sees is where the PDF gets it.
 * factura-noviembre.pdf has 3 pages of 595 × 842 pt (A4); the signature goes on the last one.
 */

async function drawSignature(page: Page) {
  const box = (await page.locator('.signature-pad').boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + 110);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + 40 + i * 18, box.y + 110 - Math.sin(i) * 30);
  await page.mouse.up();
}

/** Where pdf-lib drew the image on a page: the "1 0 0 1 x y cm" right after its graphics state, and its size. */
function drawn(pdf: PDFDocument, index: number) {
  const contents = pdf.getPage(index).node.Contents();
  const refs = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
  const text = refs.map((r) => new TextDecoder().decode(decodePDFRawStream(pdf.context.lookup(r as PDFRef) as PDFRawStream).decode())).join('\n');
  const m = [...text.matchAll(/ gs\n1 0 0 1 ([\d.-]+) ([\d.-]+) cm\n1 0 0 1 0 0 cm\n([\d.-]+) 0 0 ([\d.-]+) 0 0 cm/g)].pop();
  return m ? { x: Number(m[1]), y: Number(m[2]), width: Number(m[3]), height: Number(m[4]) } : null;
}

test('drag the signature to an exact spot and resize it; the PDF gets it there', async ({ page }) => {
  await open(page, 'sign');
  await addFiles(page, 'factura-noviembre.pdf');
  await drawSignature(page);

  const sheet = page.locator('.sign-page');
  const sig = page.locator('.sign-box');
  await expect(page.locator('.sign-place .field-label')).toHaveText('Dónde va la firma (página 3)');
  await expect(sig.locator('img')).toBeVisible();
  // The whole page preview on screen, so the mouse can reach any spot of it.
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.evaluate(() => document.querySelector('.sign-page')!.scrollIntoView({ block: 'start' }));
  const pageBox = (await sheet.boundingBox())!;
  const scale = pageBox.width / 595; // pixels per point

  // Drag the signature so its top-left lands 100 pt from the left and 600 pt from the top.
  const start = (await sig.boundingBox())!;
  await page.mouse.move(start.x + 10, start.y + 10);
  await page.mouse.down();
  await page.mouse.move(pageBox.x + 100 * scale + 10, pageBox.y + 600 * scale + 10, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByLabel('Posición')).toHaveValue('exact');

  // Widen it by dragging its corner 50 pt to the right.
  const handle = (await sig.locator('.sign-handle').boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 50 * scale, handle.y + handle.height / 2, { steps: 5 });
  await page.mouse.up();
  // The slider shows steps of 10 pt; the dragged width can be a point or two off 200, as mice and screens round.
  await expect(page.getByLabel('Ancho')).toHaveValue('200');

  await runTool(page);
  const out = await download(page);
  const at = drawn(out.pdf, 2)!;
  expect(Math.abs(at.width - 200)).toBeLessThanOrEqual(3);
  expect(at.x).toBeCloseTo(100, -1); // within 5 pt of where it was dropped
  expect(842 - at.y - at.height).toBeCloseTo(600, -1);
  expect(drawn(out.pdf, 0)).toBeNull();

  // The recipe keeps the exact spot, so it can be repeated on the next contract.
  await page.locator('.recipe summary').click();
  const recipe = JSON.parse(await page.locator('.recipe pre').innerText());
  expect(recipe.steps[0]).toMatchObject({ op: 'sign', width: Math.round(at.width), x: expect.any(Number), y: expect.any(Number) });
  expect(recipe.steps[0].anchor).toBeUndefined();
});

test('the keyboard moves and resizes the signature too', async ({ page }) => {
  await open(page, 'sign');
  await addFiles(page, 'factura-noviembre.pdf');
  await drawSignature(page);
  const sig = page.getByRole('slider', { name: 'Dónde va la firma (página 3)' });
  // Bottom-right corner by default: 150 pt wide, 36 pt from the right edge → 409 pt from the left.
  await sig.focus();
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('+');
  await expect(page.getByLabel('Ancho')).toHaveValue('160');
  await expect(sig).toHaveAttribute('aria-valuenow', '389');
  await expect(page.locator('.sign-place .hint[aria-live]')).toContainText('mm del borde izquierdo');

  // Picking a corner again drops the exact spot.
  await page.getByLabel('Posición').selectOption('top-left');
  await runTool(page);
  await page.locator('.recipe summary').click();
  const recipe = JSON.parse(await page.locator('.recipe pre').innerText());
  expect(recipe.steps[0]).toMatchObject({ anchor: 'top-left', width: 160 });
  expect(recipe.steps[0].x).toBeUndefined();
});

test('shows the first chosen page, and says the spot repeats on every chosen page', async ({ page }) => {
  await open(page, 'sign');
  await addFiles(page, 'factura-noviembre.pdf');
  await page.getByLabel('Páginas').selectOption('all');
  await expect(page.locator('.sign-place .field-label')).toHaveText('Dónde va la firma (página 1)');
  await expect(page.locator('.sign-place')).toContainText('Va en el mismo lugar en cada página elegida.');
  await expect(page.locator('.sign-box')).toContainText('Tu firma');
});
