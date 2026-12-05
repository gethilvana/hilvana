/** PDF → Word: paragraphs, headings, lists, tables (ruled and not), pictures, colors and scanned pages. */
import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { encodePng, fontOf, pdfToWord } from '@hilvana/core';

const LOREM = 'The quick brown fox jumps over the lazy dog while the committee reviews the figures';

async function sample() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([612, 792]);
  let y = 720;
  page.drawText('Annual report', { x: 72, y, size: 22, font: bold });
  y -= 40;
  // A paragraph wrapped over three lines that reach the right margin.
  // Two lines that fill the 72–540 column, then a short one.
  expect(regular.widthOfTextAtSize(LOREM, 11)).toBeGreaterThan(400);
  for (const line of [LOREM, LOREM, 'the last line ends early.']) {
    page.drawText(line, { x: 72, y, size: 11, font: regular });
    y -= 14;
  }
  y -= 14;
  page.drawText('Highlighted in red.', { x: 72, y, size: 11, font: regular, color: rgb(0.8, 0, 0) });
  y -= 28;
  for (const item of ['First point', 'Second point']) {
    page.drawText('•', { x: 72, y, size: 11, font: regular });
    page.drawText(item, { x: 90, y, size: 11, font: regular });
    y -= 16;
  }
  y -= 20;
  // A 3×2 table with every rule drawn.
  const xs = [72, 202, 332, 462], ys = [y, y - 20, y - 40];
  for (const x of xs) page.drawLine({ start: { x, y: ys[0]! }, end: { x, y: ys[2]! }, thickness: 0.7 });
  for (const yy of ys) page.drawLine({ start: { x: xs[0]!, y: yy }, end: { x: xs[3]!, y: yy }, thickness: 0.7 });
  [['Name', 'Units', 'Price'], ['Pens', '12', '3.50']].forEach((row, r) => row.forEach((t, c) => page.drawText(t, { x: xs[c]! + 4, y: ys[r]! - 14, size: 10, font: regular })));
  y -= 80;
  // A table without rules: columns separated only by space.
  for (const row of [['Obs', 'Time', 'Group'], ['1', '10', 'A'], ['2', '14', 'B'], ['3', '9', 'A']]) {
    row.forEach((t, c) => page.drawText(t, { x: 100 + c * 80, y, size: 10, font: regular }));
    y -= 14;
  }
  // Second page: a picture.
  const p2 = doc.addPage([612, 792]);
  const img = await doc.embedPng(encodePng(40, 30, 3, new Uint8Array(40 * 30 * 3).fill(90)));
  p2.drawImage(img, { x: 72, y: 500, width: 200, height: 150 });
  p2.drawText('Caption under the picture.', { x: 72, y: 480, size: 11, font: regular });
  return doc.save();
}

function documentXml(bytes: Uint8Array) {
  const files = unzipSync(bytes);
  expect(Object.keys(files)).toEqual(expect.arrayContaining(['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml']));
  return { xml: strFromU8(files['word/document.xml']!), files };
}

const text = (xml: string) => [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');

describe('pdfToWord', () => {
  it('rebuilds headings, paragraphs, lists, tables and pictures', async () => {
    const { bytes, report } = await pdfToWord(await sample(), { title: 'Report' });
    const { xml, files } = documentXml(bytes);
    expect(report).toMatchObject({ pages: 2, headings: 1, listItems: 2, tables: 2, images: 1, scannedPages: [], unreadablePages: [] });
    expect(xml).toMatch(/<w:pStyle w:val="Heading1"\/>[\s\S]*Annual report/);
    // The wrapped lines come back as one paragraph.
    expect(text(xml)).toContain(`${LOREM} ${LOREM} the last line ends early.`);
    expect(xml).toMatch(/<w:color w:val="CC0000"\/>[\s\S]{0,200}Highlighted in red\./);
    expect(xml.match(/<w:pStyle w:val="ListParagraph"\/>/g)).toHaveLength(2);
    expect(xml.match(/<w:tbl>/g)).toHaveLength(2);
    expect(text(xml)).toMatch(/NameUnitsPrice.*Pens123\.50/);
    expect(text(xml)).toMatch(/ObsTimeGroup110A214B39A/);
    expect(xml).toContain('<w:pageBreakBefore/>');
    expect(Object.keys(files).some((f) => /^word\/media\/image1\.png$/.test(f))).toBe(true);
    expect(strFromU8(files['docProps/core.xml']!)).toContain('<dc:title>Report</dc:title>');
  });

  it('converts only the pages asked for', async () => {
    const { report, bytes } = await pdfToWord(await sample(), { pages: '2' });
    expect(report).toMatchObject({ pages: 1, tables: 0, images: 1 });
    expect(text(documentXml(bytes).xml)).toBe('Caption under the picture.');
  });

  it('reports pages that are only a picture as scanned', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const img = await doc.embedPng(encodePng(20, 30, 1, new Uint8Array(600).fill(128)));
    doc.addPage([400, 600]).drawImage(img, { x: 0, y: 0, width: 400, height: 600 });
    const { report } = await pdfToWord(await doc.save());
    expect(report.scannedPages).toEqual([1]);
  });

  it('refuses something that is not a PDF', async () => {
    await expect(pdfToWord(new TextEncoder().encode('hello'))).rejects.toThrow();
  });
});

