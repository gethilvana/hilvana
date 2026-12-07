/**
 * Hyperlinks in Word → PDF (QA report of 6 December 2026, HIL-03): the text came out, the link did not,
 * and nothing said so.
 */
import { describe, expect, it } from 'vitest';
import { Document, ExternalHyperlink, InternalHyperlink, Packer, Paragraph, TextRun } from 'docx';
import { strToU8, zipSync } from 'fflate';
import { wordToPdf } from '@hilvana/office';

/** Each link as a reader sees it: its address, and the text under its rectangle. */
async function links(pdf: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: pdf.slice(), isEvalSupported: false }).promise;
  const out: { page: number; url?: string; text: string }[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const words = (await page.getTextContent()).items.flatMap((t) => ('str' in t && t.str.trim() ? [{ str: t.str, x: t.transform[4] as number, y: t.transform[5] as number, w: t.width }] : []));
    for (const a of await page.getAnnotations()) {
      if (a.subtype !== 'Link') continue;
      const [x1, y1, x2, y2] = a.rect as number[];
      // Text fragments whose baseline sits inside the rectangle and that lie within it. pdf.js joins a line
      // into one fragment until the font changes, so the tests set link text in bold to tell it apart.
      const under = words.filter((w) => w.y >= y1! - 0.5 && w.y <= y2! && w.x >= x1! - 1 && w.x + w.w <= x2! + 1);
      out.push({ page: i, url: a.url, text: under.map((w) => w.str).join(' ').trim() });
    }
  }
  return out;
}

const docx = async (children: Paragraph[]) => new Uint8Array(await Packer.toBuffer(new Document({ sections: [{ children }] })));

function minimal(body: string, rels = ''): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}</w:body></w:document>`),
  });
}

describe('Word hyperlinks', () => {
  it('a web link stays clickable, over exactly its text', async () => {
    const res = await wordToPdf(await docx([
      new Paragraph({ children: [new TextRun('Hipervínculo: '), new ExternalHyperlink({ link: 'https://example.com/hilvana-qa', children: [new TextRun({ text: 'Visitar sitio QA', bold: true })] }), new TextRun(' y nada más.')] }),
      new Paragraph({ children: [new ExternalHyperlink({ link: 'mailto:hola@example.com', children: [new TextRun('Escríbenos')] })] }),
    ]));
    expect(res.warnings).toEqual([]);
    expect(await links(res.pdf)).toEqual([
      { page: 1, url: 'https://example.com/hilvana-qa', text: 'Visitar sitio QA' },
      { page: 1, url: 'mailto:hola@example.com', text: 'Escríbenos' },
    ]);
  });

  it('a link wrapped over two lines gets an area on each line', async () => {
    const long = 'enlace muy largo que ocupa más de una línea de texto en una página de tamaño carta normal y corriente con márgenes';
    const res = await wordToPdf(await docx([new Paragraph({ children: [new ExternalHyperlink({ link: 'https://example.com/largo', children: [new TextRun(long)] })] })]));
    const found = await links(res.pdf);
    expect(found.length).toBe(2);
    expect(found.every((l) => l.url === 'https://example.com/largo')).toBe(true);
    expect(found.map((l) => l.text).join(' ')).toBe(long);
  });

  it('a simple HYPERLINK field (w:fldSimple) is a link too', async () => {
    const body = '<w:p><w:fldSimple w:instr=" HYPERLINK &quot;https://example.com/field-simple&quot; "><w:r><w:rPr><w:b/></w:rPr><w:t>Sitio simple</w:t></w:r></w:fldSimple><w:r><w:t xml:space="preserve"> y texto</w:t></w:r></w:p>';
    const res = await wordToPdf(minimal(body));
    expect(res.warnings).toEqual([]);
    expect(await links(res.pdf)).toEqual([{ page: 1, url: 'https://example.com/field-simple', text: 'Sitio simple' }]);
  });

  it('addresses with parentheses and non-Latin characters keep the PDF valid', async () => {
    const url = 'https://ar.wikipedia.org/wiki/اللغة_(عربية)';
    const rel = `<Relationship Id="l1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${url}" TargetMode="External"/>`;
    const res = await wordToPdf(minimal('<w:p><w:hyperlink r:id="l1"><w:r><w:rPr><w:b/></w:rPr><w:t>Wikipedia</w:t></w:r></w:hyperlink></w:p>', rel));
    const found = await links(res.pdf);
    expect(found).toHaveLength(1);
    expect(decodeURIComponent(found[0]!.url!)).toBe(url);
  });

  it('a HYPERLINK field is a link too', async () => {
    const body = '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> HYPERLINK "https://example.com/campo" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>Campo</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t xml:space="preserve"> fuera</w:t></w:r></w:p>';
    const res = await wordToPdf(minimal(body));
    expect(await links(res.pdf)).toEqual([{ page: 1, url: 'https://example.com/campo', text: 'Campo' }]);
  });

  it('links that cannot be kept stay as text and say so', async () => {
    // A link to a bookmark the document does not have.
    const internal = await wordToPdf(await docx([
      new Paragraph({ children: [new InternalHyperlink({ anchor: 'no-existe', children: [new TextRun('Ir al final')] })] }),
    ]));
    expect(await links(internal.pdf)).toEqual([]);
    expect(internal.warnings).toContain('INTERNAL_LINKS_SKIPPED');

    const rel = '<Relationship Id="l1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="file:///C:/secreto.txt" TargetMode="External"/>';
    const file = await wordToPdf(minimal('<w:p><w:hyperlink r:id="l1"><w:r><w:t>Archivo</w:t></w:r></w:hyperlink></w:p>', rel));
    expect(await links(file.pdf)).toEqual([]);
    expect(file.warnings).toContain('LINK_SCHEME_SKIPPED');
  });
});
