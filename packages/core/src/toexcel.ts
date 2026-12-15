/**
 * PDF → Excel. Finds the tables a PDF draws, the same way PDF → Word does (toword.ts): rules that
 * cross make a grid and a missing rule merges cells; text set in aligned columns without rules is a
 * table too. Each table becomes rows and cells of a sheet, with its merged cells; figures become
 * numbers Excel can add up, with the decimal mark the document uses. Text outside the tables comes
 * along, one row per line, unless the caller wants the tables only.
 *
 * Everything runs on the device; nothing is sent anywhere. Scanned pages have no text to read: the
 * report lists them so the caller can suggest OCR first.
 */
import type { DocxParagraph, DocxTable } from './docx-writer.js';
import { buildLines, buildTable, findGrids, isSpace, lineRuns, readDocument, ruleless, type Item, type Line } from './toword.js';
import { buildXlsx, type XlsxCell, type XlsxMerge, type XlsxSheet } from './xlsx-writer.js';

export interface ToExcelOptions {
  /** Pages to convert: a range such as "1-3,7" or "all", or 1-based numbers; all by default. */
  pages?: string | number[];
  /** Folder (URL) with pdf.js's WebAssembly decoders, for JBIG2 and JPEG 2000 images in Node. */
  wasmUrl?: string;
  title?: string;
  /** Pages whose text was just recognized (OCR) over a scan. */
  recognizedPages?: number[];
  /**
   * "page" (default): one sheet per page. "single": every page on one sheet, one table after the
   * other; a table that repeats the header of the one before (a statement that runs over pages)
   * leaves the repeated header out.
   */
  sheets?: 'page' | 'single';
  /** Lines outside tables, one row each (default true). false keeps the tables only. */
  text?: boolean;
  /** Figures become numbers (default true). false keeps every cell as the text the PDF shows. */
  numbers?: boolean;
  /** Decimal mark: "," as in 1.234,56, "." as in 1,234.56, or "auto" (default) to work it out from the document. */
  decimal?: 'auto' | ',' | '.';
  /** Language of the sheet names. */
  lang?: 'es' | 'en';
}

export interface ToExcelReport {
  pages: number;
  sheets: number;
  tables: number;
  /** Rows written, tables and text together. */
  rows: number;
  /** Cells written as numbers. */
  numbers: number;
  /** Merged cells (a cell that spans columns or rows counts once). */
  merged: number;
  /** Lines of text outside tables that came along. */
  textLines: number;
  /** Header rows left out because they repeated the table before (single sheet only). */
  repeatedHeaders: number;
  /** The decimal mark used, or null when the document gave no clue and figures with a mark stayed text. */
  decimal: ',' | '.' | null;
  /** Pages with no text layer. OCR first makes their text readable. */
  scannedPages: number[];
  /** Pages pdf.js could not read (damaged content). */
  unreadablePages: number[];
  /** Pages with nothing to put in a sheet (scans, blank pages, or no tables when text is off). */
  emptyPages: number[];
}

/* ------------------------------------------------------------------ figures */

const CURRENCY_BEFORE = /^(US\$|COP\s?\$|MX\$|R\$|S\/\.?|[$€£¥₡₲]|COP|USD|EUR|MXN|PEN|CLP|ARS)\s?/i;
const CURRENCY_AFTER = /\s?([$€£]|COP|USD|EUR|MXN|PEN|CLP|ARS)$/i;

interface Figure { digits: string; negative: boolean; parens: boolean; percent: boolean; currency?: { symbol: string; after: boolean } }

/** The parts of something that looks like a figure ("$ (1.234,56)", "-12 %", "3,5"), or undefined. */
function figureParts(raw: string): Figure | undefined {
  let s = raw.trim().replace(/[   ]/g, ' ');
  if (!s || s.length > 40 || !/\d/.test(s)) return undefined;
  let negative = false, parens = false, percent = false;
  let currency: Figure['currency'];
  const sign = () => {
    const m = /^[-−–]\s?/.exec(s);
    if (m) { negative = !negative; s = s.slice(m[0].length); }
    else if (/^\+\s?/.test(s)) s = s.replace(/^\+\s?/, '');
  };
  sign();
  if (/^\(.*\)$/.test(s)) { negative = !negative; parens = true; s = s.slice(1, -1).trim(); }
  let m = CURRENCY_BEFORE.exec(s);
  if (m) { currency = { symbol: m[1]!, after: false }; s = s.slice(m[0].length); sign(); }
  if (/^\(.*\)$/.test(s)) { negative = !negative; parens = true; s = s.slice(1, -1).trim(); }
  if (/\s?%$/.test(s)) { percent = true; s = s.replace(/\s?%$/, ''); }
  m = CURRENCY_AFTER.exec(s);
  if (m && !currency) { currency = { symbol: m[1]!, after: true }; s = s.slice(0, -m[0].length); }
  if (/[-−]$/.test(s)) { negative = !negative; s = s.slice(0, -1); }
  if (!/^\d[\d., ']*$/.test(s) || !/\d$/.test(s) || /[., ']{2}/.test(s)) return undefined;
  return { digits: s, negative, parens, percent, currency };
}

