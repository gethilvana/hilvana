/**
 * A small Excel (.xlsx) writer: sheets of text and number cells, bold, wrapped text, number formats,
 * merged cells and column widths. Enough for what PDF → Excel rebuilds (toexcel.ts), written by hand
 * on fflate like the Word writer, so the browser worker carries no extra library.
 *
 * Text is always written as text (shared strings), never as a formula: a cell that reads "=SUM(A1)"
 * in the PDF stays those characters in the workbook.
 */
import { zipSync, strToU8 } from 'fflate';

export interface XlsxCell {
  /** Text, or a number when the PDF showed a figure. */
  value: string | number;
  bold?: boolean;
  /** Excel number format for numbers, e.g. "#,##0.00" or "0%". */
  format?: string;
  align?: 'left' | 'center' | 'right';
}

export interface XlsxMerge { row: number; col: number; rows: number; cols: number }

export interface XlsxSheet {
  name: string;
  /** Rows of cells, 0-based; undefined leaves a cell empty. */
  rows: (XlsxCell | undefined)[][];
  merges?: XlsxMerge[];
  /** Column widths in characters; computed from the content when left out. */
  widths?: number[];
}

export interface XlsxWorkbook { sheets: XlsxSheet[]; title?: string }

/** XML 1.0 allows tab, newline and carriage return among control characters; the rest, and lone surrogates, would break the file. */
function clean(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) { out += s[i]! + s[i + 1]!; i++; }
      continue;
    }
    if ((c >= 0xdc00 && c <= 0xdfff) || c === 0xfffe || c === 0xffff || (c < 0x20 && c !== 9 && c !== 10 && c !== 13)) continue;
    out += s[i];
  }
  return out;
}
const esc = (s: string) => clean(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Column letters: 0 → A, 25 → Z, 26 → AA. */
export function columnName(index: number): string {
  let n = index + 1, out = '';
  while (n > 0) { const r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); }
  return out;
}

const ref = (row: number, col: number) => `${columnName(col)}${row + 1}`;

/** Excel's limits: 31 characters, none of []:*?/\, not empty, not "History", unique ignoring case. */
export function sheetNames(wanted: string[]): string[] {
  const taken = new Set<string>();
  return wanted.map((w, i) => {
    let base = w.replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 31) || `Sheet${i + 1}`;
    if (base.toLowerCase() === 'history') base = `${base} 1`;
    let name = base, k = 2;
    while (taken.has(name.toLowerCase())) { const tail = ` (${k++})`; name = base.slice(0, 31 - tail.length) + tail; }
    taken.add(name.toLowerCase());
    return name;
  });
}

const MAX_TEXT = 32_767;

/** Formats every spreadsheet app already knows by number (ECMA-376, 18.8.30). */
const BUILTIN_FORMATS: Record<string, number> = { '0': 1, '0.00': 2, '#,##0': 3, '#,##0.00': 4, '0%': 9, '0.00%': 10 };

