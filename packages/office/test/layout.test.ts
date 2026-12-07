/**
 * Word → PDF layout features added in 0.29.15: footnotes and endnotes, first-page and even-page headers,
 * columns, text boxes, links to bookmarks and the outline from headings. Each was a warning before.
 */
import { describe, expect, it } from 'vitest';
import {
  Bookmark, ColumnBreak, Document, Footer, FootnoteReferenceRun, Header, HeadingLevel, InternalHyperlink, Packer,
  PageBreak, PageNumber, Paragraph, SectionType, TextRun,
} from 'docx';
import { strToU8, zipSync } from 'fflate';
import { wordToPdf } from '@hilvana/office';

const build = async (doc: Document) => new Uint8Array(await Packer.toBuffer(doc));
const p = (t: string, o: object = {}) => new Paragraph({ children: [new TextRun(t)], ...o });
const filler = (n: number) => Array.from({ length: n }, (_, i) => p(`Relleno ${i + 1}: ${'texto de relleno para ocupar la página '.repeat(4)}`));

async function open(pdf: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjs.getDocument({ data: pdf.slice(), isEvalSupported: false }).promise;
}

/** Text fragments of each page with their position. */
async function fragments(pdf: Uint8Array) {
  const doc = await open(pdf);
  const pages: { str: string; x: number; y: number }[][] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const items = (await (await doc.getPage(i)).getTextContent()).items;
    pages.push(items.flatMap((t) => ('str' in t && t.str.trim() ? [{ str: t.str, x: t.transform[4] as number, y: t.transform[5] as number }] : [])));
  }
  return pages;
}
const pageText = (frags: { str: string }[]) => frags.map((f) => f.str).join(' ').replace(/\s+/g, ' ');

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml"';
function minimal(body: string, extra: Record<string, string> = {}): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`),
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, strToU8(v)])),
  });
}

describe('Word layout features', { timeout: 60_000 }, () => {
  it('footnotes print at the bottom of the page that cites them, numbered in order', async () => {
    const res = await wordToPdf(await build(new Document({
      footnotes: { 1: { children: [p('Nota primera')] }, 2: { children: [p('Nota segunda')] } },
      sections: [{ children: [
        new Paragraph({ children: [new TextRun('Cita uno'), new FootnoteReferenceRun(1)] }),
        new Paragraph({ children: [new PageBreak()] }),
        new Paragraph({ children: [new TextRun('Cita dos'), new FootnoteReferenceRun(2)] }),
      ] }],
    })));
    expect(res.warnings).toEqual([]);
    const pages = await fragments(res.pdf);
    expect(pages.length).toBe(2);
    expect(pageText(pages[0]!)).toContain('Nota primera');
    expect(pageText(pages[0]!)).not.toContain('Nota segunda');
    expect(pageText(pages[1]!)).toContain('Nota segunda');
    // The note sits low on the page, below the text that cites it, and the mark is in the body.
    const cite = pages[0]!.find((f) => f.str.includes('Cita uno'))!;
    const note = pages[0]!.find((f) => f.str.includes('Nota primera'))!;
    expect(note.y).toBeLessThan(150);
    expect(cite.y).toBeGreaterThan(600);
    expect(pages[0]!.some((f) => f.str.trim() === '1' && f.y > 600)).toBe(true);
    expect(pages[1]!.some((f) => f.str.trim() === '2' && f.y > 600)).toBe(true);
  });

  it('a footnote too long for the space left continues at the bottom of the next page', async () => {
    const res = await wordToPdf(await build(new Document({
      footnotes: { 1: { children: filler(8) } },
      sections: [{ children: [...filler(27), new Paragraph({ children: [new TextRun('Cita al final'), new FootnoteReferenceRun(1)] })] }],
    })));
    const pages = (await fragments(res.pdf)).map(pageText);
    expect(pages.length).toBe(2);
    expect(pages[0]).toContain('Cita al final');
    // The note starts under its citation and ends on the next page (as LibreOffice and Word lay it out).
    expect((pages[0]!.match(/Relleno 1:/g) ?? []).length).toBe(2);
    expect(pages[1]).toContain('Relleno 8:');
    expect(pages[1]).not.toContain('Relleno 1:');
  });

  it('endnotes follow the last paragraph', async () => {
    const endnotes = `<?xml version="1.0"?><w:endnotes ${W}><w:endnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:endnote><w:endnote w:id="1"><w:p><w:r><w:endnoteRef/></w:r><w:r><w:t xml:space="preserve"> Nota final</w:t></w:r></w:p></w:endnote></w:endnotes>`;
    const res = await wordToPdf(minimal('<w:p><w:r><w:t>Texto</w:t></w:r><w:r><w:endnoteReference w:id="1"/></w:r></w:p><w:p><w:r><w:t>Último párrafo</w:t></w:r></w:p>', { 'word/endnotes.xml': endnotes }));
    expect(res.warnings).toEqual([]);
    const frags = (await fragments(res.pdf))[0]!;
    const last = frags.find((f) => f.str.includes('Último párrafo'))!;
    const note = frags.find((f) => f.str.includes('Nota final'))!;
    expect(note.y).toBeLessThan(last.y);
    expect(pageText(frags)).toMatch(/Texto\s*i/); // endnotes count i, ii, iii by default
  });

  it('a different first page gets its own header and footer; even pages theirs', async () => {
    const res = await wordToPdf(await build(new Document({
      evenAndOddHeaderAndFooters: true,
      sections: [{
        properties: { titlePage: true },
        headers: { first: new Header({ children: [p('CABECERA PORTADA')] }), default: new Header({ children: [p('CABECERA IMPAR')] }), even: new Header({ children: [p('CABECERA PAR')] }) },
        footers: { default: new Footer({ children: [new Paragraph({ children: [new TextRun('Pie '), new TextRun({ children: [PageNumber.CURRENT] })] })] }) },
        children: [p('Uno'), new Paragraph({ children: [new PageBreak()] }), p('Dos'), new Paragraph({ children: [new PageBreak()] }), p('Tres')],
      }],
    })));
    expect(res.warnings).toEqual([]);
    const pages = (await fragments(res.pdf)).map(pageText);
    expect(pages[0]).toContain('CABECERA PORTADA');
    expect(pages[0]).not.toContain('Pie'); // the first page sets no footer of its own
    expect(pages[1]).toContain('CABECERA PAR');
    expect(pages[2]).toContain('CABECERA IMPAR');
    expect(pages[2]).toContain('Pie 3');
  });

  it('a first page with no header of its own leaves it blank', async () => {
    const res = await wordToPdf(await build(new Document({ sections: [{
      properties: { titlePage: true },
      headers: { default: new Header({ children: [p('CABECERA')] }) },
      children: [p('Uno'), new Paragraph({ children: [new PageBreak()] }), p('Dos')],
    }] })));
    const pages = (await fragments(res.pdf)).map(pageText);
    expect(pages[0]).not.toContain('CABECERA');
    expect(pages[1]).toContain('CABECERA');
  });

  it('text flows in two columns, and a column break jumps to the next one', async () => {
    const res = await wordToPdf(await build(new Document({ sections: [{
      properties: { column: { count: 2, space: 708 } },
      children: [p('Primera columna'), new Paragraph({ children: [new ColumnBreak(), new TextRun('Segunda columna')] }), ...filler(40)],
    }] })));
    expect(res.warnings).toEqual([]);
    const pages = await fragments(res.pdf);
    const first = pages[0]!.find((f) => f.str.includes('Primera columna'))!;
    const second = pages[0]!.find((f) => f.str.includes('Segunda columna'))!;
    expect(second.x).toBeGreaterThan(300);
    expect(Math.abs(second.y - first.y)).toBeLessThan(2);
    // Lines are short (narrow columns) and the right column fills the page before the next one starts.
    expect(pages[0]!.filter((f) => f.x > 300).length).toBeGreaterThan(20);
  });

  it('text boxes keep their text, after the paragraph that anchors them', async () => {
    const box = '<w:r><w:drawing><wp:anchor><wp:extent cx="1000000" cy="500000"/><a:graphic><a:graphicData><wps:wsp><wps:txbx><w:txbxContent><w:p><w:r><w:t>Dentro del cuadro</w:t></w:r></w:p></w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>';
    const vml = '<w:r><w:pict><v:shape><v:textbox><w:txbxContent><w:p><w:r><w:t>Cuadro antiguo</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r>';
    const res = await wordToPdf(minimal(`<w:p><w:r><w:t>Ancla</w:t></w:r>${box}${vml}</w:p><w:p><w:r><w:t>Después</w:t></w:r></w:p>`));
    expect(res.warnings).toEqual(['TEXTBOX_INLINED']);
    expect(pageText((await fragments(res.pdf))[0]!)).toMatch(/Ancla.*Dentro del cuadro.*Cuadro antiguo.*Después/);
  });

  it('links to a bookmark jump to its page, and headings become the PDF outline', async () => {
    const res = await wordToPdf(await build(new Document({ sections: [{ children: [
      new Paragraph({ children: [new InternalHyperlink({ anchor: 'fin', children: [new TextRun({ text: 'Ir al final', bold: true })] })] }),
      new Paragraph({ heading: HeadingLevel.HEADING_1, text: 'Capítulo uno' }),
      new Paragraph({ heading: HeadingLevel.HEADING_2, text: 'Sección uno' }),
      new Paragraph({ children: [new PageBreak()] }),
      new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new Bookmark({ id: 'fin', children: [new TextRun('Capítulo final')] })] }),
    ] }] })));
    expect(res.warnings).toEqual([]);
    const doc = await open(res.pdf);
    const annots = await (await doc.getPage(1)).getAnnotations();
    expect(annots).toHaveLength(1);
    expect(await doc.getPageIndex(annots[0].dest[0])).toBe(1);
    const outline = await doc.getOutline();
    const shape = async (items: typeof outline): Promise<unknown[]> => Promise.all((items ?? []).map(async (i) => [i.title, (await doc.getPageIndex(i.dest[0] as never)) + 1, ...(i.items.length ? [await shape(i.items)] : [])]));
    expect(await shape(outline)).toEqual([['Capítulo uno', 1, [['Sección uno', 1]]], ['Capítulo final', 2]]);
  });

  it('positional tabs put header text at the center and the right edge', async () => {
    const res = await wordToPdf(minimal('<w:p><w:r><w:t>Izq</w:t></w:r><w:r><w:ptab w:relativeTo="margin" w:alignment="center" w:leader="none"/><w:t>Centro</w:t></w:r><w:r><w:ptab w:relativeTo="margin" w:alignment="right" w:leader="none"/><w:t>Der</w:t></w:r></w:p>'));
    const frags = (await fragments(res.pdf))[0]!;
    const x = (t: string) => frags.find((f) => f.str.includes(t))!.x;
    expect(x('Izq')).toBeLessThan(80);
    expect(x('Centro')).toBeGreaterThan(260);
    expect(x('Centro')).toBeLessThan(300);
    expect(x('Der')).toBeGreaterThan(500);
  });

  it('a section that starts "continuous" stays on the same page; one that starts on a new page does not', async () => {
    const res = await wordToPdf(await build(new Document({ sections: [
      { children: [p('Primera')] },
      { properties: { type: SectionType.CONTINUOUS }, children: [p('Misma página')] },
      { properties: { type: SectionType.NEXT_PAGE }, children: [p('Otra página')] },
    ] })));
    const pages = (await fragments(res.pdf)).map(pageText);
    expect(pages).toEqual(['Primera Misma página', 'Otra página']);
  });

  // QA, 7 December 2026 (EX-07): Greek and Cyrillic in Cambria (Caladea has neither) printed as "?",
  // and the warning listed 20 characters with no hint of how many more or which scripts.
  it('borrows Greek and Cyrillic for a font without them, and names what is still missing', async () => {
    const run = (text: string, font?: string) => new Paragraph({ children: [new TextRun({ text, font })] });
    const res = await wordToPdf(await build(new Document({ sections: [{ children: [
      run('Καλημέρα κόσμε', 'Cambria'), run('Привет, мир', 'Cambria'), run('こんにちは世界'), run('مرحبا'),
    ] }] })));
    const text = pageText((await fragments(res.pdf))[0]!);
    expect(text).toContain('Καλημέρα κόσμε');
    expect(text).toMatch(/Привет ?, мир/);
    expect(res.warnings).toContain('MISSING_GLYPHS');
    expect(res.missing).toEqual({ count: 12, scripts: ['cjk', 'arabic'] });
  });

  it('a document without headings has no outline', async () => {
    const res = await wordToPdf(await build(new Document({ sections: [{ children: [p('Solo texto')] }] })));
    expect(await (await open(res.pdf)).getOutline()).toBeNull();
  });
});
