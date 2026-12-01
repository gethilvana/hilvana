// Crop, flatten and sanitize: page cleanup tools, all on the device.
import { test, expect } from './test';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { addBuffers, addFiles, download, makePdf, open, recipe, runTool } from './helpers';

test('crops blank borders by default, and fixed margins on request', async ({ page }) => {
  const net = await open(page, 'crop');
  await addFiles(page, 'factura-octubre.pdf');
  await expect(page.locator('.hint', { hasText: 'sigue en el archivo' })).toBeVisible();
  await runTool(page);
  expect(await recipe(page)).toMatchObject({ steps: [{ op: 'crop', auto: true }] });
  const auto = await download(page);
  expect(auto.name).toBe('factura-octubre-recortado.pdf');
  expect(auto.pdf.getPage(0).getHeight()).toBeLessThan(842); // the header band spans the full width: only the blank bottom goes

  await page.getByLabel('Cómo recortar').selectOption('margins');
  for (const side of ['Arriba', 'Derecha', 'Abajo', 'Izquierda']) await page.getByLabel(side).fill('0');
  await expect(page.locator('.action')).toContainText('Elige al menos un margen mayor que cero.');
  await page.getByLabel('Abajo').fill('20');
  await runTool(page);
  expect((await recipe(page)).steps).toEqual([{ op: 'crop', margins: { bottom: 20 } }]);
  expect(Math.round((await download(page)).pdf.getPage(0).getHeight())).toBe(842 - 57);
  expect(net.external()).toEqual([]);
});

test('flattens a filled form into the page', async ({ page }) => {
  await open(page, 'flatten', 'en');
  await addFiles(page, 'formulario.pdf');
  await expect(page.getByLabel('Forms (fields can no longer be edited)')).toBeChecked();
  await runTool(page);
  await expect(page.locator('.result')).toContainText('Flattened');
  const out = await download(page);
  expect(out.pdf.catalog.has(PDFName.of('AcroForm'))).toBe(false);
});

test('sanitizes scripts and outside links, keeping the rest of the page', async ({ page }) => {
  const doc = await PDFDocument.load(await makePdf(1, 'Riesgoso'));
  const ctx = doc.context;
  doc.catalog.set(PDFName.of('OpenAction'), ctx.obj({ S: 'JavaScript', JS: PDFString.of('app.alert(1)') }));
  const link = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], A: { S: 'URI', URI: PDFString.of('https://example.com') } }));
  doc.getPage(0).node.set(PDFName.of('Annots'), ctx.obj([link]));
  await open(page, 'sanitize');
  await addBuffers(page, [{ name: 'riesgoso.pdf', buffer: Buffer.from(await doc.save()) }]);
  await page.getByLabel('Archivos adjuntos').uncheck();
  await runTool(page);
  expect((await recipe(page)).steps).toEqual([{ op: 'sanitize', attachments: false }]);
  await expect(page.locator('.result')).toContainText('Se quitaron 1 scripts o acciones automáticas y 1 enlaces externos.');
  const out = await download(page);
  expect(out.name).toBe('riesgoso-saneado.pdf');
  expect(out.pdf.catalog.has(PDFName.of('OpenAction'))).toBe(false);
});
