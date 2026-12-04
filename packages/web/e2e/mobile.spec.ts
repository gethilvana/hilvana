import { test, expect } from './test';
import { addFiles, download, open, runTool } from './helpers';

test('on a phone, tools are picked from a menu and merging works', async ({ page }) => {
  await open(page, 'merge', 'en');
  await expect(page.locator('nav.tools')).toBeHidden();
  const menu = page.locator('.tools-mobile select');
  await expect(menu).toBeVisible();
  await menu.selectOption('compress');
  await expect(page.locator('h1')).toHaveText('Compress');
  await menu.selectOption('merge');
  await addFiles(page, 'factura-octubre.pdf', 'contrato.docx');
  await runTool(page);
  expect((await download(page)).pdf.getPageCount()).toBe(3);
});

test('on a phone, the result goes to the system share sheet ("Save to Files" on iPhone)', async ({ page }) => {
  // Stands in for the phone's share sheet and records what the page hands it.
  await page.addInitScript(() => {
    const shared: { name: string; type: string; size: number }[] = [];
    Object.assign(window, { __shared: shared });
    Object.assign(navigator, {
      canShare: (data: { files?: File[] }) => !!data.files?.length,
      share: async (data: { files: File[] }) => { for (const f of data.files) shared.push({ name: f.name, type: f.type, size: f.size }); },
    });
  });
  await open(page, 'merge', 'en');
  await addFiles(page, 'factura-octubre.pdf', 'factura-noviembre.pdf');
  await runTool(page);
  await page.getByRole('button', { name: 'Save or share' }).click();
  const shared = await page.evaluate(() => (window as unknown as { __shared: { name: string; type: string; size: number }[] }).__shared);
  expect(shared).toEqual([{ name: 'factura-octubre-merged.pdf', type: 'application/pdf', size: expect.any(Number) }]);
  expect(shared[0]!.size).toBeGreaterThan(1000);
  // The plain download stays, for browsers where it works.
  expect((await download(page)).pdf.getPageCount()).toBe(5);
});

test('closing the share sheet is not an error', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(navigator, {
      canShare: () => true,
      share: async () => { throw new DOMException('Share canceled', 'AbortError'); },
    });
  });
  await open(page, 'merge', 'en');
  await addFiles(page, 'factura-octubre.pdf', 'factura-noviembre.pdf');
  await runTool(page);
  await page.getByRole('button', { name: 'Save or share' }).click();
  await expect(page.locator('.result .file-error')).toHaveCount(0);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });
  test('the drop zone asks to add files, and file buttons are big enough for a finger', async ({ page }) => {
    await open(page, 'merge');
    await expect(page.locator('.drop-title-touch')).toHaveText('Agrega tus archivos');
    await expect(page.getByText('Suelta tus archivos aquí')).toBeHidden();
    await addFiles(page, 'factura-octubre.pdf', 'factura-noviembre.pdf');
    const box = await page.getByRole('button', { name: 'Quitar factura-octubre.pdf' }).boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });
});
