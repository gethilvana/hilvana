/**
 * Scanned documents: find blank pages (to remove them) and straighten pages scanned at a slant. Pages are
 * read with pdf.js, on the device: what they draw (visible text, vector art, images) and, for scans, the
 * decoded image itself, whatever its format (JPEG, PNG, CCITT fax, JBIG2, JPEG 2000). Nothing leaves the
 * device. Text in invisible mode (an OCR layer) is not content: a blank scan with an OCR layer is still blank.
 */
import { PDFArray, PDFName, PDFRef } from 'pdf-lib';
import { annotationRects } from './cleanup.js';
import { HilvanaError } from './errors.js';
import { pdfjsWasm } from './images.js';
import { estimateSkew, inkRatio, toGray, type GrayImage } from './ink.js';
import { emptyLinkReport, type LinkReport } from './links.js';
import { dropSignatures, load, removePages } from './operations.js';
import { parsePageRange } from './pages.js';
import { openPdfJs } from './redact.js';

type Matrix = [number, number, number, number, number, number];
const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];

/** An image covering at least this share of the page is a scan; smaller ones are pictures (content). */
const SCAN_SHARE = 0.25;
/** Scans are measured at most this many pixels on their longer side (about 150 dpi on a letter page). */
const WORK_SIDE = 1600;
/** Default most ink a blank page may carry, as a percentage of its area inside the margins. */
export const DEFAULT_MAX_INK = 0.005;

interface Scan {
  gray: GrayImage;
  /** Pixel of `gray` → page (PDF user space). */
  toPage: Matrix;
  /** Resolution of `gray` on the page. */
  dpi: number;
}

/** What one page draws. */
interface PageMarks {
  page: number;
  /** pdf.js could not read the page. */
  failed: boolean;
  /** Visible characters (not spaces, not invisible OCR text). */
  glyphs: number;
  /** Vector drawing: paths, shadings, stencils, and fills over the whole page that are not white. */
  art: number;
  /** Images smaller than a scan: pictures, logos, signatures. */
  pictures: number;
  scans: Scan[];
  /** Scans pdf.js could not decode. */
  undecoded: number;
}

const isWhite = (rgb: [number, number, number] | undefined) => !!rgb && rgb.every((v) => v >= 240);