/** Which mark a figure's digits say is the decimal one, if they say. */
function decimalVote(digits: string): ',' | '.' | undefined {
  const commas = (digits.match(/,/g) ?? []).length, dots = (digits.match(/\./g) ?? []).length;
  if (commas && dots) return digits.lastIndexOf(',') > digits.lastIndexOf('.') ? ',' : '.';
  const mark = commas ? ',' : dots ? '.' : undefined;
  if (!mark) return undefined;
  if (commas + dots > 1) return mark === ',' ? '.' : ','; // 1.234.567: the dot groups thousands
  const after = digits.length - digits.indexOf(mark) - 1;
  return after === 3 ? undefined : mark; // 1.234 could be either
}

/** The value of a figure and the Excel format that shows it the same way, or undefined for text. */
export function parseFigure(raw: string, decimal: ',' | '.' | null): { value: number; format: string } | undefined {
  const f = figureParts(raw);
  if (!f) return undefined;
  const group = decimal === ',' ? /[. ']/ : decimal === '.' ? /[, ']/ : /[ ']/;
  let int = f.digits, frac = '';
  if (decimal && int.includes(decimal)) {
    const at = int.lastIndexOf(decimal);
    frac = int.slice(at + 1);
    int = int.slice(0, at);
    if (!/^\d+$/.test(frac) || int.includes(decimal) || int === '') return undefined;
  }
  // What is left of the whole part: digits, or groups of three after the first.
  const groups = int.split(group);
  if (/[.,]/.test(groups.join(''))) return undefined;
  const seps = int.replace(/\d/g, '');
  if (groups.length > 1 && (new Set(seps).size > 1 || !/^\d{1,3}$/.test(groups[0]!) || groups.slice(1).some((g) => !/^\d{3}$/.test(g)))) return undefined;
  const whole = groups.join('');
  // Codes, not amounts: a leading zero ("007") or more digits than a number keeps exactly.
  if (whole.length > 1 && whole.startsWith('0') && groups.length === 1 && !frac) return undefined;
  if (whole.length + frac.length > 15) return undefined;
  let value = Number(`${whole}.${frac || '0'}`);
  if (!Number.isFinite(value)) return undefined;
  if (f.negative) value = -value;
  let format = (groups.length > 1 ? '#,##0' : '0') + (frac ? '.' + '0'.repeat(frac.length) : '');
  if (f.percent) { value = Number((value / 100).toPrecision(15)); format += '%'; }
  if (f.currency) format = f.currency.after ? `${format} "${f.currency.symbol}"` : `"${f.currency.symbol}"${/^[A-Z]/i.test(f.currency.symbol) ? ' ' : ''}${format}`;
  if (f.parens) format = `${format};(${format})`;
  return { value, format: format === '0' ? '0' : format };
}

/* ------------------------------------------------------------------ the page as rows */

interface Cell { text: string; bold: boolean; align?: 'left' | 'center' | 'right' }
interface Block { top: number; kind: 'table' | 'line'; rows: (Cell | undefined)[][]; merges: XlsxMerge[] }

const paragraphText = (p: DocxParagraph) => p.runs.map((r) => r.text).join('').replace(/\t/g, ' ');

function cellOf(blocks: DocxTable['rows'][number]['cells'][number]['blocks']): Cell | undefined {
  const paras = blocks.filter((b): b is DocxParagraph => b.type === 'paragraph');
  const text = paras.map(paragraphText).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  if (!text) return undefined;
  const runs = paras.flatMap((p) => p.runs).filter((r) => r.text.trim());
  const align = paras.find((p) => p.align)?.align;
  return { text, bold: runs.length > 0 && runs.every((r) => r.bold), align: align === 'center' || align === 'right' ? align : undefined };
}

/** A Word table as a grid of cells, with its merged cells. */
function tableRows(t: DocxTable): { rows: (Cell | undefined)[][]; merges: XlsxMerge[] } {
  // Where each cell starts, row by row (a cell spanning columns takes their places).
  const starts = t.rows.map((row) => { let c = 0; return row.cells.map((cell) => { const at = c; c += cell.span ?? 1; return at; }); });
  const rows: (Cell | undefined)[][] = t.rows.map(() => []);
  const merges: XlsxMerge[] = [];
  t.rows.forEach((row, r) => row.cells.forEach((cell, k) => {
    if (cell.vMerge === 'continue') return;
    const col = starts[r]![k]!;
    const cols = cell.span ?? 1;
    let down = 1;
    if (cell.vMerge === 'start') {
      while (r + down < t.rows.length) {
        const below = t.rows[r + down]!.cells.findIndex((_, j) => starts[r + down]![j] === col);
        if (below < 0 || t.rows[r + down]!.cells[below]!.vMerge !== 'continue') break;
        down++;
      }
    }
    rows[r]![col] = cellOf(cell.blocks);
    if (cols > 1 || down > 1) merges.push({ row: r, col, rows: down, cols });
  }));
  // Columns the rules made but nothing fills (a margin between two rules) are left out.
  const width = Math.max(0, ...starts.map((s, r) => (s.length ? s[s.length - 1]! + (t.rows[r]!.cells[s.length - 1]!.span ?? 1) : 0)));
  const used = Array.from({ length: width }, (_, c) => rows.some((row) => row[c]) || merges.some((m) => m.col <= c && c < m.col + m.cols && m.cols > 1));
  if (used.every(Boolean)) return { rows, merges };
  const map: number[] = [];
  let n = 0;
  used.forEach((u, c) => { map[c] = n; if (u) n++; });
  return {
    rows: rows.map((row) => { const out: (Cell | undefined)[] = []; row.forEach((cell, c) => { if (used[c]) out[map[c]!] = cell; }); return out; }),
    merges: merges.map((m) => {
      const end = m.col + m.cols;
      const cols = used.slice(m.col, end).filter(Boolean).length;
      return { ...m, col: map[m.col]!, cols: Math.max(1, cols) };
    }).filter((m) => m.rows > 1 || m.cols > 1),
  };
}

/** A line of text as cells: wide gaps (where Word would put a tab) separate them. */
function lineRow(l: Line): (Cell | undefined)[] {
  const { runs } = lineRuns(l, l.left);
  const bold = runs.length > 0 && runs.every((r) => r.bold || !r.text.trim());
  return runs.map((r) => r.text).join('').split('\t').map((t) => t.replace(/\s+/g, ' ').trim()).map((text) => (text ? { text, bold } : undefined));
}

const rowKey = (row: (Cell | undefined)[]) => row.map((c) => c?.text.toLowerCase() ?? '').join('\u0001');

export async function pdfToExcel(bytes: Uint8Array, opts: ToExcelOptions = {}): Promise<{ bytes: Uint8Array; report: ToExcelReport }> {
  const { pages, numbers, unreadable, bodySize, margins } = await readDocument(bytes, opts);
  const lang = opts.lang ?? 'es';
  const withText = opts.text !== false;
  const report: ToExcelReport = { pages: pages.length, sheets: 0, tables: 0, rows: 0, numbers: 0, merged: 0, textLines: 0, repeatedHeaders: 0, decimal: null, scannedPages: [], unreadablePages: unreadable, emptyPages: [] };

  // Each page as blocks (tables and lines) in reading order.
  const perPage: Block[][] = pages.map((page, index) => {
    const blocks: Block[] = [];
    const used = new Set<Item>();
    for (const grid of findGrids(page.h, page.v)) {
      const t = buildTable(grid, page, bodySize, margins.left);
      // A box around a single paragraph is decoration, not a table: its text stays a line.
      if (t.table.rows.length * t.table.columns.length < 2 || (t.used.size === 0 && t.table.rows.length * t.table.columns.length < 4)) continue;
      t.used.forEach((i) => used.add(i));
      const { rows, merges } = tableRows(t.table);
      if (!rows.some((r) => r.some(Boolean))) continue;
      blocks.push({ top: grid.box.y0, kind: 'table', rows, merges });
    }
    let free = buildLines(page.items.filter((i) => !used.has(i)));
    for (const t of ruleless(free, margins.left)) {
      const { rows, merges } = tableRows(t.table);
      blocks.push({ top: t.top, kind: 'table', rows, merges });
      const gone = new Set(t.lines);
      free = free.filter((l) => !gone.has(l));
    }
    if (withText) for (const l of free) blocks.push({ top: l.top, kind: 'line', rows: [lineRow(l)], merges: [] });
    const big = page.pics.some((p) => p.w * p.h > page.width * page.height * 0.5);
    if (!page.items.some((i) => !isSpace(i.text)) && big) report.scannedPages.push(numbers[index]!);
    return blocks.sort((a, b) => a.top - b.top);
  });

  // The decimal mark: what most figures that say it use.
  const all = perPage.flat().flatMap((b) => b.rows.flat()).filter((c): c is Cell => !!c);
  let decimal: ',' | '.' | null = opts.decimal === ',' || opts.decimal === '.' ? opts.decimal : null;
  if (!decimal) {
    let comma = 0, dot = 0, groupDot = 0, groupComma = 0;
    for (const c of all) {
      const f = figureParts(c.text);
      if (!f) continue;
      const v = decimalVote(f.digits);
      if (v === ',') comma++; else if (v === '.') dot++;
      else if (/^\d{1,3}\.\d{3}$/.test(f.digits)) groupDot++;
      else if (/^\d{1,3},\d{3}$/.test(f.digits)) groupComma++;
    }
    // Only figures like 1.200 (could be either): three decimals are rare, so the mark groups thousands.
    if (!comma && !dot) [comma, dot] = [groupDot, groupComma];
    decimal = comma > dot ? ',' : dot > comma ? '.' : null;
  }
  report.decimal = decimal;
  const toNumbers = opts.numbers !== false;

  // Sheets: rows of cells from the blocks, a blank row around each table.
  const label = lang === 'es' ? 'Página' : 'Page';
  const sheets: XlsxSheet[] = [];
  let current: XlsxSheet | undefined;
  let lastTable: { key: string; cols: number; page: number } | undefined;
  let lastWasTable = false;
  const start = (name: string) => { current = { name, rows: [], merges: [] }; sheets.push(current); lastTable = undefined; lastWasTable = false; };
  if (opts.sheets === 'single') start(opts.title || (lang === 'es' ? 'Tablas' : 'Tables'));
  perPage.forEach((blocks, index) => {
    if (!blocks.length) { report.emptyPages.push(numbers[index]!); return; }
    if (opts.sheets !== 'single') start(`${label} ${numbers[index]}`);
    const sheet = current!;
    for (const b of blocks) {
      let rows = b.rows, merges = b.merges;
      if (b.kind === 'table') {
        report.tables++;
        const cols = Math.max(...rows.map((r) => r.length));
        const key = rowKey(rows[0] ?? []);
        // A statement that runs over pages repeats its header on each one: once is enough. Only the
        // first table of a page that continues the last table of an earlier page, and only a row
        // with no figures in it: a row of data is never taken for a header, even if it repeats.
        const header = (rows[0] ?? []).every((c) => !c || !parseFigure(c.text, decimal));
        if (opts.sheets === 'single' && lastTable && lastTable.page < index && lastTable.cols === cols && lastTable.key === key
          && key.replace(/\u0001/g, '') && header && !merges.some((m) => m.row === 0)) {
          rows = rows.slice(1);
          merges = merges.map((m) => ({ ...m, row: m.row - 1 }));
          report.repeatedHeaders++;
          lastTable.page = index;
        } else lastTable = { key, cols, page: index };
        if (sheet.rows.length && !(lastWasTable && rows !== b.rows)) sheet.rows.push([]);
      } else {
        if (lastWasTable) sheet.rows.push([]);
        report.textLines++;
      }
      const at = sheet.rows.length;
      for (const row of rows) sheet.rows.push(row.map((c) => {
        if (!c) return undefined;
        const fig = toNumbers ? parseFigure(c.text, decimal) : undefined;
        if (fig) { report.numbers++; return { value: fig.value, format: fig.format, bold: c.bold || undefined } satisfies XlsxCell; }
        return { value: c.text, bold: c.bold || undefined, align: c.align } satisfies XlsxCell;
      }));
      sheet.merges!.push(...merges.map((m) => ({ ...m, row: m.row + at })));
      lastWasTable = b.kind === 'table';
    }
  });
  for (const s of sheets) {
    report.rows += s.rows.filter((r) => r.some(Boolean)).length;
    report.merged += s.merges?.length ?? 0;
  }
  // A workbook needs a sheet even when nothing was found.
  const book = sheets.filter((s) => s.rows.length);
  report.sheets = book.length;
  const out = buildXlsx({ sheets: book.length ? book : [{ name: lang === 'es' ? 'Hoja1' : 'Sheet1', rows: [] }], title: opts.title });
  return { bytes: out, report };
}