export function buildXlsx(book: XlsxWorkbook): Uint8Array {
  const sheets = book.sheets.length ? book.sheets : [{ name: 'Sheet1', rows: [] }];
  const names = sheetNames(sheets.map((s) => s.name));

  // Shared strings and the styles in use (font × number format × alignment × wrap).
  const strings: string[] = [];
  const stringIndex = new Map<string, number>();
  const formats: string[] = [];
  const styles: { bold: boolean; fmt: number; align?: string; wrap: boolean }[] = [{ bold: false, fmt: 0, wrap: false }];
  const styleIndex = new Map<string, number>([['0|0||0', 0]]);
  const styleOf = (c: XlsxCell, wrap: boolean) => {
    let fmt = 0;
    if (typeof c.value === 'number' && c.format) {
      const builtin = BUILTIN_FORMATS[c.format];
      const at = formats.indexOf(c.format);
      fmt = builtin ?? 164 + (at >= 0 ? at : formats.push(c.format) - 1);
    }
    const key = `${c.bold ? 1 : 0}|${fmt}|${c.align ?? ''}|${wrap ? 1 : 0}`;
    let i = styleIndex.get(key);
    if (i === undefined) { i = styles.push({ bold: !!c.bold, fmt, align: c.align, wrap }) - 1; styleIndex.set(key, i); }
    return i;
  };

  const files: Record<string, Uint8Array> = {};
  sheets.forEach((sheet, si) => {
    const rowsXml: string[] = [];
    const width: number[] = [];
    sheet.rows.forEach((row, r) => {
      const cells: string[] = [];
      row.forEach((c, col) => {
        if (!c || c.value === '') return;
        if (typeof c.value === 'number') {
          if (!Number.isFinite(c.value)) return;
          width[col] = Math.max(width[col] ?? 0, String(c.value).length + 2);
          cells.push(`<c r="${ref(r, col)}" s="${styleOf(c, false)}"><v>${c.value}</v></c>`);
          return;
        }
        const text = clean(String(c.value)).slice(0, MAX_TEXT);
        const wrap = text.includes('\n');
        let idx = stringIndex.get(text);
        if (idx === undefined) { idx = strings.push(text) - 1; stringIndex.set(text, idx); }
        const longest = Math.max(...text.split('\n').map((l) => l.length));
        width[col] = Math.max(width[col] ?? 0, longest + 1);
        const s = styleOf(c, wrap);
        cells.push(`<c r="${ref(r, col)}"${s ? ` s="${s}"` : ''} t="s"><v>${idx}</v></c>`);
      });
      if (cells.length) rowsXml.push(`<row r="${r + 1}">${cells.join('')}</row>`);
    });
    const widths = sheet.widths ?? width;
    const cols = widths.map((w, i) => (w ? `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, Math.max(8, w)).toFixed(1)}" customWidth="1"/>` : '')).join('');
    const merges = (sheet.merges ?? []).filter((m) => m.rows > 1 || m.cols > 1);
    files[`xl/worksheets/sheet${si + 1}.xml`] = strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
      + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + (cols ? `<cols>${cols}</cols>` : '')
      + `<sheetData>${rowsXml.join('')}</sheetData>`
      + (merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${ref(m.row, m.col)}:${ref(m.row + m.rows - 1, m.col + m.cols - 1)}"/>`).join('')}</mergeCells>` : '')
      + '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>'
      + '</worksheet>');
  });

  files['xl/sharedStrings.xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">`
    + strings.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')
    + '</sst>');

  files['xl/styles.xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + (formats.length ? `<numFmts count="${formats.length}">${formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join('')}</numFmts>` : '')
    + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>'
    + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="${styles.length}">${styles.map((s) => {
      const attrs = `numFmtId="${s.fmt}" fontId="${s.bold ? 1 : 0}" fillId="0" borderId="0" xfId="0"${s.fmt ? ' applyNumberFormat="1"' : ''}${s.bold ? ' applyFont="1"' : ''}`;
      const align = s.align || s.wrap ? `<alignment${s.align ? ` horizontal="${s.align}"` : ''}${s.wrap ? ' wrapText="1" vertical="top"' : ''}/>` : '';
      return align ? `<xf ${attrs} applyAlignment="1">${align}</xf>` : `<xf ${attrs}/>`;
    }).join('')}</cellXfs>`
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + '</styleSheet>');

  files['xl/workbook.xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + `<sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>`
    + '</workbook>');
  files['xl/_rels/workbook.xml.rels'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
    + `<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
    + `<Relationship Id="rId${names.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`
    + '</Relationships>');
  files['_rels/.rels'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
    + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
    + '</Relationships>');
  files['docProps/core.xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">'
    + (book.title ? `<dc:title>${esc(book.title)}</dc:title>` : '')
    + '<dc:creator>Hilvana</dc:creator></cp:coreProperties>');
  files['[Content_Types].xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
    + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
    + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
    + '</Types>');
  return zipSync(files, { level: 6 });
}