function rgbOf(args: unknown[]): [number, number, number] | undefined {
  const a = args[0];
  if (typeof a === 'string' && /^#[0-9a-f]{6}$/i.test(a)) return [0, 2, 4].map((k) => parseInt(a.slice(1 + k, 3 + k), 16)) as [number, number, number];
  const v = (args.length >= 3 ? args : a && typeof a === 'object' && 'length' in a ? Array.from(a as ArrayLike<number>) : []) as number[];
  if (v.length < 3 || v.slice(0, 3).some((x) => typeof x !== 'number')) return undefined;
  const scale = v.slice(0, 3).some((x) => x > 1) ? 1 : 255;
  return [v[0]! * scale, v[1]! * scale, v[2]! * scale];
}

/**
 * Reads the pages in `targets` (1-based) one at a time and hands each to `visit`: decoded scans are let
 * go after each page, so a long scanned book does not fill the memory.
 */
async function eachPage(bytes: Uint8Array, targets: number[], wasmUrl: string | undefined, visit: (m: PageMarks) => void): Promise<void> {
  const pdfjs = await openPdfJs();
  const wasm = await pdfjsWasm(wasmUrl);
  // Plain pixel arrays (no ImageBitmap, no ImageDecoder), the same in a browser, a Worker and Node.
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, useSystemFonts: false, isOffscreenCanvasSupported: false, isImageDecoderSupported: false, ...(wasm ? { wasmUrl: wasm } : {}) } as never);
  let doc: Awaited<typeof task.promise> | undefined;
  try {
    doc = await task.promise;
  } catch {
    // pdf-lib opened it and pdf.js cannot: nothing on it can be measured.
  }
  try {
    const OPS = pdfjs.OPS as Record<string, number>;
    const showOps = new Set([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]);
    const maskOps = new Set([OPS.paintImageMaskXObject, OPS.paintImageMaskXObjectGroup, OPS.paintImageMaskXObjectRepeat, OPS.paintSolidColorImageMask, OPS.shadingFill]);
    for (const n of targets) {
      const marks: PageMarks = { page: n, failed: false, glyphs: 0, art: 0, pictures: 0, scans: [], undecoded: 0 };
      if (!doc) { marks.failed = true; visit(marks); continue; }
      try {
        const page = await doc.getPage(n);
        const [vx0, vy0, vx1, vy1] = page.view as number[];
        const pageW = vx1! - vx0!, pageH = vy1! - vy0!;
        const ol = await page.getOperatorList({ annotationMode: (pdfjs as unknown as { AnnotationMode: { DISABLE: number } }).AnnotationMode.DISABLE });
        let state = { ctm: [1, 0, 0, 1, 0, 0] as Matrix, mode: 0, fill: [0, 0, 0] as [number, number, number] | undefined };
        const stack: (typeof state)[] = [];
        const wanted: { id: string; ctm: Matrix }[] = [];
        const image = (ctm: Matrix, id: string | undefined) => {
          const share = Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]) / (pageW * pageH);
          if (share < SCAN_SHARE || !id) marks.pictures++;
          else wanted.push({ id, ctm });
        };
        for (let i = 0; i < ol.fnArray.length; i++) {
          const fn = ol.fnArray[i]!;
          const args = (ol.argsArray[i] ?? []) as unknown[];
          if (fn === OPS.save) stack.push({ ...state });
          else if (fn === OPS.restore) state = stack.pop() ?? state;
          else if (fn === OPS.transform) state.ctm = mul(Array.from(args as number[]).slice(0, 6) as Matrix, state.ctm);
          else if (fn === OPS.paintFormXObjectBegin) {
            stack.push({ ...state });
            const m = args[0] as ArrayLike<number> | null;
            if (m) state.ctm = mul(Array.from(m).slice(0, 6) as Matrix, state.ctm);
          } else if (fn === OPS.paintFormXObjectEnd) state = stack.pop() ?? state;
          else if (fn === OPS.setTextRenderingMode) state.mode = Number(args[0]) || 0;
          else if (fn === OPS.setFillRGBColor) state.fill = rgbOf(args);
          else if (fn === OPS.setFillGray) { const g = Number(args[0]); state.fill = Number.isFinite(g) ? [g * 255, g * 255, g * 255] : undefined; }
          else if (fn === OPS.setFillColor || fn === OPS.setFillColorN || fn === OPS.setFillCMYKColor) state.fill = undefined; // patterns and other spaces: not known to be white
          else if (showOps.has(fn)) {
            if (state.mode === 3 || state.mode === 7) continue; // invisible: an OCR layer
            const glyphs = (fn === OPS.nextLineSetSpacingShowText ? args[2] : args[0]) as unknown[] | undefined;
            for (const g of glyphs ?? []) if (g && typeof g === 'object' && !(g as { isSpace?: boolean }).isSpace) marks.glyphs++;
          } else if (fn === OPS.constructPath) {
            const paint = Number(args[0]);
            const mm = args[2] as ArrayLike<number> | null;
            if (paint === OPS.endPath || !mm || !Number.isFinite(mm[0]) || mm[0]! > mm[2]!) continue; // clips draw nothing
            // A white fill over the whole page is the paper, not content.
            if ((paint === OPS.fill || paint === OPS.eoFill) && isWhite(state.fill)) {
              const c = state.ctm;
              const w = Math.abs(mm[2]! - mm[0]!) * Math.hypot(c[0], c[1]), h = Math.abs(mm[3]! - mm[1]!) * Math.hypot(c[2], c[3]);
              if (w * h >= pageW * pageH * 0.5) continue;
            }
            marks.art++;
          } else if (fn === OPS.paintImageXObject || fn === OPS.paintImageXObjectRepeat) image(state.ctm, typeof args[0] === 'string' ? args[0] : undefined);
          else if (fn === OPS.paintInlineImageXObject || fn === OPS.paintInlineImageXObjectGroup) marks.pictures++;
          else if (maskOps.has(fn)) marks.art++;
        }
        for (const w of wanted) {
          // pdf.js decodes images after it returns the operator list: wait for each one (up to 30 s).
          const objs = (w.id.startsWith('g_') ? page.commonObjs : page.objs) as unknown as { get(id: string, cb: (o: unknown) => void): void };
          const img = await new Promise<{ width: number; height: number; kind?: number; data?: Uint8Array | Uint8ClampedArray } | undefined>((resolve) => {
            const timer = setTimeout(() => resolve(undefined), 30_000);
            try { objs.get(w.id, (o) => { clearTimeout(timer); resolve(o as never); }); } catch { clearTimeout(timer); resolve(undefined); }
          });
          if (!img?.data || !img.width || !img.height) { marks.undecoded++; continue; }
          let px: ArrayLike<number> = img.data;
          let ch: 1 | 3 | 4 = img.kind === 3 ? 4 : 3;
          if (img.kind === 1) { // 1 bit per pixel, packed rows; a set bit is white
            const rowBytes = (img.width + 7) >> 3;
            const bits = new Uint8Array(img.width * img.height);
            for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) bits[y * img.width + x] = (img.data[y * rowBytes + (x >> 3)]! >> (7 - (x & 7))) & 1 ? 255 : 0;
            px = bits;
            ch = 1;
          }
          const gray = toGray(px, img.width, img.height, ch, WORK_SIDE);
          // Pixel (x, y) → unit square (x / W, 1 - y / H) → page.
          const toPage = mul([1 / gray.width, 0, 0, -1 / gray.height, 0, 1], w.ctm);
          const inches = Math.hypot(w.ctm[0], w.ctm[1]) / 72;
          marks.scans.push({ gray, toPage, dpi: inches > 0 ? gray.width / inches : 150 });
        }
        page.cleanup();
      } catch {
        marks.failed = true;
      }
      visit(marks);
    }
  } finally {
    await task.destroy();
  }
}

