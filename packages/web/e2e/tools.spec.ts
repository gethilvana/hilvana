import { randomBytes } from 'node:crypto';
import { test, expect } from './test';
import { PDFDocument, PDFName, PDFDict } from 'pdf-lib';
import { addBuffers, addFiles, download, fx, open, recipe, runTool } from './helpers';

test('merges PDFs and a Word document in the chosen order', async ({ page }) => {
  const net = await open(page, 'merge');
  await addFiles(page, 'factura-octubre.pdf', 'factura-noviembre.pdf', 'contrato.docx');
  await expect(page.locator('.file')).toHaveCount(3);
  await expect(page.locator('.file').nth(2)).toContainText('Convertido desde Word');
  await page.getByRole('button', { name: 'Subir contrato.docx' }).click();
  await runTool(page);
  const out = await download(page);
  expect(out.name).toBe('factura-octubre-unido.pdf');
  expect(out.pdf.getPageCount()).toBe(6);
  expect((await recipe(page)).steps[0]).toEqual({ op: 'merge', files: ['factura-octubre.pdf', 'contrato.docx', 'factura-noviembre.pdf'] });
  expect(net.external()).toEqual([]);
});

test('needs two files to merge', async ({ page }) => {
  await open(page, 'merge');
  await addFiles(page, 'factura-octubre.pdf');
  await expect(page.locator('.blocker')).toHaveText('Agrega al menos dos archivos para unirlos.');
  await expect(page.locator('.action .btn-primary')).toBeDisabled();
});

test('removes and reorders pages from the grid', async ({ page }) => {
  await open(page, 'pages');
  await addFiles(page, 'escaneo.pdf');
  await expect(page.locator('.page')).toHaveCount(6);
  await expect(page.locator('.action .btn-primary')).toBeDisabled();
  await page.getByRole('button', { name: 'Página 2', exact: true }).click();
  await page.getByRole('button', { name: 'Página 3', exact: true }).click();
  await expect(page.locator('.grid-summary')).toHaveText('Quedan 4 de 6 páginas');
  await page.getByRole('button', { name: 'Mover la página 6 antes' }).click();
  await runTool(page);
  const out = await download(page);
  expect(out.pdf.getPageCount()).toBe(4);
  expect((await recipe(page)).steps[0]).toEqual({ op: 'select', pages: '1,4,6,5' });
});

test('splits into one file per page, with a zip of all parts', async ({ page }) => {
  await open(page, 'split');
  await addFiles(page, 'factura-noviembre.pdf');
  await runTool(page);
  await expect(page.locator('.result .output')).toHaveCount(3);
  await expect(page.getByRole('link', { name: 'Descargar todo (.zip)' })).toHaveAttribute('download', 'factura-noviembre-partes.zip');
  expect((await download(page, 2)).pdf.getPageCount()).toBe(1);
  expect(await recipe(page)).toEqual({ version: 1, steps: [{ op: 'split' }], output: { filename: '{name}' } });
});

test('splits by ranges', async ({ page }) => {
  await open(page, 'split');
  await addFiles(page, 'escaneo.pdf');
  await page.getByLabel('Cómo dividir').selectOption('ranges');
  await page.getByLabel('Rangos').fill('1-2; 3-last');
  await runTool(page);
  await expect(page.locator('.result .output')).toHaveCount(2);
  expect((await download(page, 1)).pdf.getPageCount()).toBe(4);
  expect((await recipe(page)).steps).toEqual([{ op: 'split', ranges: ['1-2', '3-last'] }]);
});

test('asks for ranges before splitting by ranges', async ({ page }) => {
  await open(page, 'split');
  await addFiles(page, 'escaneo.pdf');
  await page.getByLabel('Cómo dividir').selectOption('ranges');
  await expect(page.locator('.blocker')).toHaveText('Escribe al menos un rango, por ejemplo 1-3; 4-last.');
  await expect(page.locator('.action .btn-primary')).toBeDisabled();
});

test('rotates only the chosen pages', async ({ page }) => {
  await open(page, 'rotate');
  await addFiles(page, 'escaneo.pdf');
  await page.getByRole('button', { name: 'Página 1', exact: true }).click();
  await page.getByLabel('Giro').selectOption('180');
  await runTool(page);
  const pages = (await download(page)).pdf.getPages();
  expect(pages.map((p) => p.getRotation().angle)).toEqual([180, 90, 0, 0, 0, 0]);
});

test('shows the recipe for a batch of Word documents too', async ({ page }) => {
  await open(page, 'word');
  await page.locator('.drop input[type=file]').setInputFiles([fx('contrato.docx'), fx('contrato.docx')]);
  await expect(page.locator('.file')).toHaveCount(2);
  await runTool(page);
  await expect(page.locator('.result .output')).toHaveCount(2);
  expect(await recipe(page)).toEqual({ version: 1, steps: [{ op: 'merge' }], output: { filename: '{name}' } });
  await expect(page.locator('.recipe .hint')).toContainText('se aplicó a cada documento');
});

