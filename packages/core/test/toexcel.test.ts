/** PDF → Excel: ruled tables with merged cells, tables without rules, statements over several pages, figures and scans. */
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import { encodePng, parseFigure, pdfToExcel } from '@hilvana/core';

/* A small reader for what we write: every sheet as rows of values, plus its merged ranges and number formats. */
interface Sheet { name: string; rows: (string | number | undefined)[][]; merges: string[]; formats: Record<string, string>; bold: Set<string> }

function colIndex(ref: string) {
  const letters = /^[A-Z]+/.exec(ref)![0];
  return [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
}
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function readXlsx(bytes: Uint8Array): Sheet[] {
  const files = unzipSync(bytes);
  expect(Object.keys(files)).toEqual(expect.arrayContaining(['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/styles.xml', 'xl/_rels/workbook.xml.rels']));
  const shared = files['xl/sharedStrings.xml'] ? [...strFromU8(files['xl/sharedStrings.xml']).matchAll(/<si><t[^>]*>([\s\S]*?)<\/t><\/si>/g)].map((m) => unescape(m[1]!)) : [];
  const styles = strFromU8(files['xl/styles.xml']!);
  const numFmts = new Map([['1', '0'], ['2', '0.00'], ['3', '#,##0'], ['4', '#,##0.00'], ['9', '0%'], ['10', '0.00%'], ...[...styles.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"\/>/g)].map((m) => [m[1]!, unescape(m[2]!)] as [string, string])]);
  const fonts = [...styles.matchAll(/<font>([\s\S]*?)<\/font>/g)].map((m) => m[1]!.includes('<b/>'));
  const xfs = [...(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? '').matchAll(/<xf ([^>]*?)\/?>/g)].map((m) => ({ fmt: /numFmtId="(\d+)"/.exec(m[1]!)?.[1] ?? '0', font: Number(/fontId="(\d+)"/.exec(m[1]!)?.[1] ?? 0) }));
  const names = [...strFromU8(files['xl/workbook.xml']!).matchAll(/<sheet name="([^"]*)"/g)].map((m) => unescape(m[1]!));
  return names.map((name, i) => {
    const xml = strFromU8(files[`xl/worksheets/sheet${i + 1}.xml`]!);
    const rows: Sheet['rows'] = [];
    const formats: Record<string, string> = {};
    const bold = new Set<string>();
    for (const c of xml.matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const [, col, row, attrs, inner] = c;
      const ref = `${col}${row}`;
      const v = /<v>([^<]*)<\/v>/.exec(inner ?? '')?.[1];
      const s = Number(/ s="(\d+)"/.exec(attrs!)?.[1] ?? 0);
      const value = v === undefined ? undefined : / t="s"/.test(attrs!) ? shared[Number(v)] : Number(v);
      (rows[Number(row) - 1] ??= [])[colIndex(col!)] = value;
      const xf = xfs[s];
      if (xf && xf.fmt !== '0' && numFmts.has(xf.fmt)) formats[ref] = numFmts.get(xf.fmt)!;
      if (xf && fonts[xf.font]) bold.add(ref);
    }
    const merges = [...xml.matchAll(/<mergeCell ref="([^"]*)"\/>/g)].map((m) => m[1]!);
    return { name, rows: Array.from(rows, (r) => (r ? Array.from(r) : [])), merges, formats, bold };
  });
}

/** Text rows without empty cells, to compare content without caring about blank spacer rows. */
const values = (s: Sheet) => s.rows.filter((r) => r.some((v) => v !== undefined));

/** Draws a ruled table: column edges xs, row edges ys (top to bottom), cells as text or skipped. */
function ruled(page: PDFPage, font: PDFFont, xs: number[], ys: number[], rows: (string | null)[][], skip: { h?: [number, number][]; v?: [number, number][] } = {}) {
  // Horizontal rules: for each inner edge r and column c, unless skipped (a cell merged down).
  ys.forEach((y, r) => xs.slice(0, -1).forEach((x, c) => {
    if (skip.h?.some(([sr, sc]) => sr === r && sc === c)) return;
    page.drawLine({ start: { x, y }, end: { x: xs[c + 1]!, y }, thickness: 0.7 });
  }));
  xs.forEach((x, c) => ys.slice(0, -1).forEach((y, r) => {
    if (skip.v?.some(([sr, sc]) => sr === r && sc === c)) return;
    page.drawLine({ start: { x, y }, end: { x, y: ys[r + 1]! }, thickness: 0.7 });
  }));
  rows.forEach((row, r) => row.forEach((t, c) => { if (t) page.drawText(t, { x: xs[c]! + 4, y: ys[r]! - 14, size: 10, font }); }));
}

async function invoice() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([612, 792]);
  page.drawText('Factura 2026-118', { x: 72, y: 720, size: 18, font: bold });
  page.drawText('Cliente: Taller de ejemplo', { x: 72, y: 696, size: 11, font });
  // "Precio" spans two columns (no rule between them on the first row); "Producto", "Cantidad"
  // and "Papel" span two rows (no rule under them).
  const xs = [72, 202, 302, 402, 502], ys = [660, 640, 620, 600, 580];
  ruled(page, font, xs, ys, [
    [null, null, null, null],
    [null, null, 'Unidad', 'Total'],
    [null, '2', '$ 1.250,50', '$ 2.501,00'],
    [null, '1', '1.250,50', '(300,00)'],
  ], { v: [[0, 3]], h: [[1, 0], [1, 1], [3, 0]] });
  // A merged cell's text sits in its middle, across the rule that is missing.
  const across = (t: string, x0: number, x1: number, y: number) => page.drawText(t, { x: (x0 + x1 - font.widthOfTextAtSize(t, 10)) / 2, y, size: 10, font });
  across('Producto', 72, 202, 637);
  across('Cantidad', 202, 302, 637);
  across('Precio', 302, 502, 646);
  across('Papel', 72, 202, 597);
  page.drawText('Total: 2.201,00', { x: 380, y: 560, size: 11, font: bold });
  return doc.save();
}

describe('pdfToExcel', () => {
  it('turns a ruled table into cells, with merged cells and figures as numbers', async () => {
    const { bytes, report } = await pdfToExcel(await invoice());
    const [sheet, ...rest] = readXlsx(bytes);
    expect(rest).toHaveLength(0);
    expect(sheet!.name).toBe('Página 1');
    expect(report).toMatchObject({ pages: 1, sheets: 1, tables: 1, decimal: ',', scannedPages: [], unreadablePages: [], emptyPages: [] });
    const rows = values(sheet!);
    expect(rows[0]).toEqual(['Factura 2026-118']);
    expect(rows[1]).toEqual(['Cliente: Taller de ejemplo']);
    const table = rows.slice(2, 6);
    expect(table[0]).toEqual(['Producto', 'Cantidad', 'Precio']);
    expect(table[1]).toEqual([undefined, undefined, 'Unidad', 'Total']);
    expect(table[2]).toEqual(['Papel', 2, 1250.5, 2501]);
    expect(table[3]).toEqual([undefined, 1, 1250.5, -300]);
    expect(rows[6]).toEqual(['Total: 2.201,00']);
    // "Precio" over two columns; "Producto", "Cantidad" and "Papel" over two rows.
    expect([...sheet!.merges].sort()).toEqual(['A4:A5', 'A6:A7', 'B4:B5', 'C4:D4']);
    expect(report.merged).toBe(4);
    // Formats keep what the PDF showed: currency, two decimals, parentheses for negatives.
    const fmt = Object.values(sheet!.formats);
    expect(fmt).toEqual(expect.arrayContaining(['"$"#,##0.00', '#,##0.00', '0.00;(0.00)']));
    expect(report.numbers).toBe(6);
  });

  it('reads columns set apart by space as a table', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([612, 792]);
    let y = 700;
    for (const row of [['Date', 'Item', 'Amount'], ['2026-01-03', 'Coffee', '4.50'], ['2026-01-04', 'Train', '12.00'], ['2026-01-05', 'Lunch', '1,234.75']]) {
      row.forEach((t, c) => page.drawText(t, { x: 90 + c * 140, y, size: 10, font }));
      y -= 14;
    }
    const { bytes, report } = await pdfToExcel(await doc.save(), { lang: 'en' });
    const [sheet] = readXlsx(bytes);
    expect(sheet!.name).toBe('Page 1');
    expect(report).toMatchObject({ tables: 1, decimal: '.' });
    expect(values(sheet!)).toEqual([['Date', 'Item', 'Amount'], ['2026-01-03', 'Coffee', 4.5], ['2026-01-04', 'Train', 12], ['2026-01-05', 'Lunch', 1234.75]]);
  });

  it('puts a statement over several pages on one sheet, with its header once', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const xs = [72, 222, 372, 522];
    for (let p = 0; p < 3; p++) {
      const page = doc.addPage([612, 792]);
      const body = Array.from({ length: 4 }, (_, i) => [`Mov ${p * 4 + i + 1}`, `0${i + 1}/0${p + 1}/2026`, `${(p * 4 + i + 1) * 10},00`]);
      const ys = Array.from({ length: body.length + 2 }, (_, i) => 700 - i * 20);
      ruled(page, font, xs, ys, [['Concepto', 'Fecha', 'Valor'], ...body]);
    }
    const bytes = await doc.save();

    const perPage = await pdfToExcel(bytes);
    expect(readXlsx(perPage.bytes).map((s) => s.name)).toEqual(['Página 1', 'Página 2', 'Página 3']);

    const { bytes: out, report } = await pdfToExcel(bytes, { sheets: 'single' });
    const sheets = readXlsx(out);
    expect(sheets).toHaveLength(1);
    const rows = values(sheets[0]!);
    expect(rows[0]).toEqual(['Concepto', 'Fecha', 'Valor']);
    expect(rows).toHaveLength(13);
    expect(rows.filter((r) => r[0] === 'Concepto')).toHaveLength(1);
    expect(rows[12]).toEqual(['Mov 12', '04/03/2026', 120]);
    expect(report).toMatchObject({ tables: 3, repeatedHeaders: 2, sheets: 1 });
    // Dates stay as the text the PDF shows.
    expect(rows.every((r) => typeof r[1] === 'string')).toBe(true);
  });

  it('never drops a row of data that repeats, on one sheet', async () => {
    // Two tables on one page that start with the same row of data: both rows are data, and the
    // sum must stay 250. The same across two pages, where a header would be dropped.
    const twoTables = async (pages: 1 | 2) => {
      const doc = await PDFDocument.create({ updateMetadata: false });
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const xs = [72, 222, 372, 522];
      const first = doc.addPage([612, 792]);
      ruled(first, font, xs, [700, 680, 660], [['Caja', 'Enero', '100'], ['Banco', 'Enero', '50']]);
      const second = pages === 1 ? first : doc.addPage([612, 792]);
      second.drawText('Otra cuenta', { x: 72, y: 600, size: 11, font });
      ruled(second, font, xs, [560, 540, 520], [['Caja', 'Enero', '100'], ['Fondo', 'Enero', '0']]);
      return doc.save();
    };
    for (const pages of [1, 2] as const) {
      for (const sheets of ['page', 'single'] as const) {
        const { bytes, report } = await pdfToExcel(await twoTables(pages), { sheets });
        const figures = readXlsx(bytes).flatMap((s) => values(s)).map((r) => r[2]).filter((v): v is number => typeof v === 'number');
        expect(figures.reduce((a, b) => a + b, 0), `${pages} page(s), ${sheets}`).toBe(250);
        expect(report.repeatedHeaders).toBe(0);
      }
    }
  });

  it.each([true, false])('keeps repeated rows in independent sections (include text: %s)', async (text) => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const [store, region, amount] of [['A', 'Norte', '30'], ['B', 'Sur', '50']] as const) {
      const page = doc.addPage([612, 792]);
      page.drawText(`Bodega ${store}`, { x: 72, y: 730, size: 11, font });
      ruled(page, font, [72, 222, 372, 522], [700, 680, 660, 640], [['Turno AM', 'Recibido', 'Norte'], ['Turno PM', region, amount], ['Cierre', region, '15']]);
    }
    const { bytes, report } = await pdfToExcel(await doc.save(), { sheets: 'single', text });
    const rows = values(readXlsx(bytes)[0]!);
    const rowsA = [['Turno AM', 'Recibido', 'Norte'], ['Turno PM', 'Norte', 30], ['Cierre', 'Norte', 15]];
    const rowsB = [['Turno AM', 'Recibido', 'Norte'], ['Turno PM', 'Sur', 50], ['Cierre', 'Sur', 15]];
    expect(rows).toEqual(text ? [['Bodega A'], ...rowsA, ['Bodega B'], ...rowsB] : [...rowsA, ...rowsB]);
    expect(report.repeatedHeaders).toBe(0);
  });

  it('keeps an ambiguous text-only first row on consecutive pages without titles', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const status of ['En espera', 'En tránsito']) {
      ruled(doc.addPage([612, 792]), font, [72, 222, 372, 522], [700, 680, 660],
        [['Turno AM', 'Recibido', 'Norte'], ['Turno PM', status, 'Sur']]);
    }
    const { bytes, report } = await pdfToExcel(await doc.save(), { sheets: 'single' });
    expect(values(readXlsx(bytes)[0]!)).toEqual([
      ['Turno AM', 'Recibido', 'Norte'], ['Turno PM', 'En espera', 'Sur'],
      ['Turno AM', 'Recibido', 'Norte'], ['Turno PM', 'En tránsito', 'Sur'],
    ]);
    expect(report.repeatedHeaders).toBe(0);
  });

  it('leaves text out, or figures as text, when asked', async () => {
    const tablesOnly = await pdfToExcel(await invoice(), { text: false });
    const rows = values(readXlsx(tablesOnly.bytes)[0]!);
    expect(rows[0]).toEqual(['Producto', 'Cantidad', 'Precio']);
    expect(tablesOnly.report.textLines).toBe(0);
    const asText = await pdfToExcel(await invoice(), { numbers: false });
    expect(values(readXlsx(asText.bytes)[0]!)).toContainEqual(['Papel', '2', '$ 1.250,50', '$ 2.501,00']);
    expect(asText.report.numbers).toBe(0);
  });

  it('converts only the pages asked for', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc.addPage([400, 400]).drawText('Uno', { x: 50, y: 300, size: 12, font });
    doc.addPage([400, 400]).drawText('Dos', { x: 50, y: 300, size: 12, font });
    const { bytes, report } = await pdfToExcel(await doc.save(), { pages: '2' });
    expect(report.pages).toBe(1);
    const [sheet] = readXlsx(bytes);
    expect(sheet!.name).toBe('Página 2');
    expect(values(sheet!)).toEqual([['Dos']]);
  });

  it('reports scanned pages and still makes a workbook', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const img = await doc.embedPng(encodePng(20, 30, 1, new Uint8Array(600).fill(128)));
    doc.addPage([400, 600]).drawImage(img, { x: 0, y: 0, width: 400, height: 600 });
    const { bytes, report } = await pdfToExcel(await doc.save());
    expect(report).toMatchObject({ scannedPages: [1], emptyPages: [1], sheets: 0, tables: 0 });
    expect(readXlsx(bytes)).toHaveLength(1);
  });

  it('refuses something that is not a PDF', async () => {
    await expect(pdfToExcel(new TextEncoder().encode('hello'))).rejects.toThrow();
  });
});

