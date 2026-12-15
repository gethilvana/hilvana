import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';

type Cell = string | number;
type Fixture = 'separate-tables' | 'ambiguous' | 'decimal-control' | 'no-tables' | 'text-tables';

async function fixture(kind: Fixture) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([612, 792]);
  const xs = [70, 240, 350, 510];
  const text = (value: string, x: number, y: number, target = page) =>
    target.drawText(value, { x, y, font, size: 11 });
  function grid(rows: string[][], y: number, target = page) {
    const ys = Array.from({ length: rows.length + 1 }, (_, i) => y - 24 * i);
    for (const x of xs) target.drawLine({ start: { x, y: ys[0]! }, end: { x, y: ys.at(-1)! }, thickness: 0.7 });
    for (const yy of ys) target.drawLine({ start: { x: xs[0]!, y: yy }, end: { x: xs.at(-1)!, y: yy }, thickness: 0.7 });
    rows.forEach((row, r) => row.forEach((value, c) => text(value, xs[c]! + 7, ys[r]! - 16, target)));
  }
  if (kind === 'no-tables') {
    text('Resumen sintético sin columnas', 70, 700);
    text('Referencia de prueba 2468', 70, 660);
  } else if (kind === 'text-tables') {
    text('Bodega A', 70, 730);
    grid([['Turno AM', 'Recibido', 'Norte'], ['Turno PM', 'En espera', 'Norte']], 700);
    const next = pdf.addPage([612, 792]);
    text('Bodega B', 70, 730, next);
    grid([['Turno AM', 'Recibido', 'Norte'], ['Turno PM', 'En tránsito', 'Sur']], 700, next);
  } else if (kind === 'separate-tables') {
    text('Lote A', 70, 730);
    grid([['Servicio A', 'USD', '100'], ['Servicio B', 'USD', '20']], 700);
    text('Lote B', 70, 612);
    grid([['Servicio A', 'USD', '100'], ['Servicio C', 'USD', '30']], 580);
  } else {
    grid([['Item', 'Unidad', 'Cantidad'], ['Muestra A', 'kg', '1.200'],
      ['Muestra B', 'kg', kind === 'ambiguous' ? '2.300' : '2.50']], 700);
  }
  return Buffer.from(await pdf.save());
}

async function openExcel(page: Page, kind: Fixture) {
  await page.goto('./?lang=es#/toexcel');
  await expect(page.getByRole('heading', { name: 'PDF a Excel', exact: true })).toBeVisible();
  await page.locator('.drop input[type=file]').setInputFiles({
    name: 'excel-qa.pdf', buffer: await fixture(kind), mimeType: 'application/pdf',
  });
  const run = page.locator('.action .btn-primary');
  await expect(run).toBeEnabled();
  return run;
}

/** Read actual cell types and positions in the downloaded workbook, not the UI's success text. */
async function readOutput(page: Page, info: TestInfo) {
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.locator('.result .output .btn-download').first().click(),
  ]);
  expect(download.suggestedFilename()).toBe('excel-qa.xlsx');
  const bytes = await readFile((await download.path())!);
  await info.attach('Libro sintético descargado', {
    body: bytes, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const files = unzipSync(bytes);
  const sheet = strFromU8(files['xl/worksheets/sheet1.xml']!);
  const shared = files['xl/sharedStrings.xml'] ? strFromU8(files['xl/sharedStrings.xml']) : '<sst/>';
  return page.evaluate(({ sheet, shared }) => {
    const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');
    const strings = [...parse(shared).getElementsByTagName('si')].map((si) => si.textContent ?? '');
    const rows: Cell[][] = [];
    for (const row of parse(sheet).getElementsByTagName('row')) {
      const values: Cell[] = ['', '', ''];
      for (const cell of row.getElementsByTagName('c')) {
        const ref = cell.getAttribute('r')?.replace(/\d+$/, '');
        const col = ref?.length === 1 ? 'ABC'.indexOf(ref) : -1;
        if (col < 0) continue;
        const value = cell.getElementsByTagName('v')[0]?.textContent ?? '';
        const type = cell.getAttribute('t');
        values[col] = type === 's' ? strings[Number(value)]! : type === 'inlineStr' ? (cell.textContent ?? '')
          : (!type || type === 'n') && value !== '' ? Number(value) : value;
      }
      if (values.some((value) => value !== '')) rows.push(values);
    }
    return rows;
  }, { sheet, shared });
}

const expectedRows: Cell[][] = [
  ['Lote A', '', ''], ['Servicio A', 'USD', 100], ['Servicio B', 'USD', 20],
  ['Lote B', '', ''], ['Servicio A', 'USD', 100], ['Servicio C', 'USD', 30],
];

for (const mode of ['page', 'single'] as const) {
  test(`R14 · PDF a Excel conserva ambas filas iguales en tablas separadas (${mode})`, async ({ page }, info) => {
    const run = await openExcel(page, 'separate-tables');
    await page.getByLabel('Hojas').selectOption(mode);
    await run.click();
    const rows = await readOutput(page, info);
    expect(rows).toEqual(expectedRows);
    expect(rows.reduce((total, row) => total + (typeof row[2] === 'number' ? row[2] : 0), 0)).toBe(250);
  });
}

test('R15A · el punto decimal inequívoco queda como número y conserva el valor', async ({ page }, info) => {
  const run = await openExcel(page, 'decimal-control');
  await run.click();
  expect((await readOutput(page, info)).slice(1)).toEqual([
    ['Muestra A', 'kg', 1.2], ['Muestra B', 'kg', 2.5],
  ]);
});

test('R15B · cifras ambiguas: respetar el punto elegido o preservar el texto original', async ({ page }, info) => {
  const run = await openExcel(page, 'ambiguous');
  // Accept either an explicit, accessible override, or a conservative result that does not guess.
  const decimal = page.getByRole('combobox', { name: /decimal/i });
  const canChoose = await decimal.isVisible();
  if (canChoose) {
    const dot = decimal.locator('option').filter({ hasText: /punto|dot|1,234\.56/i });
    await expect(dot).toHaveCount(1);
    await decimal.selectOption({ label: (await dot.innerText()).trim() });
  }
  await run.click();
  const rows = (await readOutput(page, info)).slice(1);
  expect(rows).toEqual(canChoose
    ? [['Muestra A', 'kg', 1.2], ['Muestra B', 'kg', 2.3]]
    : [['Muestra A', 'kg', '1.200'], ['Muestra B', 'kg', '2.300']]);
});


test('R16 · solo tablas: si no se encuentra ninguna, debe avisar en el resultado', async ({ page }) => {
  const run = await openExcel(page, 'no-tables');
  await page.getByLabel('Incluir el texto fuera de las tablas').uncheck();
  await run.click();
  const notice = /no (encontr[éeó]|hay|se (encontraron|detectaron)) tablas|sin tablas detectadas/i;
  await expect(page.locator('.result, [role=alert]').filter({ hasText: notice }).first()).toBeVisible();
});


test('R17 · no quitar filas de texto de tablas distintas en páginas consecutivas', async ({ page }, info) => {
  const run = await openExcel(page, 'text-tables');
  await page.getByLabel('Hojas').selectOption('single');
  await run.click();
  expect(await readOutput(page, info)).toEqual([
    ['Bodega A', '', ''], ['Turno AM', 'Recibido', 'Norte'], ['Turno PM', 'En espera', 'Norte'],
    ['Bodega B', '', ''], ['Turno AM', 'Recibido', 'Norte'], ['Turno PM', 'En tránsito', 'Sur'],
  ]);
});