test('converts Word to PDF with embedded fonts', async ({ page }) => {
  const net = await open(page, 'word');
  await addFiles(page, 'contrato.docx');
  await runTool(page);
  const out = await download(page);
  expect(out.name).toBe('contrato.pdf');
  expect(out.pdf.getPageCount()).toBe(1);
  expect(net.external()).toEqual([]);
});

test('turns images into a PDF', async ({ page }) => {
  await open(page, 'images');
  await addFiles(page, 'foto.png');
  await page.getByLabel('Tamaño de página').selectOption('a4');
  await runTool(page);
  const p = (await download(page)).pdf.getPage(0);
  // foto.png is 800×600: a landscape image gets a landscape A4 page.
  expect([Math.round(p.getWidth()), Math.round(p.getHeight())]).toEqual([842, 595]);
});

test('signs the last page with a drawn signature', async ({ page }) => {
  await open(page, 'sign');
  await addFiles(page, 'factura-noviembre.pdf');
  await expect(page.locator('.blocker')).toHaveText('Dibuja o sube una firma.');
  const pad = page.locator('.signature-pad');
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + 110);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + 40 + i * 18, box.y + 110 - Math.sin(i) * 30);
  await page.mouse.up();
  await expect(page.locator('.action .btn-primary')).toBeEnabled();
  await runTool(page);
  const pdf = (await download(page)).pdf;
  const xobjects = (p: number) => {
    const res = pdf.getPage(p).node.Resources();
    const x = res?.lookupMaybe(PDFName.of('XObject'), PDFDict);
    return x ? x.keys().length : 0;
  };
  expect(xobjects(2)).toBeGreaterThan(0);
  expect(xobjects(0)).toBe(0);
});

test('refuses text with characters no font has, instead of drawing "?"', async ({ page }) => {
  for (const tool of ['watermark', 'stamp'] as const) {
    await page.goto(`./?lang=es#/${tool}`);
    await addFiles(page, 'factura-octubre.pdf');
    await page.getByLabel('Texto').fill('REVISIÓN 日本語');
    await page.locator('.action .btn-primary').click();
    await expect(page.locator('.error')).toContainText('no tiene una fuente para estos caracteres del texto: 日本語');
    await expect(page.locator('.result')).toHaveCount(0);
  }
});

test('stamps text with symbols outside the standard fonts', async ({ page }) => {
  const net = await open(page, 'stamp');
  await addFiles(page, 'factura-octubre.pdf');
  await page.getByLabel('Texto').fill('✓ Aprobado {date}');
  await runTool(page);
  expect((await download(page)).pdf.getPageCount()).toBe(2);
  expect((await recipe(page)).steps[0]).toMatchObject({ op: 'stampText', text: '✓ Aprobado {date}', pages: '1', anchor: 'top-right' });
  expect(net.external()).toEqual([]);
});

test('numbers pages and adds a watermark', async ({ page }) => {
  await open(page, 'number');
  await addFiles(page, 'escaneo.pdf');
  await runTool(page);
  expect((await recipe(page)).steps[0]).toMatchObject({ op: 'numberPages', format: 'Página {n} de {total}' });
  await page.goto('./?lang=es#/watermark');
  await addFiles(page, 'escaneo.pdf');
  await runTool(page);
  expect((await download(page)).pdf.getPageCount()).toBe(6);
});

test('compresses and reports the result', async ({ page }) => {
  await open(page, 'compress');
  await addFiles(page, 'escaneo.pdf');
  await page.getByLabel('Nivel').selectOption('lossless');
  await runTool(page);
  await expect(page.locator('.notes')).toBeVisible();
  expect((await recipe(page)).steps[0]).toEqual({ op: 'compress', level: 'lossless' });
});

test('says so in the title when the size target is not reached, and still offers the file', async ({ page }) => {
  // 2.5 MB of random data attached: nothing to compress, so a 2 MB target cannot be met.
  const doc = await PDFDocument.create();
  doc.addPage().drawText('Anexo');
  await doc.attach(new Uint8Array(randomBytes(2_500_000)), 'datos.bin', { mimeType: 'application/octet-stream' });
  await open(page, 'compress');
  await addBuffers(page, [{ name: 'anexo.pdf', buffer: Buffer.from(await doc.save()) }]);
  await page.getByLabel('Nivel').selectOption('target');
  await runTool(page);
  await expect(page.locator('#result-title')).toHaveText('PDF generado · no alcanzó el tamaño objetivo');
  await expect(page.locator('.result')).toContainText('No se alcanzó 2.00 MB');
  await expect(page.locator('.result .btn-download')).toHaveCount(1);
});

test('shows and removes identifying metadata', async ({ page }) => {
  await open(page, 'metadata');
  await addFiles(page, 'factura-octubre.pdf');
  await expect(page.locator('.meta-list')).toContainText('Jorge Prueba');
  await runTool(page);
  const pdf = (await download(page)).pdf;
  expect(pdf.getAuthor()).toBeUndefined();
  expect(pdf.getTitle()).toBeUndefined();
});

