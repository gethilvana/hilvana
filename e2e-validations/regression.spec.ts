import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { decode, encode } from 'fast-png';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, StandardFonts, rgb } from 'pdf-lib';
import { addBuffers, addFiles, download, makePdf, open, pageTexts, runTool } from '../packages/web/e2e/helpers';

test('R02 · changing split ranges withdraws the prior download', async ({ page }) => {
  await open(page, 'split');
  await addBuffers(page, [{ name: 'rangos.pdf', buffer: await makePdf(6, 'Rangos') }]);
  await page.getByLabel('Cómo dividir').selectOption('ranges');
  const ranges = page.getByRole('textbox', { name: 'Rangos', exact: true });
  await ranges.fill('1-2');
  await runTool(page);
  expect(await pageTexts((await download(page)).bytes)).toEqual(['Rangos Página 1', 'Rangos Página 2']);

  await ranges.fill('5-6');
  await expect(page.locator('.btn-download')).toHaveCount(0);
  await runTool(page);
  expect(await pageTexts((await download(page)).bytes)).toEqual(['Rangos Página 5', 'Rangos Página 6']);

  await ranges.fill('9-10');
  await expect(page.locator('.btn-download')).toHaveCount(0);
  await page.locator('.action .btn-primary').click();
  await expect(page.locator('.error')).toBeVisible();
  await expect(page.locator('.btn-download')).toHaveCount(0);
});

test('R03 · internal links follow their destination after reordering pages', async ({ page }) => {
  const doc = await PDFDocument.load(await makePdf(3, 'Enlace'));
  const [source, , target] = doc.getPages();
  source!.node.addAnnot(doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [50, 720, 200, 740], Border: [0, 0, 0],
    Dest: [target!.ref, 'Fit'],
  })));
  await open(page, 'pages');
  await addBuffers(page, [{ name: 'enlaces.pdf', buffer: Buffer.from(await doc.save()) }]);
  await page.getByRole('button', { name: 'Mover la página 3 antes' }).click();
  await page.getByRole('button', { name: 'Mover la página 3 antes' }).click();
  await runTool(page);
  const out = await download(page);
  expect(await pageTexts(out.bytes)).toEqual(['Enlace Página 3', 'Enlace Página 1', 'Enlace Página 2']);
  const [first, second] = out.pdf.getPages();
  const links = second!.node.Annots()!;
  expect(links.size()).toBe(1);
  const destination = links.lookup(0, PDFDict).lookup(PDFName.of('Dest'), PDFArray);
  expect(destination.get(0).toString()).toBe(first!.ref.toString());
});

test('R04 · flattening keeps the visible edited value and removes fields', async ({ page }) => {
  await open(page, 'form');
  await addFiles(page, 'formulario.pdf');
  await page.getByLabel('nombre (obligatorio)').fill('Ana Control QA');
  await runTool(page);
  const editable = await download(page);
  expect(editable.pdf.getForm().getTextField('nombre').getText()).toBe('Ana Control QA');

  await page.getByRole('checkbox', { name: /Dejarlo fijo/ }).check();
  await expect(page.locator('.btn-download')).toHaveCount(0);
  await runTool(page);
  const flat = await download(page);
  expect(flat.pdf.getForm().getFields()).toHaveLength(0);
  expect((await pageTexts(flat.bytes)).join(' ')).toContain('Ana Control QA');
});

test('R07 · mixed PDF + Word + PDF retains the exact page order', async ({ page }) => {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (['POST', 'PUT', 'PATCH'].includes(request.method())) writes.push(new URL(request.url()).pathname);
  });
  await open(page, 'merge');
  const word = await readFile(new URL('../packages/web/e2e/fixtures/contrato.docx', import.meta.url));
  await addBuffers(page, [
    { name: 'a.pdf', buffer: await makePdf(1, 'Alfa') },
    { name: 'b.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word },
    { name: 'c.pdf', buffer: await makePdf(1, 'Delta') },
  ]);
  await runTool(page);
  expect(await pageTexts((await download(page)).bytes)).toEqual([
    'Alfa Página 1', expect.stringContaining('Contrato de prestación de servicios'), 'Delta Página 1',
  ]);
  expect(writes).toEqual([]);
});

test.describe('Planner simulated at the network boundary', () => {
  test.use({ serviceWorkers: 'block' });
  test('R13 · aliases only, explicit execution, downloaded numbers and order', async ({ page }) => {
    const requests: unknown[] = [];
    await page.route('**/api/plan', async (route) => {
      requests.push(route.request().postDataJSON());
      await route.fulfill({ json: {
        model: 'gpt-oss-120b', promptVersion: 2,
        answer: JSON.stringify({ recipe: { version: 1, steps: [
          { op: 'merge', files: ['file-1.pdf', 'file-2.pdf'] }, { op: 'numberPages', format: '{n}/{total}' },
        ] } }),
      } });
    });
    await open(page, 'agent');
    await addBuffers(page, [
      { name: 'alfa-privado.pdf', buffer: await makePdf(2, 'Alfa') },
      { name: 'beta-privado.pdf', buffer: await makePdf(1, 'Beta') },
    ]);
    await page.getByLabel('Ocultar los nombres de archivo').check();
    const request = 'Une en orden y numera todas las páginas';
    await page.getByLabel('¿Qué quieres hacer con estos archivos?').fill(request);
    await page.getByRole('button', { name: 'Armar el plan' }).click();
    await expect(page.locator('.agent-steps li')).toHaveCount(2);
    await expect(page.locator('.btn-download')).toHaveCount(0);
    expect(requests).toEqual([{
      request, promptVersion: expect.any(Number), inputs: [
        { name: 'file-1.pdf', kind: 'pdf', pages: 2, sizeKB: expect.any(Number) },
        { name: 'file-2.pdf', kind: 'pdf', pages: 1, sizeKB: expect.any(Number) },
      ],
    }]);
    await runTool(page);
    const texts = await pageTexts((await download(page)).bytes);
    expect(texts).toEqual([/Alfa Página 1.*1\/3/, /Alfa Página 2.*2\/3/, /Beta Página 1.*3\/3/].map(expect.stringMatching));
  });
});

