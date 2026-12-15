// PDF to Excel: an .xlsx built in the worker, on the device; scans get a pointer to OCR.
import { test, expect } from './test';
import { readFile } from 'node:fs/promises';
import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { addBuffers, open, runTool } from './helpers';

/** A statement over two pages: a ruled table whose header repeats on each page. */
async function statement() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const xs = [72, 222, 372, 522];
  for (let p = 0; p < 2; p++) {
    const page = doc.addPage([612, 792]);
    const rows = [['Concepto', 'Fecha', 'Valor'], ...[1, 2, 3].map((i) => [`Movimiento ${p * 3 + i}`, `0${i}/0${p + 1}/2026`, `${p * 3 + i}.250,00`])];
    const ys = rows.map((_, i) => 700 - i * 20).concat(700 - rows.length * 20);
    for (const y of ys) page.drawLine({ start: { x: xs[0]!, y }, end: { x: xs[3]!, y }, thickness: 0.7 });
    for (const x of xs) page.drawLine({ start: { x, y: ys[0]! }, end: { x, y: ys[ys.length - 1]! }, thickness: 0.7 });
    rows.forEach((row, r) => row.forEach((t, c) => page.drawText(t, { x: xs[c]! + 4, y: ys[r]! - 14, size: 10, font })));
  }
  return Buffer.from(await doc.save());
}

test('turns the tables of a PDF into an Excel workbook without network', async ({ page }) => {
  const net = await open(page, 'toexcel');
  await addBuffers(page, [{ name: 'extracto.pdf', buffer: await statement() }]);
  await expect(page.locator('.hint', { hasText: 'cifras a números' })).toBeVisible();
  await page.getByLabel('Hojas').selectOption('single');
  await runTool(page);
  await expect(page.locator('.result')).toContainText('Libro de Excel listo');
  await expect(page.locator('.result')).toContainText('Encabezados repetidos que quité');
  await expect(page.locator('.result .output .file-meta')).toContainText('1 hoja');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.result .output .btn-download').first().click()]);
  expect(dl.suggestedFilename()).toBe('extracto.xlsx');
  const files = unzipSync(new Uint8Array(await readFile((await dl.path())!)));
  const sheet = strFromU8(files['xl/worksheets/sheet1.xml']!);
  expect(sheet).toContain('<v>6250</v>');
  expect(strFromU8(files['xl/sharedStrings.xml']!).match(/Concepto/g)).toHaveLength(1);
  expect(net.external()).toEqual([]);
});

test('points scans to OCR first', async ({ page }) => {
  await open(page, 'toexcel', 'en');
  // A page that is only a picture, like a scanner's output.
  const doc = await PDFDocument.create();
  const png = await doc.embedPng(await readFile(new URL('./fixtures/foto.png', import.meta.url)));
  doc.addPage([400, 500]).drawImage(png, { x: 0, y: 0, width: 400, height: 500 });
  await addBuffers(page, [{ name: 'scan.pdf', buffer: Buffer.from(await doc.save()) }]);
  await runTool(page);
  await expect(page.locator('.result')).toContainText('Recognize text and convert again');
});

test('lets the decimal mark be chosen when the figures leave it in doubt', async ({ page }) => {
  await open(page, 'toexcel');
  // Only figures like 1.200: read as thousands unless the person says the dot is decimal.
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p = doc.addPage([612, 792]);
  [['Medida', 'Lote', 'Valor'], ['Ancho', 'A', '1.200'], ['Alto', 'B', '2.300']].forEach((row, r) => row.forEach((t, c) => p.drawText(t, { x: 90 + c * 160, y: 700 - r * 14, size: 10, font })));
  await addBuffers(page, [{ name: 'medidas.pdf', buffer: Buffer.from(await doc.save()) }]);
  await page.getByLabel('Separador decimal').selectOption('.');
  await runTool(page);
  await expect(page.locator('.result')).toContainText('Libro de Excel listo');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.result .output .btn-download').first().click()]);
  const sheet = strFromU8(unzipSync(new Uint8Array(await readFile((await dl.path())!)))['xl/worksheets/sheet1.xml']!);
  expect(sheet).toContain('<v>1.2</v>');
  expect(sheet).toContain('<v>2.3</v>');
});

for (const [lang, label, title, warning, fallback] of [
  ['es', 'Incluir el texto fuera de las tablas', 'Sin archivo para descargar', 'No se encontraron tablas', 'No encontré tablas'],
  ['en', 'Include the text outside tables', 'No file to download', 'No tables were found', 'each line of text goes in a row'],
] as const) {
  test(`tables-only does not offer an empty workbook and explains the fallback (${lang})`, async ({ page }) => {
    await open(page, 'toexcel', lang);
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const p = doc.addPage([612, 792]);
    p.drawText('Synthetic plain text for Excel.', { x: 72, y: 700, font, size: 11 });
    await addBuffers(page, [{ name: 'plain.pdf', buffer: Buffer.from(await doc.save()) }]);
    const include = page.getByLabel(label);
    await include.uncheck();
    await runTool(page);
    await expect(page.locator('#result-title')).toHaveText(title);
    await expect(page.locator('.result .notes-warn')).toContainText(warning);
    await expect(page.locator('.result .btn-download')).toHaveCount(0);

    await include.check();
    await runTool(page);
    await expect(page.locator('.result')).toContainText(fallback);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.result .btn-download').click()]);
    const xlsx = unzipSync(new Uint8Array(await readFile((await dl.path())!)));
    expect(strFromU8(xlsx['xl/sharedStrings.xml']!)).toContain('Synthetic plain text for Excel.');
  });
}