test('explains files it cannot read', async ({ page }) => {
  await open(page, 'compress');
  await page.locator('.drop input[type=file]').setInputFiles({ name: 'roto.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nnot really a pdf') });
  await expect(page.locator('.file-error')).toBeVisible();
  await expect(page.locator('.action .btn-primary')).toBeDisabled();
});

test('gives the same reason for a damaged file in the list and in the result', async ({ page }) => {
  await open(page, 'merge');
  await addFiles(page, 'factura-octubre.pdf', 'factura-noviembre.pdf');
  await page.locator('.drop input[type=file]').setInputFiles({ name: 'roto.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nnot really a pdf') });
  const reason = (await page.locator('.file-error').innerText()).trim().replace(/\.$/, '');
  await runTool(page);
  await expect(page.locator('.result')).toContainText(`Se usaron 2 archivos. Se omitió roto.pdf (${reason}).`);
  expect((await download(page)).pdf.getPageCount()).toBeGreaterThan(1);
});

test('keeps compatible files when switching tools', async ({ page }) => {
  await open(page, 'merge');
  await addFiles(page, 'factura-octubre.pdf', 'factura-noviembre.pdf');
  // the tools' own list: the footer also links to the guide on how to compress a PDF
  await page.getByRole('navigation', { name: 'Herramientas' }).getByRole('link', { name: 'Comprimir', exact: true }).click();
  await expect(page.locator('.file')).toHaveCount(1);
  await page.getByRole('link', { name: 'Imágenes a PDF' }).click();
  await expect(page.locator('.file')).toHaveCount(0);
});

test('compresses photos with MozJPEG in the browser (progressive JPEG, far smaller)', async ({ page }) => {
  const jpeg = (await import('jpeg-js')).default;
  const { PDFDocument, PDFRawStream } = await import('pdf-lib');
  const w = 2000, h = 1400;
  const data = new Uint8Array(w * h * 4);
  let seed = 3;
  for (let i = 0; i < w * h; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const n = (seed / 0x7fffffff - 0.5) * 30;
    data[i * 4] = 128 + 90 * Math.sin(i / 7000) + n; data[i * 4 + 1] = 120 + n; data[i * 4 + 2] = 90 + 60 * Math.cos(i / 5000) + n; data[i * 4 + 3] = 255;
  }
  const doc = await PDFDocument.create();
  const img = await doc.embedJpg(new Uint8Array(jpeg.encode({ data, width: w, height: h }, 92).data));
  doc.addPage([612, 792]).drawImage(img, { x: 36, y: 300, width: 540, height: 378 });
  const src = await doc.save();

  const net = await open(page, 'compress');
  await page.locator('.drop input[type=file]').setInputFiles({ name: 'foto-expediente.pdf', mimeType: 'application/pdf', buffer: Buffer.from(src) });
  await page.getByLabel('Nivel').selectOption('balanced');
  await runTool(page);
  const out = await download(page);
  expect(out.bytes.length).toBeLessThan(src.length * 0.25);
  const images = [...out.pdf.context.enumerateIndirectObjects()].map(([, o]) => o).filter((o) => o instanceof PDFRawStream && String(o.dict.get(PDFName.of('Subtype'))) === '/Image') as InstanceType<typeof PDFRawStream>[];
  const c = images[0]!.contents;
  // SOF2 (0xFFC2) marks a progressive JPEG: MozJPEG's output, not the jpeg-js fallback's.
  expect(c.some((b, i) => b === 0xff && c[i + 1] === 0xc2)).toBe(true);
  expect(net.external()).toEqual([]);
});

test('on a computer, results are a plain download, with no share button', async ({ page }) => {
  await open(page, 'merge');
  await addFiles(page, 'factura-octubre.pdf', 'factura-noviembre.pdf');
  await runTool(page);
  await expect(page.locator('.btn-share')).toHaveCount(0);
  await expect(page.locator('.result .btn-download')).toHaveText('Descargar');
});

// QA, 7 December 2026 (EX-07): Japanese and Arabic became "?" under a title that said "Done".
test('a Word file whose characters became "?" says so in the result title', async ({ page }) => {
  const { Document, Packer, Paragraph } = await import('docx');
  const doc = new Document({ sections: [{ children: [new Paragraph('Hola'), new Paragraph('こんにちは世界'), new Paragraph('مرحبا')] }] });
  await open(page, 'word');
  await page.locator('.drop input[type=file]').setInputFiles([{ name: 'multilingue.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(await Packer.toBuffer(doc)) }]);
  await expect(page.locator('.file-meta', { hasText: /Leyendo/ })).toHaveCount(0);
  await expect(page.locator('.file')).toContainText('12 caracteres distintos (chino o japonés, árabe)');
  await runTool(page);
  await expect(page.locator('#result-title')).toHaveText('PDF generado · con caracteres reemplazados por «?»');
});
