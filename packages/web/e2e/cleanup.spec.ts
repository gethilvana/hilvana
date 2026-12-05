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

test('flatten makes no copy when there is nothing to flatten', async ({ page }) => {
  await open(page, 'flatten');
  await addBuffers(page, [{ name: 'simple.pdf', buffer: Buffer.from(await makePdf(1, 'Simple')) }]);
  await runTool(page);
  await expect(page.locator('#result-title')).toHaveText('Sin cambios');
  await expect(page.locator('.result')).toContainText('No se generó una copia, porque no había nada que cambiar.');
  await expect(page.locator('.result .btn-download')).toHaveCount(0);
});

test('sanitize makes no copy of a clean file', async ({ page }) => {
  await open(page, 'sanitize');
  await addBuffers(page, [{ name: 'limpio.pdf', buffer: Buffer.from(await makePdf(1, 'Limpio')) }]);
  await runTool(page);
  await expect(page.locator('#result-title')).toHaveText('Sin cambios');
  await expect(page.locator('.result .btn-download')).toHaveCount(0);
});

test('leaves a sticky note and a highlight with no appearance as they are, and says so', async ({ page }) => {
  const doc = await PDFDocument.load(await makePdf(1, 'Notas'));
  const ctx = doc.context;
  const note = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [300, 300, 320, 320], Contents: PDFString.of('Revisar la cifra') }));
  const popup = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [330, 300, 500, 400], Parent: note }));
  const highlight = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Highlight', Rect: [50, 500, 200, 515], QuadPoints: [50, 515, 200, 515, 50, 500, 200, 500], C: [1, 1, 0] }));
  const ap = ctx.register(ctx.stream('0 0 1 rg 0 0 50 50 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 50, 50] }));
  const square = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [100, 100, 150, 150], AP: { N: ap } }));
  doc.getPage(0).node.set(PDFName.of('Annots'), ctx.obj([note, popup, highlight, square]));
  await open(page, 'flatten');
  await addBuffers(page, [{ name: 'notas.pdf', buffer: Buffer.from(await doc.save()) }]);
  await runTool(page);
  // The square is drawn; the other two stay as they were, and the title says so instead of "Listo".
  await expect(page.locator('#result-title')).toHaveText('PDF generado · algunas anotaciones quedaron igual');
  await expect(page.locator('.result')).toContainText('1 notas adhesivas o adjuntos quedaron igual');
  await expect(page.locator('.result')).toContainText('1 anotaciones quedaron igual y se pueden seguir editando');
  await expect(page.locator('.result')).not.toContainText('No había campos');
  const out = await download(page);
  const annots = out.pdf.getPage(0).node.Annots()!;
  expect(annots.size()).toBe(3); // note, its pop-up and the highlight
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