// ---------------------------------------------------------------- blank pages

export interface BlankPagesOptions {
  /** Page range to look at; defaults to every page. */
  pages?: string;
  /**
   * Most ink a scanned page may carry and still count as blank, as a percentage of its area inside the
   * margins (dust and faint show-through from the back of the sheet are not ink). Default 0.005.
   */
  maxInk?: number;
  /** Folder with pdf.js's decoders for JBIG2 and JPEG 2000 scans (see extractImages). */
  wasmUrl?: string;
}

export interface BlankPage {
  page: number;
  /** 'empty': draws nothing at all. 'scan': a scan with (almost) no ink. */
  kind: 'empty' | 'scan';
  /** Ink on a scan, as a percentage of its area (0 for empty pages). */
  ink: number;
}

export interface BlankPagesReport {
  /** Blank pages (1-based), in order. */
  blank: BlankPage[];
  /** Pages that could not be measured (damaged, or a scan pdf.js cannot decode): never counted as blank. */
  unmeasured: number[];
  /** Pages looked at. */
  checked: number;
}

/**
 * Finds the blank pages of a document: pages that draw nothing (no visible text, drawing, picture or
 * annotation; a white background does not count), and scans whose ink, once dust, page edges and
 * show-through are left out, stays under `maxInk`. A scan with a few words or a page number in its body
 * is not blank; a page number in the bottom margin alone does not count as ink.
 */
export async function findBlankPages(bytes: Uint8Array, opts: BlankPagesOptions = {}): Promise<BlankPagesReport> {
  const maxInk = opts.maxInk ?? DEFAULT_MAX_INK;
  if (!Number.isFinite(maxInk) || maxInk < 0 || maxInk > 100) throw new HilvanaError('INVALID_ARGUMENT', { maxInk });
  const doc = await load(bytes);
  const targets = parsePageRange(opts.pages ?? 'all', doc.getPageCount()).map((i) => i + 1);
  const report: BlankPagesReport = { blank: [], unmeasured: [], checked: targets.length };
  await eachPage(bytes, targets, opts.wasmUrl, (m) => {
    if (m.failed) { report.unmeasured.push(m.page); return; }
    if (m.glyphs || m.art || m.pictures || annotationRects(doc, doc.getPage(m.page - 1)).length) return;
    if (m.undecoded) { report.unmeasured.push(m.page); return; }
    if (!m.scans.length) { report.blank.push({ page: m.page, kind: 'empty', ink: 0 }); return; }
    const ink = Math.max(...m.scans.map((s) => inkRatio(s.gray, { minSpeck: Math.max(4, Math.round(((0.5 / 25.4) * s.dpi) ** 2)) }))) * 100;
    if (ink <= maxInk) report.blank.push({ page: m.page, kind: 'scan', ink: Math.round(ink * 10_000) / 10_000 });
  });
  return report;
}

/**
 * Removes the blank pages findBlankPages finds. A document with none comes back as it was; one where
 * every page is blank is refused (WOULD_REMOVE_ALL_PAGES). Links and bookmarks to removed pages go, as
 * with removePages, and are counted in `lost`.
 */
export async function removeBlankPages(bytes: Uint8Array, opts: BlankPagesOptions = {}, lost: LinkReport = emptyLinkReport()): Promise<{ bytes: Uint8Array; report: BlankPagesReport }> {
  const report = await findBlankPages(bytes, opts);
  if (!report.blank.length) return { bytes, report };
  return { bytes: await removePages(bytes, report.blank.map((b) => b.page).join(','), lost), report };
}