// Only compare fingerprints of synthetic image objects, never copy their bytes out.
function imageDigests(pdf: PDFDocument) {
  return pdf.context.enumerateIndirectObjects().flatMap(([, object]) =>
    object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype'))?.toString() === '/Image'
      ? [createHash('sha256').update(object.getContents()).digest('hex')]
      : [],
  );
}

function expectOriginalImageReplaced(source: PDFDocument, result: PDFDocument) {
  const original = imageDigests(source);
  const output = imageDigests(result);
  expect(original.length).toBeGreaterThan(0);
  expect(output.length).toBeGreaterThan(0);
  expect(output.filter((digest) => original.includes(digest))).toHaveLength(0);
}

test('EX-10A · downloaded OCR then redacted scan removes the selected text', async ({ page }) => {
  await open(page, 'ocr');
  await addFiles(page, 'escaneo-ocr.pdf');
  await runTool(page);
  const ocr = await download(page);
  expect(await pageTexts(ocr.bytes)).toEqual([expect.stringContaining('123 456 789')]);
  await open(page, 'redact');
  await addBuffers(page, [{ name: 'ocr-qa.pdf', buffer: ocr.bytes }]);
  await page.getByLabel('Textos o números a tachar').fill('123 456 789');
  await expect(page.locator('.redact-status')).toContainText('1 coincidencia');
  await runTool(page);
  const out = await download(page);
  const [content] = await pageTexts(out.bytes);
  expectOriginalImageReplaced(ocr.pdf, out.pdf);
  expect(content).not.toContain('123 456 789');
  expect(content).toContain('Extracto de cuenta de ahorros');
});

test('EX-10B · area redaction affects the rendered scan, not the control region', async ({ page }, info) => {
  const width = 240;
  const height = 320;
  const data = new Uint8Array(width * height * 3).fill(255);
  for (let y = 64; y < 256; y++) {
    if (y > 96 && y < 224) continue;
    for (let x = 48; x < 96; x++) {
      const offset = (y * width + x) * 3;
      data[offset] = 0;
      data[offset + 1] = 128;
      data[offset + 2] = 200;
    }
  }
  const source = await PDFDocument.create();
  const img = await source.embedPng(encode({ width, height, data, channels: 3 }));
  source.addPage([width, height]).drawImage(img, { x: 0, y: 0, width, height });
  await page.setViewportSize({ width: 1280, height: 1500 });
  await open(page, 'redact');
  const sourceBytes = Buffer.from(await source.save());
  await addBuffers(page, [{ name: 'escaneo-areas.pdf', buffer: sourceBytes }]);
  const preview = page.locator('.redact-page');
  await expect(preview.locator('img')).toBeVisible();
  await preview.scrollIntoViewIfNeeded();
  const box = (await preview.boundingBox())!;
  await page.mouse.move(box.x + box.width * .16, box.y + box.height * .17);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .44, box.y + box.height * .33, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Área 1, página 1' })).toBeVisible();
  await runTool(page);
  const out = await download(page);
  expect(out.pdf.getPageCount()).toBe(1);
  expectOriginalImageReplaced(await PDFDocument.load(sourceBytes), out.pdf);
  const pdfPath = info.outputPath('area-redactada.pdf');
  const prefix = info.outputPath('area-render');
  await writeFile(pdfPath, out.bytes);
  execFileSync('pdftoppm', ['-r', '72', '-png', '-singlefile', pdfPath, prefix]);
  const rendered = decode(await readFile(prefix + '.png'));
  expect([rendered.width, rendered.height]).toEqual([width, height]);
  const rgb = (x: number, y: number) => {
    const start = (y * width + x) * rendered.channels;
    return Array.from(rendered.data.slice(start, start + 3));
  };
  expect(rgb(70, 80).every((value) => value < 20)).toBe(true);
  expect(rgb(70, 240)).toEqual([0, 128, 200]);
  await info.attach('pdf-render', { path: prefix + '.png', contentType: 'image/png' });
});

for (const used of [true, false]) {
  test(`R12 · KDP reports a declared font accurately when ${used ? 'used' : 'unused'}`, async ({ page }) => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    for (let i = 0; i < 25; i++) {
      const sheet = doc.addPage([432, 648]);
      sheet.node.setFontDictionary(PDFName.of('QaFont'), font.ref);
      sheet.drawRectangle({ x: 160, y: 250, width: 110, height: 100, color: rgb(0, 0, 0) });
      if (used) sheet.drawText('Control de fuente', { font, x: 145, y: 380, size: 12 });
    }
    await open(page, 'kdp');
    await addBuffers(page, [{ name: 'control-kdp.pdf', buffer: Buffer.from(await doc.save()) }]);
    // The unused declaration is the control; it should not block an otherwise printable PDF.
    await page.getByLabel('Tamaño de corte').selectOption('6x9');
    const lines = page.locator('.kdp-lines');
    if (used) await expect(lines).toContainText(/fuente.*sin incrustar/i);
    else await expect(lines).toContainText(/todo el texto visible/i);
    await runTool(page);
    const out = await download(page);
    expect(out.pdf.getPageCount()).toBe(26);
    for (const sheet of out.pdf.getPages()) expect(sheet.getSize()).toEqual({ width: 432, height: 648 });
    await expect(page.locator('#result-title')).toHaveText(used ? 'PDF generado · quedan correcciones' : 'Listo');
  });
}
