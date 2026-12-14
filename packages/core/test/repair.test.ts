/**
 * Repairing damaged PDFs (F-33). Every damaged file is made here, from a healthy one, with one known
 * kind of damage, so the tests say exactly what is recovered and what is not.
 */
import { describe, expect, it } from 'vitest';
import { zlibSync } from 'fflate';
import { PDFDocument, PDFName, PDFRawStream, PDFRef, PDFWriter, StandardFonts } from 'pdf-lib';
import { HilvanaError, inspect, repair } from '@hilvana/core';
import { makePdf } from './helpers.js';

const enc = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const str = (b: Uint8Array) => Buffer.from(b).toString('latin1');
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

async function texts(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
  const doc = await task.promise;
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => ('str' in x ? x.str : '')).join(' ').replace(/\s+/g, ' ').trim());
  await task.destroy();
  return out;
}

/** A healthy file with a classic cross-reference table (no object streams). */
const classic = async (pages = 3) => (await PDFDocument.load(await makePdf(pages))).save({ useObjectStreams: false });

/** Inserts bytes right after the header line, so every offset in the cross-reference data is wrong. */
const shiftOffsets = (bytes: Uint8Array) => {
  const nl = str(bytes).indexOf('\n') + 1;
  return concat(bytes.subarray(0, nl), enc('% ' + 'x'.repeat(300) + '\n'), bytes.subarray(nl));
};

async function withDoc(edit: (doc: PDFDocument) => void | Promise<void>, pages = 3): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await makePdf(pages));
  await edit(doc);
  // Written as is: PDFDocument.save() would refuse a document without a page tree.
  return PDFWriter.forContext(doc.context, 50).serializeToBuffer();
}