// ---------------------------------------------------------------- straighten

export interface DeskewOptions {
  /** Page range; defaults to every page. */
  pages?: string;
  /** Largest slant corrected, in degrees (1 to 20). Default 10: pages that lean more are left as they are. */
  maxAngle?: number;
  /** Folder with pdf.js's decoders for JBIG2 and JPEG 2000 scans (see extractImages). */
  wasmUrl?: string;
}

export interface DeskewReport {
  /** Pages turned, and by how many degrees (positive: counterclockwise). */
  straightened: { page: number; degrees: number }[];
  /** Scans already straight (less than 0.1° off). */
  level: number[];
  /** Pages that are not a single scan (text, drawings or several images), or whose lines could not be found. */
  skipped: number[];
  /** Pages that could not be measured (damaged, or a scan pdf.js cannot decode). */
  unmeasured: number[];
}

/** Below this, a slant cannot be seen. */
const MIN_ANGLE = 0.1;

/**
 * Straightens pages scanned at a slant. Only pages that are one scan (an image over the page, with at
 * most an invisible OCR layer) are touched: the slant of their lines of text is measured on the image,
 * and the page's content is turned around its center to make them level. Nothing is resampled: the
 * scan keeps its pixels and quality, and an OCR layer turns with it. The corners that turn past the
 * page edge are hidden; the ones that turn in show the page's background.
 */
export async function deskew(bytes: Uint8Array, opts: DeskewOptions = {}): Promise<{ bytes: Uint8Array; report: DeskewReport }> {
  const maxAngle = opts.maxAngle ?? 10;
  if (!Number.isFinite(maxAngle) || maxAngle < 1 || maxAngle > 20) throw new HilvanaError('INVALID_ARGUMENT', { maxAngle });
  const doc = await load(bytes);
  const targets = parsePageRange(opts.pages ?? 'all', doc.getPageCount()).map((i) => i + 1);
  const report: DeskewReport = { straightened: [], level: [], skipped: [], unmeasured: [] };
  const turns: { page: number; degrees: number }[] = [];
  await eachPage(bytes, targets, opts.wasmUrl, (m) => {
    if (m.failed) { report.unmeasured.push(m.page); return; }
    if (m.glyphs || m.art || m.pictures || m.scans.length + m.undecoded !== 1) { report.skipped.push(m.page); return; }
    if (m.undecoded) { report.unmeasured.push(m.page); return; }
    const scan = m.scans[0]!;
    const skew = estimateSkew(scan.gray, maxAngle);
    if (!skew) { report.skipped.push(m.page); return; }
    // The lines' direction on the page, and how far it is from the nearest of the page's axes.
    const t = scan.toPage;
    const phi = (Math.atan2(t[1] * skew.dx + t[3] * skew.dy, t[0] * skew.dx + t[2] * skew.dy) * 180) / Math.PI;
    const off = phi - 90 * Math.round(phi / 90);
    if (Math.abs(off) < MIN_ANGLE) { report.level.push(m.page); return; }
    if (Math.abs(off) > maxAngle) { report.skipped.push(m.page); return; }
    turns.push({ page: m.page, degrees: Math.round(-off * 100) / 100 });
  });
  if (!turns.length) return { bytes, report };
  for (const { page: n, degrees } of turns) {
    const page = doc.getPage(n - 1);
    const box = page.getCropBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const a = (degrees * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    // Rotation about the center: p' = R (p − center) + center.
    const tx = cx - c * cx + s * cy, ty = cy - s * cx - c * cy;
    const r = (v: number) => Math.round(v * 1e6) / 1e6;
    const before = doc.context.register(doc.context.flateStream(`q ${r(c)} ${r(s)} ${r(-s)} ${r(c)} ${r(tx)} ${r(ty)} cm`));
    const after = doc.context.register(doc.context.flateStream('Q'));
    const existing = page.node.get(PDFName.of('Contents'));
    const resolved = existing instanceof PDFRef ? doc.context.lookup(existing) : existing;
    const list = resolved instanceof PDFArray ? resolved.asArray() : existing instanceof PDFRef ? [existing] : [];
    page.node.set(PDFName.of('Contents'), doc.context.obj([before, ...list, after]));
    report.straightened.push({ page: n, degrees });
  }
  dropSignatures(doc);
  return { bytes: await doc.save({ useObjectStreams: true }), report };
}
