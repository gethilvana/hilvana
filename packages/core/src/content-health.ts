/**
 * Pages that come out blank because their drawing instructions are gone. A rewrite keeps the page
 * and copies any stream that is still there (a reader shows what it can of a damaged one). A page
 * that points at a content object the file no longer has has nothing to copy, so it comes out blank:
 * the same pages Repair PDF reports. Structural only: page numbers, never the text.
 */
import { PDFArray, PDFDocument, PDFName, PDFRawStream, PDFRef, type PDFObject } from 'pdf-lib';

/** 1-based page numbers whose content is declared but no longer in the file. */
export async function unreadableContentPages(bytes: Uint8Array): Promise<number[]> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  } catch {
    return [];
  }
  const bad: number[] = [];
  doc.getPages().forEach((page, index) => {
    if (contentMissing(doc, page.node.get(PDFName.of('Contents')))) bad.push(index + 1);
  });
  return bad;
}

/**
 * True when the page names content that does not resolve to a stream. A page with no Contents entry
 * is blank on purpose. A stream that is still there, even if part of it is damaged, is not: copying
 * it keeps whatever a reader can show.
 */
function contentMissing(doc: PDFDocument, entry: PDFObject | undefined): boolean {
  if (entry === undefined) return false;
  const resolved = entry instanceof PDFRef ? doc.context.lookup(entry) : entry;
  if (resolved === undefined) return true;
  const pieces = resolved instanceof PDFArray ? resolved.asArray() : [resolved];
  if (!pieces.length) return true;
  for (const piece of pieces) {
    const obj = piece instanceof PDFRef ? doc.context.lookup(piece) : piece;
    if (!(obj instanceof PDFRawStream)) return true;
  }
  return false;
}
