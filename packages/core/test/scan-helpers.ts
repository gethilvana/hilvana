/** Synthetic scans drawn pixel by pixel, for the blank-page and deskew tests. */
import { PDFDocument } from 'pdf-lib';
import { encodePng } from '../src/index.js';

export const W = 850, H = 1100; // a letter page at 100 dpi

/** Repeatable noise. */
function noise(seed: number) {
  return () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
}

export interface Draw {
  /** Lines of text, as dark word boxes. */
  lines?: number;
  /** Gray of the text: 30 is ink, 200 the faint show-through of the back of the sheet. */
  ink?: number;
  /** Slant of the whole page, in degrees (positive: lines go down to the right). */
  degrees?: number;
  /** Scanner grain, and black specks of dust. */
  grain?: number;
  specks?: number;
  /** One short word in the middle of the page; a page number in the bottom margin. */
  word?: boolean;
  pageNumber?: boolean;
}

/** A gray scan of a page: paper at 245, text as word boxes 22 px high every 50 px. */
export function scan(d: Draw): Uint8Array {
  const r = noise(7);
  const px = new Uint8Array(W * H).fill(245);
  const boxes: [number, number, number, number][] = [];
  for (let l = 0; l < (d.lines ?? 0); l++) {
    let x = 0.12 * W;
    const y = 0.1 * H + l * 50;
    while (x < 0.85 * W) { const w = 30 + r() * 120; boxes.push([x, y, x + w, y + 22]); x += w + 18; }
  }
  if (d.word) boxes.push([W * 0.45, H * 0.4, W * 0.55, H * 0.4 + 25]);
  if (d.pageNumber) boxes.push([W * 0.48, H * 0.965, W * 0.52, H * 0.98]);
  const a = ((d.degrees ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // Where this pixel was on the straight page.
      const ux = c * (x - W / 2) + s * (y - H / 2) + W / 2, uy = -s * (x - W / 2) + c * (y - H / 2) + H / 2;
      let v = 245;
      for (const b of boxes) if (ux >= b[0] && ux < b[2] && uy >= b[1] && uy < b[3]) { v = d.ink ?? 30; break; }
      if (d.grain) v += (r() - 0.5) * d.grain;
      px[y * W + x] = Math.max(0, Math.min(255, Math.round(v)));
    }
  }
  for (let k = 0; k < (d.specks ?? 0); k++) px[Math.floor(r() * H) * W + Math.floor(r() * W)] = 20;
  return px;
}

/** A PDF with one scan per page, each filling a letter page, as scanners save them. */
export async function scannedPdf(pages: Uint8Array[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (const px of pages) {
    const img = await doc.embedPng(encodePng(W, H, 1, px));
    doc.addPage([612, 792]).drawImage(img, { x: 0, y: 0, width: 612, height: 792 });
  }
  return doc.save();
}