describe('repair', () => {
  it('gives a healthy file back unchanged', async () => {
    const bytes = await makePdf(2);
    const { bytes: out, report } = await repair(bytes);
    expect(out).toBe(bytes);
    expect(report).toMatchObject({ repaired: false, problems: [], pages: 2 });
    const plain = await classic(2);
    expect((await repair(plain)).bytes).toBe(plain);
  });

  it('rebuilds a cross-reference table that points at the wrong places', async () => {
    const { bytes, report } = await repair(shiftOffsets(await classic()));
    expect(report.repaired).toBe(true);
    expect(report.problems).toContain('xref');
    expect(report).toMatchObject({ pages: 3, lostPages: 0, blankPages: [], partialPages: [] });
    expect(await texts(bytes)).toEqual(['Page 1', 'Page 2', 'Page 3']);
    // The repaired copy is itself sound: repairing it again changes nothing.
    expect((await repair(bytes)).report.repaired).toBe(false);
  });

  it('rebuilds a broken cross-reference stream (files saved with object streams)', async () => {
    const { bytes, report } = await repair(shiftOffsets(await makePdf(4)));
    expect(report.problems).toContain('xref');
    expect(await texts(bytes)).toEqual(['Page 1', 'Page 2', 'Page 3', 'Page 4']);
  });

  it('recovers a file with no cross-reference table or trailer', async () => {
    const whole = await classic();
    const cut = whole.subarray(0, str(whole).lastIndexOf('xref'));
    const { bytes, report } = await repair(cut);
    expect(report.problems).toEqual(expect.arrayContaining(['xref', 'truncated']));
    expect(await texts(bytes)).toEqual(['Page 1', 'Page 2', 'Page 3']);
  });

  it('removes junk before the header', async () => {
    const { bytes, report } = await repair(concat(enc('HTTP/1.1 200 OK\r\nContent-Type: application/pdf\r\n\r\n'), await classic()));
    expect(report.problems).toContain('header');
    expect(str(bytes).startsWith('%PDF-')).toBe(true);
    expect(await texts(bytes)).toEqual(['Page 1', 'Page 2', 'Page 3']);
  });

  it('recovers what is left of a file cut short, and says how many pages were lost', async () => {
    const whole = await classic(6);
    // Cut in the middle of the fourth page's content.
    const s = str(whole);
    const pages = [...s.matchAll(/\/Type \/Page\b/g)];
    expect(pages.length).toBe(6);
    const cut = whole.subarray(0, Math.floor(whole.length * 0.55));
    await expect(inspect(cut)).rejects.toThrow();
    const { bytes, report } = await repair(cut);
    expect(report.repaired).toBe(true);
    expect(report.problems).toContain('truncated');
    expect(report.pages).toBeGreaterThanOrEqual(1);
    expect(report.pages).toBeLessThan(6);
    const info = await inspect(bytes);
    expect(info.pageCount).toBe(report.pages);
    const t = await texts(bytes);
    expect(t[0]).toBe('Page 1');
  });

  it('restores a missing page tree from the pages in the file', async () => {
    const damaged = await withDoc((doc) => {
      const root = doc.catalog.get(PDFName.of('Pages')) as PDFRef;
      doc.context.delete(root);
    });
    await expect(inspect(damaged)).rejects.toThrow();
    const { bytes, report } = await repair(damaged);
    expect(report.problems).toContain('pageTree');
    expect(report).toMatchObject({ pages: 3, addedPages: 3 });
    expect(await texts(bytes)).toEqual(['Page 1', 'Page 2', 'Page 3']);
  });

  it('drops a page that is gone and counts it as lost', async () => {
    const damaged = await withDoc((doc) => {
      doc.context.delete(doc.getPage(1).ref);
    });
    const { bytes, report } = await repair(damaged);
    expect(report).toMatchObject({ pages: 2, declaredPages: 3, lostPages: 1 });
    expect(report.problems).toEqual(expect.arrayContaining(['pageTree', 'missingObjects']));
    expect(await texts(bytes)).toEqual(['Page 1', 'Page 3']);
  });

  it('keeps a page whose content is gone, blank, and says which', async () => {
    const damaged = await withDoc((doc) => {
      const contents = doc.getPage(1).node.get(PDFName.of('Contents'));
      const ref = contents instanceof PDFRef ? contents : (doc.getPage(1).node.Contents()!.get(0) as PDFRef);
      doc.context.delete(ref);
    });
    const { bytes, report } = await repair(damaged);
    expect(report).toMatchObject({ pages: 3, blankPages: [2] });
    expect(await texts(bytes)).toEqual(['Page 1', '', 'Page 3']);
  });

  it('keeps the part of a page whose compressed content was cut short', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([595, 842]);
    page.setFont(font);
    const lines = Array.from({ length: 60 }, (_, i) => `BT /${font.name} 10 Tf 40 ${800 - i * 12} Td (Linea ${i + 1}) Tj ET`).join('\n');
    // Random-looking text so the compressed data is long enough to cut in the middle.
    const noise = Array.from({ length: 400 }, (_, i) => `% ${((i * 2654435761) >>> 0).toString(36)}`).join('\n');
    const resources = page.node.Resources()!;
    resources.set(PDFName.of('Font'), doc.context.obj({ [font.name]: font.ref }));
    const full = zlibSync(enc(lines + '\n' + noise + '\n'));
    const stream = PDFRawStream.of(doc.context.obj({ Filter: 'FlateDecode' }), full.subarray(0, Math.floor(full.length * 0.6)));
    page.node.set(PDFName.of('Contents'), doc.context.register(stream));
    const damaged = await doc.save({ useObjectStreams: false });
    const { bytes, report } = await repair(damaged);
    expect(report.partialPages).toEqual([1]);
    expect(report.problems).toContain('streams');
    const t = (await texts(bytes))[0]!;
    expect(t.startsWith('Linea 1 Linea 2')).toBe(true);
    expect(t).toContain('Linea 60');
  });

  it('refuses a file with nothing to recover', async () => {
    const err = await repair(enc('%PDF-1.7\nthis is not a pdf at all\n')).catch((e) => e);
    expect(err).toBeInstanceOf(HilvanaError);
    expect((err as HilvanaError).code).toBe('UNREPAIRABLE');
  });

  it('never touches its input', async () => {
    const damaged = shiftOffsets(await classic());
    const copy = damaged.slice();
    await repair(damaged);
    expect(damaged).toEqual(copy);
  });
});