describe('parseFigure', () => {
  it('reads both decimal marks, currencies, percents and negatives', () => {
    expect(parseFigure('1.234,56', ',')).toEqual({ value: 1234.56, format: '#,##0.00' });
    expect(parseFigure('1,234.56', '.')).toEqual({ value: 1234.56, format: '#,##0.00' });
    expect(parseFigure('3,5', ',')).toEqual({ value: 3.5, format: '0.0' });
    expect(parseFigure('12 %', ',')).toEqual({ value: 0.12, format: '0%' });
    expect(parseFigure('-7', '.')).toEqual({ value: -7, format: '0' });
    expect(parseFigure('7-', '.')).toEqual({ value: -7, format: '0' });
    expect(parseFigure('€ 1.000', ',')).toEqual({ value: 1000, format: '"€"#,##0' });
    expect(parseFigure('1 000,00 €', ',')).toEqual({ value: 1000, format: '#,##0.00 "€"' });
    expect(parseFigure('USD 25.00', '.')).toEqual({ value: 25, format: '"USD" 0.00' });
  });

  it('reads 1.200 as twelve hundred when no figure in the document says otherwise', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([612, 792]);
    [['Mes', 'Valor', 'Notas'], ['Enero', '1.200', 'a'], ['Febrero', '800', 'b'], ['Marzo', '1.010', 'c']].forEach((row, r) => row.forEach((t, c) => page.drawText(t, { x: 90 + c * 160, y: 700 - r * 14, size: 10, font })));
    const { bytes, report } = await pdfToExcel(await doc.save());
    expect(report).toMatchObject({ decimal: ',' });
    expect(values(readXlsx(bytes)[0]!).map((r) => r[1])).toEqual(['Valor', 1200, 800, 1010]);
  });

  it('keeps codes, dates and odd groupings as text', () => {
    expect(parseFigure('007', '.')).toBeUndefined();
    expect(parseFigure('03/01/2026', '.')).toBeUndefined();
    expect(parseFigure('2026-01-03', '.')).toBeUndefined();
    expect(parseFigure('1234567890123456', '.')).toBeUndefined();
    expect(parseFigure('12,34,5', '.')).toBeUndefined();
    expect(parseFigure('Total 12', '.')).toBeUndefined();
    expect(parseFigure('1.234,56', null)).toBeUndefined();
  });
});