describe('fontOf', () => {
  it('maps embedded fonts to the names Word knows, with weight and slant', () => {
    expect(fontOf('ABCDEF+Carlito-Bold')).toEqual({ family: 'Calibri', bold: true, italic: false });
    expect(fontOf('Arimo-Italic')).toEqual({ family: 'Arial', bold: false, italic: true });
    expect(fontOf('Helvetica-BoldOblique')).toMatchObject({ family: 'Arial', bold: true, italic: true });
    expect(fontOf('TimesNewRomanPSMT')).toMatchObject({ family: 'Times New Roman', bold: false });
  });
});

describe('pdfToWord, two columns', () => {
  async function twoColumns() {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    page.drawText('Informe trimestral', { x: 72, y: 720, size: 18, font: bold });
    const wrap = (text: string, width: number) => {
      const out: string[] = [];
      let line = '';
      for (const w of text.split(' ')) {
        const next = line ? `${line} ${w}` : w;
        if (font.widthOfTextAtSize(next, 10) > width) { out.push(line); line = w; } else line = next;
      }
      return line ? [...out, line] : out;
    };
    const words = (tag: string) => Array.from({ length: 60 }, (_, i) => `${tag}${i + 1}`).join(' ');
    const colW = (612 - 144 - 24) / 2;
    wrap(words('izq'), colW).forEach((t, i) => page.drawText(t, { x: 72, y: 680 - i * 13, size: 10, font }));
    wrap(words('der'), colW).forEach((t, i) => page.drawText(t, { x: 72 + colW + 24, y: 680 - i * 13, size: 10, font }));
    page.drawText('Una nota al pie que cruza las dos columnas de lado a lado', { x: 72, y: 100, size: 10, font });
    return doc.save();
  }

  it('keeps two columns as columns, read one after the other', async () => {
    const { bytes, report } = await pdfToWord(await twoColumns());
    expect(report.columns).toBe(1);
    const { xml } = documentXml(bytes);
    const all = text(xml);
    // Before: lines of both columns came out mixed, "izq1 … izq9 der1 … der9 izq10 …".
    expect(all.indexOf('izq60')).toBeLessThan(all.indexOf('der1 '));
    expect(all.indexOf('Informe trimestral')).toBeLessThan(all.indexOf('izq1 '));
    expect(all.indexOf('der60')).toBeLessThan(all.indexOf('Una nota al pie'));
    expect(xml).toMatch(/<w:cols w:num="2" w:equalWidth="0"><w:col w:w="\d+" w:space="\d+"\/><w:col w:w="\d+"\/><\/w:cols>/);
    expect(xml).toContain('<w:br w:type="column"/>');
  });

  it('does not take a list of labels and values for columns', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    ['Nombre', 'Documento', 'Ciudad', 'Teléfono', 'Correo', 'Fecha', 'Cargo'].forEach((label, i) => {
      page.drawText(`${label}:`, { x: 72, y: 700 - i * 16, size: 10, font });
      page.drawText(`Valor de ${label.toLowerCase()} para la prueba`, { x: 330, y: 700 - i * 16, size: 10, font });
    });
    const { report } = await pdfToWord(await doc.save());
    expect(report.columns).toBe(0);
  });
});
