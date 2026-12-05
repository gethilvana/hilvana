/**
 * Stream filter chains. ReportLab and other generators write page content as [/ASCII85Decode /FlateDecode];
 * before 0.29.4 redaction refused those PDFs ("content Hilvana cannot redact safely yet"), even plain Helvetica.
 */
import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib';
import { unzlibSync, zlibSync } from 'fflate';
import { ascii85Decode, asciiHexDecode, findText, lzwDecode, redact, runLengthDecode } from '@hilvana/core';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

function ascii85Encode(data: Uint8Array): Uint8Array {
  let out = '';
  for (let i = 0; i < data.length; i += 4) {
    const chunk = [0, 0, 0, 0];
    const n = Math.min(4, data.length - i);
    for (let k = 0; k < n; k++) chunk[k] = data[i + k]!;
    let v = ((chunk[0]! << 24) | (chunk[1]! << 16) | (chunk[2]! << 8) | chunk[3]!) >>> 0;
    if (n === 4 && v === 0) { out += 'z'; continue; }
    const digits: string[] = [];
    for (let k = 0; k < 5; k++) { digits.unshift(String.fromCharCode((v % 85) + 33)); v = Math.floor(v / 85); }
    out += digits.slice(0, n + 1).join('');
    if ((i / 4) % 16 === 15) out += '\n';
  }
  return enc(out + '~>');
}

/** A one-page PDF whose content stream is re-encoded with the given filters, as other generators write it. */
async function withFilters(kind: 'a85+flate' | 'hex'): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  page.drawText('SYNTHETIC PRIVATE 4827', { x: 72, y: 700, size: 16, font });
  page.drawText('PUBLIC QA LINE 5938', { x: 72, y: 660, size: 16, font });
  const loaded = await PDFDocument.load(await doc.save({ useObjectStreams: false }));
  const node = loaded.getPage(0).node;
  const contents = node.Contents();
  const ref = contents instanceof PDFArray ? contents.get(0) : node.get(PDFName.of('Contents'));
  const stream = loaded.context.lookup(ref) as PDFRawStream;
  const raw = unzlibSync(stream.contents);
  const bytes = kind === 'hex'
    ? enc(Array.from(raw, (b) => b.toString(16).padStart(2, '0')).join('').replace(/(.{64})/g, '$1\n') + '>')
    : ascii85Encode(zlibSync(raw));
  const filter = kind === 'hex' ? PDFName.of('ASCIIHexDecode') : loaded.context.obj([PDFName.of('ASCII85Decode'), PDFName.of('FlateDecode')]);
  const dict = stream.dict.clone(loaded.context);
  dict.set(PDFName.of('Filter'), filter);
  dict.set(PDFName.of('Length'), loaded.context.obj(bytes.length));
  loaded.context.assign(ref as never, PDFRawStream.of(dict, bytes));
  return loaded.save({ useObjectStreams: false });
}

async function text(bytes: Uint8Array): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
  const page = await (await task.promise).getPage(1);
  const out = ((await page.getTextContent()).items as { str: string }[]).map((i) => i.str).join(' ');
  await task.destroy();
  return out;
}

describe('stream filters', () => {
  it('ASCII85: groups, z and a short last group', () => {
    expect(dec(ascii85Decode(enc('9jqo^BlbD-BleB1DJ+*+F(f,q~>')))).toBe('Man is distinguished');
    expect(Array.from(ascii85Decode(enc('z~>')))).toEqual([0, 0, 0, 0]);
    expect(dec(ascii85Decode(enc('9jqo~>')))).toBe('Man');
    expect(dec(ascii85Decode(ascii85Encode(enc('any length, 23 bytes!!'))))).toBe('any length, 23 bytes!!');
  });

  it('ASCIIHex, RunLength and LZW (the PDF reference example)', () => {
    expect(dec(asciiHexDecode(enc('48 65 6C6c 6f>')))).toBe('Hello');
    expect(Array.from(asciiHexDecode(enc('7>')))).toEqual([0x70]);
    expect(Array.from(runLengthDecode(Uint8Array.from([2, 1, 2, 3, 254, 9, 128])))).toEqual([1, 2, 3, 9, 9, 9]);
    const lzw = lzwDecode(Uint8Array.from([0x80, 0x0b, 0x60, 0x50, 0x22, 0x0c, 0x0c, 0x85, 0x01]));
    expect(Array.from(lzw)).toEqual([0x2d, 0x2d, 0x2d, 0x2d, 0x2d, 0x41, 0x2d, 0x2d, 0x2d, 0x42]);
  });

  for (const kind of ['a85+flate', 'hex'] as const) {
    it(`redacts a page whose content is ${kind === 'hex' ? 'ASCIIHex' : '[/ASCII85Decode /FlateDecode] (ReportLab)'}`, async () => {
      const bytes = await withFilters(kind);
      expect(await text(bytes)).toContain('SYNTHETIC PRIVATE 4827');
      const matches = await findText(bytes, { terms: ['SYNTHETIC PRIVATE 4827'] });
      expect(matches).toHaveLength(1);
      const { bytes: out, report } = await redact(bytes, { areas: matches[0]!.areas });
      const after = await text(out);
      expect(after).not.toMatch(/SYNTHETIC|PRIVATE|4827/);
      expect(after).toContain('PUBLIC QA LINE 5938');
      expect(report.pages).toEqual([1]);
    });
  }
});
