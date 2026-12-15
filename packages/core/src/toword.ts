/**
 * PDF → Word (PRD F-08). Rebuilds an editable document from what a PDF draws:
 *
 * - text, from pdf.js, grouped into lines and lines into paragraphs, keeping font, size, bold and
 *   italic, alignment, indents and spacing; larger lines become headings and lines that start with
 *   a bullet or a number become list items;
 * - tables, from the lines and boxes drawn on the page: horizontal and vertical rules that cross
 *   make a grid, and a missing rule merges cells;
 * - pictures, where they are drawn, as inline images.
 *
 * Everything runs on the device; nothing is sent anywhere. Scanned pages have no text to rebuild:
 * they come out as a picture of the page, and the report lists them so the caller can suggest OCR.
 */
import { buildDocx, type DocxBlock, type DocxCell, type DocxImage, type DocxParagraph, type DocxRun, type DocxTable } from './docx-writer.js';
import { HilvanaError } from './errors.js';
import { parsePageRange } from './pages.js';
import { encodePng } from './png.js';
import { encodeJpeg } from './jpeg.js';
import { ensurePromiseWithResolvers, openPdfJs } from './redact.js';

export interface ToWordOptions {
  /** Pages to convert: a range such as "1-3,7" or "all", or 1-based numbers; all by default. */
  pages?: string | number[];
  /** Folder (URL) with pdf.js's WebAssembly decoders, for JBIG2 and JPEG 2000 images in Node. */
  wasmUrl?: string;
  title?: string;
  /**
   * Pages whose text was just recognized (OCR) over a scan: the recognized text becomes paragraphs and
   * the scan underneath is left out, so the text does not come twice (once editable, once as a picture).
   */
  recognizedPages?: number[];
}

export interface ToWordReport {
  pages: number;
  paragraphs: number;
  headings: number;
  listItems: number;
  tables: number;
  images: number;
  /** Stretches of text set in two columns, kept as columns so they read in order. */
  columns: number;
  /** Pages with no text layer: they come out as a picture. OCR first makes them editable. */
  scannedPages: number[];
  /** Pages pdf.js could not read (damaged content): they come out blank. */
  unreadablePages: number[];
}

/* ------------------------------------------------------------------ reading the page */

export interface Font { family: string; bold: boolean; italic: boolean }
export interface Item { text: string; x: number; y: number; w: number; size: number; font: Font; color?: string }
export interface Line { items: Item[]; left: number; right: number; baseline: number; top: number; bottom: number; size: number }
export interface Seg { x1: number; y1: number; x2: number; y2: number }
export interface Pic { x: number; y: number; w: number; h: number; data: Uint8Array; format: 'png' | 'jpeg' }
export interface PageData { width: number; height: number; items: Item[]; h: Seg[]; v: Seg[]; pics: Pic[]; fills: { x: number; y: number; w: number; h: number; color: string }[] }

/** Metric-compatible fonts that PDFs embed in place of the Office ones, and PDF base fonts. */
const FONT_NAMES: [RegExp, string][] = [
  [/^carlito/i, 'Calibri'], [/^caladea/i, 'Cambria'], [/^arimo/i, 'Arial'], [/^tinos/i, 'Times New Roman'], [/^cousine/i, 'Courier New'],
  [/^liberation ?sans/i, 'Arial'], [/^liberation ?serif/i, 'Times New Roman'], [/^liberation ?mono/i, 'Courier New'],
  [/^helvetica/i, 'Arial'], [/^arial/i, 'Arial'], [/^times/i, 'Times New Roman'], [/^courier/i, 'Courier New'],
  [/^calibri/i, 'Calibri'], [/^cambria/i, 'Cambria'], [/^georgia/i, 'Georgia'], [/^verdana/i, 'Verdana'], [/^tahoma/i, 'Tahoma'],
  [/^garamond/i, 'Garamond'], [/^segoe ?ui/i, 'Segoe UI'], [/^dejavu ?sans ?mono/i, 'DejaVu Sans Mono'], [/^dejavu ?sans/i, 'DejaVu Sans'],
  [/^dejavu ?serif/i, 'DejaVu Serif'], [/^roboto/i, 'Roboto'], [/^open ?sans/i, 'Open Sans'], [/^noto ?sans/i, 'Noto Sans'], [/^noto ?serif/i, 'Noto Serif'],
];

/** "ABCDEF+TimesNewRomanPS-BoldItalicMT" → Times New Roman, bold, italic. */
export function fontOf(raw: string | undefined, fallbackFamily?: string): Font {
  const name = (raw ?? '').replace(/^[A-Z]{6}\+/, '').replace(/-\d+$/, '');
  const bold = /bold|black|heavy|semibold|demibold|demi\b|,b\b/i.test(name);
  const italic = /italic|oblique|,i\b|-it\b/i.test(name);
  const base = name.split(/[-,]/)[0]!.replace(/(PS|MT|PSMT|Std|Pro|LT)$/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  const known = FONT_NAMES.find(([re]) => re.test(base));
  const family = known ? known[1] : base && !/^g_d\d/.test(base) && !/^[A-Z]{1,2}\d*$/.test(base) ? base : fallbackFamily === 'serif' ? 'Times New Roman' : fallbackFamily === 'monospace' ? 'Courier New' : 'Calibri';
  return { family, bold, italic };
}

type Matrix = [number, number, number, number, number, number];
const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

async function readPage(pdfjs: any, page: any): Promise<PageData> {
  const viewport = page.getViewport({ scale: 1 });
  const view = viewport.transform as Matrix;
  const ops = await page.getOperatorList();
  const content = await page.getTextContent();
  const OPS = pdfjs.OPS;

  const items: Item[] = [];
  for (const it of content.items as any[]) {
    if (typeof it.str !== 'string' || it.str === '') continue;
    const t = mul(view, it.transform as Matrix);
    const size = Math.hypot(t[2], t[3]);
    if (!(size > 0.5)) continue;
    let raw: string | undefined;
    try { raw = page.commonObjs.get(it.fontName)?.name; } catch { /* font not loaded: use the family pdf.js guessed */ }
    items.push({ text: it.str, x: t[4], y: t[5], w: it.width * (size / Math.hypot(it.transform[2], it.transform[3]) || 1), size, font: fontOf(raw, content.styles?.[it.fontName]?.fontFamily) });
  }

  // Rules, boxes and pictures, following the graphics state.
  const h: Seg[] = [], v: Seg[] = [], pics: Pic[] = [], fills: PageData['fills'] = [];
  const stack: Matrix[] = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  let fill = '000000';
  // The characters each text operator draws, with the fill color at that moment: pdf.js's text
  // content has no color, so items are matched to these in content order.
  const drawn: { ch: string; color: string }[] = [];
  const TEXT_OPS = new Set([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]);
  const fillStack: string[] = [];
  const addEdge = (a: [number, number], b: [number, number]) => {
    const dx = Math.abs(a[0] - b[0]), dy = Math.abs(a[1] - b[1]);
    if (dy < 1 && dx >= 3) h.push({ x1: Math.min(a[0], b[0]), x2: Math.max(a[0], b[0]), y1: (a[1] + b[1]) / 2, y2: (a[1] + b[1]) / 2 });
    else if (dx < 1 && dy >= 3) v.push({ y1: Math.min(a[1], b[1]), y2: Math.max(a[1], b[1]), x1: (a[0] + b[0]) / 2, x2: (a[0] + b[0]) / 2 });
  };
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i], args = ops.argsArray[i];
    if (fn === OPS.save) { stack.push(ctm); fillStack.push(fill); }
    else if (fn === OPS.restore) { ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0]; fill = fillStack.pop() ?? '000000'; }
    else if (fn === OPS.transform) ctm = mul(ctm, args as Matrix);
    else if (fn === OPS.setFillRGBColor) fill = typeof args?.[0] === 'string' ? args[0].replace('#', '') : fill;
    else if (TEXT_OPS.has(fn)) {
      const glyphs = (fn === OPS.nextLineSetSpacingShowText ? args?.[2] : args?.[0]) as any[] | undefined;
      if (Array.isArray(glyphs)) for (const g of glyphs) if (g && typeof g === 'object' && typeof g.unicode === 'string') for (const ch of g.unicode) if (!/\s/.test(ch)) drawn.push({ ch, color: fill });
    }
    else if (fn === OPS.constructPath) {
      const paint = args[0];
      const data: ArrayLike<number> | undefined = args[1]?.[0];
      if (!data || paint === OPS.endPath) continue;
      const m = mul(view, ctm);
      // Split the path into subpaths of straight points; curves make it not a rule.
      const subpaths: [number, number][][] = [];
      let cur: [number, number][] = [];
      let curved = false;
      for (let k = 0; k < data.length;) {
        const op = data[k]!;
        if (op === 0) { if (cur.length) subpaths.push(cur); cur = [apply(m, data[k + 1]!, data[k + 2]!)]; k += 3; }
        else if (op === 1) { cur.push(apply(m, data[k + 1]!, data[k + 2]!)); k += 3; }
        else if (op === 2) { curved = true; cur.push(apply(m, data[k + 5]!, data[k + 6]!)); k += 7; }
        else if (op === 3) { curved = true; cur.push(apply(m, data[k + 3]!, data[k + 4]!)); k += 5; }
        else { if (cur.length) cur.push(cur[0]!); k += 1; }
      }
      if (cur.length) subpaths.push(cur);
      if (curved) continue;
      const filled = paint === OPS.fill || paint === OPS.eoFill || paint === OPS.fillStroke || paint === OPS.eoFillStroke || paint === OPS.closeFillStroke || paint === OPS.closeEOFillStroke;
      const stroked = paint !== OPS.fill && paint !== OPS.eoFill;
      for (const sp of subpaths) {
        const xs = sp.map((p) => p[0]), ys = sp.map((p) => p[1]);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        // A filled thin box is a rule drawn as a rectangle.
        if (filled && (y1 - y0 < 2.5 || x1 - x0 < 2.5)) {
          if (y1 - y0 < 2.5 && x1 - x0 >= 3) h.push({ x1: x0, x2: x1, y1: (y0 + y1) / 2, y2: (y0 + y1) / 2 });
          else if (x1 - x0 < 2.5 && y1 - y0 >= 3) v.push({ y1: y0, y2: y1, x1: (x0 + x1) / 2, x2: (x0 + x1) / 2 });
          continue;
        }
        if (filled && !stroked && x1 - x0 > 4 && y1 - y0 > 4 && fill !== 'ffffff' && fill !== 'FFFFFF') fills.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, color: fill });
        if (stroked) for (let k = 1; k < sp.length; k++) addEdge(sp[k - 1]!, sp[k]!);
      }
    } else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageXObjectRepeat) {
      const m = mul(view, ctm);
      const corners = [apply(m, 0, 0), apply(m, 1, 0), apply(m, 0, 1), apply(m, 1, 1)];
      const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
      const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      if (box.w < 8 || box.h < 8) continue; // dots and lines drawn as images
      const img = fn === OPS.paintInlineImageXObject ? args[0] : await objectOf(page, args[0]);
      const pic = img && encodePicture(img);
      if (pic) pics.push({ ...box, ...pic });
    }
  }
  // Colors: walk the items and the drawn characters together, resyncing on a mismatch.
  let k = 0;
  for (const it of items) {
    const chars = [...it.text.replace(/\s/g, '')];
    if (!chars.length) continue;
    let at = k;
    if (drawn[at]?.ch !== chars[0]) {
      const ahead = drawn.slice(k, k + 200).findIndex((d, j) => d.ch === chars[0] && (chars.length < 2 || drawn[k + j + 1]?.ch === chars[1]));
      if (ahead < 0) continue;
      at = k + ahead;
    }
    const c = drawn[at]!.color.toLowerCase();
    if (c && c !== '000000') it.color = c.toUpperCase();
    k = at + chars.length;
  }
  return { width: viewport.width, height: viewport.height, items, h, v, pics, fills };
}

function objectOf(page: any, id: string): Promise<any> {
  const store = id.startsWith('g_') ? page.commonObjs : page.objs;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 10_000);
    const done = (v: any) => { clearTimeout(timer); resolve(v); };
    try { store.get(id, done); } catch { done(null); }
  });
}

/** pdf.js decodes pictures to pixels; photos go back to JPEG, the rest to PNG. */
function encodePicture(img: any): { data: Uint8Array; format: 'png' | 'jpeg' } | null {
  const { width, height } = img;
  const data: Uint8ClampedArray | Uint8Array | undefined = img.data;
  if (!width || !height || !data) return null;
  // Pictures this large (a 35 000 px wide mask, say) would take minutes to encode and bloat the file.
  if (width * height > 40_000_000) return null;
  const channels = data.length / (width * height);
  if (img.kind === 1 || !Number.isInteger(channels)) {
    // 1 bit per pixel, packed rows: unpack to gray.
    const rowBytes = Math.ceil(width / 8);
    if (data.length < rowBytes * height) return null;
    const gray = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) gray[y * width + x] = (data[y * rowBytes + (x >> 3)]! >> (7 - (x & 7))) & 1 ? 255 : 0;
    return { data: encodePng(width, height, 1, gray), format: 'png' };
  }
  const px = data instanceof Uint8Array ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (channels === 3 && width * height > 250_000) {
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0, j = 0; i < px.length; i += 3, j += 4) { rgba[j] = px[i]!; rgba[j + 1] = px[i + 1]!; rgba[j + 2] = px[i + 2]!; rgba[j + 3] = 255; }
    return { data: encodeJpeg(rgba, width, height, 85), format: 'jpeg' };
  }
  if (channels < 1 || channels > 4) return null;
  return { data: encodePng(width, height, channels as 1 | 2 | 3 | 4, px), format: 'png' };
}

/* ------------------------------------------------------------------ lines */

export const isSpace = (s: string) => /^\s+$/.test(s);

export function buildLines(items: Item[]): Line[] {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: Line[] = [];
  for (const it of sorted) {
    // Same line: baselines close for the text's size, and no overlap with what is already there.
    const line = lines.find((l) => Math.abs(l.baseline - it.y) < Math.min(l.size, it.size) * 0.45 && !l.items.some((o) => it.x < o.x + o.w - 1 && o.x < it.x + it.w - 1 && !isSpace(o.text) && !isSpace(it.text)));
    if (line) {
      line.items.push(it);
      line.left = Math.min(line.left, it.x);
      line.right = Math.max(line.right, it.x + it.w);
      if (!isSpace(it.text) && it.size > line.size) { line.size = it.size; line.baseline = it.y; }
    } else {
      lines.push({ items: [it], left: it.x, right: it.x + it.w, baseline: it.y, top: 0, bottom: 0, size: it.size });
    }
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x);
    // Trailing and leading spaces don't count for the line's edges.
    const solid = l.items.filter((i) => !isSpace(i.text));
    if (solid.length) { l.left = solid[0]!.x; l.right = Math.max(...solid.map((i) => i.x + i.w)); }
    l.top = l.baseline - l.size * 0.85;
    l.bottom = l.baseline + l.size * 0.25;
  }
  return lines.filter((l) => l.items.some((i) => !isSpace(i.text))).sort((a, b) => a.baseline - b.baseline || a.left - b.left);
}

/** The runs of a line: neighbors with the same look merge; gaps become spaces or tabs. */
export function lineRuns(line: Line, regionLeft: number): { runs: DocxRun[]; tabs: number[] } {
  const runs: DocxRun[] = [];
  const tabs: number[] = [];
  let prevEnd: number | undefined;
  for (const it of line.items) {
    let text = it.text;
    if (prevEnd !== undefined) {
      const gap = it.x - prevEnd;
      const last = runs[runs.length - 1]?.text ?? '';
      if (gap > it.size * 2.2) { text = '\t' + text.replace(/^\s+/, ''); tabs.push(Math.max(0, it.x - regionLeft)); }
      else if (gap > it.size * 0.18 && !/\s$/.test(last) && !/^\s/.test(text)) text = ' ' + text;
    }
    prevEnd = it.x + it.w;
    const look = { font: it.font.family, size: round1(it.size), bold: it.font.bold || undefined, italic: it.font.italic || undefined, color: it.color };
    const prev = runs[runs.length - 1];
    if (prev && prev.font === look.font && prev.size === look.size && prev.bold === look.bold && prev.italic === look.italic && prev.color === look.color) prev.text += text;
    else runs.push({ text, ...look });
  }
  if (runs.length) runs[runs.length - 1]!.text = runs[runs.length - 1]!.text.replace(/\s+$/, '');
  if (runs.length) runs[0]!.text = runs[0]!.text.replace(/^\s+/, '');
  return { runs: runs.filter((r) => r.text !== ''), tabs };
}

export const round1 = (n: number) => Math.round(n * 2) / 2;
const lineText = (l: Line) => l.items.map((i) => i.text).join('').trim();
const LIST_MARK = /^(?:[•●○■□▪▫◦‣∙·\-–—*➢➤►▶✓✔]|\(?\d{1,3}[.)]|\(?[a-zA-Z][.)]|\(?[ivxlcIVXLC]{1,5}[.)])$/;

/* ------------------------------------------------------------------ paragraphs */

interface Region { left: number; right: number }

type Placed = DocxParagraph & { top: number; bottom: number; size: number };

function paragraphs(lines: Line[], region: Region, bodySize: number): { blocks: Placed[]; headings: number; lists: number } {
  const blocks: Placed[] = [];
  let headings = 0, lists = 0;
  const width = region.right - region.left;
  type Group = { lines: Line[]; list?: { markerX: number; textX: number } };
  const groups: Group[] = [];

  const listInfo = (l: Line) => {
    const first = l.items.find((i) => !isSpace(i.text));
    if (!first) return undefined;
    const token = first.text.trim().split(/\s+/)[0]!;
    if (!LIST_MARK.test(token)) return undefined;
    // The text after the marker: the next item, or the rest of the same item.
    const rest = first.text.trim().slice(token.length);
    const next = l.items.find((i) => i.x > first.x + 0.5 && !isSpace(i.text));
    const textX = rest.trim() ? first.x + (first.w * (first.text.indexOf(rest.trim()) / Math.max(1, first.text.length))) : next ? next.x : undefined;
    if (textX === undefined || textX - first.x > bodySize * 4) return undefined;
    return { markerX: first.x, textX };
  };

  for (const l of lines) {
    const prev = groups[groups.length - 1];
    const last = prev?.lines[prev.lines.length - 1];
    const list = listInfo(l);
    let join = false;
    if (prev && last && !list) {
      const step = l.baseline - last.baseline;
      const sameSize = Math.abs(l.size - last.size) < 0.8;
      const lastBold = last.items.every((i) => i.font.bold || isSpace(i.text));
      const thisBold = l.items.every((i) => i.font.bold || isSpace(i.text));
      const lastFull = last.right > region.right - Math.max(l.size * 3, width * 0.12);
      const centeredPair = Math.abs((last.left + last.right) / 2 - (region.left + region.right) / 2) < l.size && Math.abs((l.left + l.right) / 2 - (region.left + region.right) / 2) < l.size && last.left > region.left + l.size * 2 && last.right - last.left > width * 0.6;
      const hangingContinues = prev.list ? Math.abs(l.left - prev.list.textX) < l.size * 0.8 : true;
      const indentOk = prev.lines.length === 1 ? l.left <= last.left + l.size * 0.5 : Math.abs(l.left - last.left) < l.size * 0.8;
      join = sameSize && lastBold === thisBold && step > 0 && step < l.size * 1.75 && (lastFull || centeredPair) && hangingContinues && (prev.list ? true : indentOk || centeredPair);
    }
    if (join) prev!.lines.push(l);
    else groups.push({ lines: [l], list });
  }

  let prevBottom: number | undefined;
  for (const g of groups) {
    const first = g.lines[0]!;
    const size = Math.max(...g.lines.map((l) => l.size));
    const lefts = g.lines.map((l) => l.left);
    const minLeft = Math.min(...lefts);
    const rest = g.lines.length > 1 ? Math.min(...lefts.slice(1)) : minLeft;
    const runs: DocxRun[] = [];
    const tabs: number[] = [];
    g.lines.forEach((l, i) => {
      const r = lineRuns(l, region.left);
      tabs.push(...r.tabs);
      if (i > 0 && runs.length && r.runs.length) {
        const tail = runs[runs.length - 1]!;
        // Words split with a hyphen at the end of a line join again.
        if (/[a-záéíóúñü]-$/i.test(tail.text) && /^[a-záéíóúñü]/.test(r.runs[0]!.text)) tail.text = tail.text.slice(0, -1);
        else tail.text += ' ';
      }
      for (const run of r.runs) {
        const prevRun = runs[runs.length - 1];
        if (prevRun && prevRun.font === run.font && prevRun.size === run.size && prevRun.bold === run.bold && prevRun.italic === run.italic && prevRun.color === run.color) prevRun.text += run.text;
        else runs.push(run);
      }
    });
    if (!runs.length) continue;
    const text = g.lines.map(lineText).join(' ');
    const allBold = g.lines.every((l) => l.items.every((i) => i.font.bold || isSpace(i.text)));

    // Alignment, from where the lines sit in the region.
    const center = (region.left + region.right) / 2;
    const mids = g.lines.map((l) => (l.left + l.right) / 2);
    let align: DocxParagraph['align'] = 'left';
    if (mids.every((m) => Math.abs(m - center) < size * 1.2) && minLeft > region.left + size * 2) align = 'center';
    else if (g.lines.every((l) => l.right > region.right - size * 0.8) && minLeft > region.left + width * 0.3) align = 'right';
    else if (g.lines.length > 2 && g.lines.slice(0, -1).every((l) => Math.abs(l.right - Math.max(...g.lines.map((x) => x.right))) < size * 0.6)) align = 'both';

    const p: Placed = { type: 'paragraph', runs, top: first.top, bottom: g.lines[g.lines.length - 1]!.bottom, size };
    if (align !== 'left') p.align = align;
    if (align !== 'center' && align !== 'right') {
      if (g.list) {
        p.indentLeft = Math.max(0, g.list.textX - region.left);
        p.indentFirstLine = -(g.list.textX - g.list.markerX);
        // The marker and the text are separated by a tab that lands where the text started.
        const mark = runs[0]!;
        const m = /^(\S+)\s*/.exec(mark.text);
        if (m) mark.text = `${m[1]}\t${mark.text.slice(m[0].length)}`;
        p.tabs = [p.indentLeft];
        p.style = 'ListParagraph';
        lists++;
      } else {
        const left = (g.lines.length > 1 ? rest : minLeft) - region.left;
        if (left > 2) p.indentLeft = round1(left);
        if (g.lines.length > 1 && first.left - rest > 2) p.indentFirstLine = round1(first.left - rest);
      }
    }
    if (tabs.length && !p.tabs) p.tabs = [...new Set(tabs.map(round1))].sort((a, b) => a - b);

    // Headings: clearly larger than the body, or a short bold line on its own.
    if (!g.list && g.lines.length <= 3 && text.length < 160) {
      if (size >= bodySize * 1.55) p.style = 'Heading1';
      else if (size >= bodySize * 1.25) p.style = 'Heading2';
      else if (allBold && size >= bodySize * 1.08 && g.lines.length === 1) p.style = 'Heading3';
      if (p.style?.startsWith('Heading')) {
        headings++;
        // Heading styles are bold; keep text that was not bold as it was.
        for (const r of runs) r.bold = r.bold ?? false;
      }
    }

    // Spacing between paragraphs inside a cell; on the page, spacePage() sets it with tables and pictures in view.
    if (prevBottom !== undefined) p.spaceBefore = Math.max(0, round1(first.top - prevBottom - size * 0.2));
    if (g.lines.length > 1) {
      const steps = g.lines.slice(1).map((l, i) => l.baseline - g.lines[i]!.baseline);
      const avg = steps.reduce((a, b) => a + b, 0) / steps.length;
      // Word's single spacing is about 1.17 × the font size for common fonts.
      p.lineSpacing = Math.min(3, Math.max(0.8, Math.round((avg / (size * 1.17)) * 20) / 20));
    }
    prevBottom = p.bottom;
    blocks.push(p);
  }
  return { blocks, headings, lists };
}

/* ------------------------------------------------------------------ tables */

export interface Grid { xs: number[]; ys: number[]; h: Seg[]; v: Seg[]; box: { x0: number; y0: number; x1: number; y1: number } }

function cluster(values: number[], tol: number): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[][] = [];
  for (const v of sorted) {
    const last = out[out.length - 1];
    if (last && v - last[last.length - 1]! <= tol) last.push(v);
    else out.push([v]);
  }
  return out.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}

/** Groups rules that touch into grids: each grid with at least two columns or two rows is a table. */
export function findGrids(h: Seg[], v: Seg[]): Grid[] {
  const tol = 2.5;
  const segs = [...h.map((s) => ({ s, kind: 'h' as const })), ...v.map((s) => ({ s, kind: 'v' as const }))];
  const parent = segs.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const touches = (a: Seg, b: Seg) => a.x1 - tol <= b.x2 && b.x1 - tol <= a.x2 && a.y1 - tol <= b.y2 && b.y1 - tol <= a.y2;
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) if (touches(segs[i]!.s, segs[j]!.s)) parent[find(i)] = find(j);
  const groups = new Map<number, typeof segs>();
  segs.forEach((s, i) => { const r = find(i); groups.set(r, [...(groups.get(r) ?? []), s]); });
  const grids: Grid[] = [];
  for (const g of groups.values()) {
    const gh = g.filter((x) => x.kind === 'h').map((x) => x.s), gv = g.filter((x) => x.kind === 'v').map((x) => x.s);
    if (gh.length < 2 || gv.length < 2) continue;
    const xs = cluster(gv.map((s) => s.x1), tol), ys = cluster(gh.map((s) => s.y1), tol);
    if (xs.length < 2 || ys.length < 2 || (xs.length < 3 && ys.length < 3)) continue;
    const box = { x0: Math.min(...gh.map((s) => s.x1)), x1: Math.max(...gh.map((s) => s.x2)), y0: Math.min(...gv.map((s) => s.y1)), y1: Math.max(...gv.map((s) => s.y2)) };
    if (box.x1 - box.x0 < 20 || box.y1 - box.y0 < 8) continue;
    grids.push({ xs, ys, h: gh, v: gv, box });
  }
  return grids;
}

/** Is there a rule along this stretch? Covered for at least 60 % of it. */
function ruled(segs: Seg[], vertical: boolean, at: number, from: number, to: number): boolean {
  const tol = 2.5;
  let covered = 0;
  for (const s of segs) {
    const pos = vertical ? s.x1 : s.y1;
    if (Math.abs(pos - at) > tol) continue;
    const a = vertical ? s.y1 : s.x1, b = vertical ? s.y2 : s.x2;
    covered += Math.max(0, Math.min(b, to) - Math.max(a, from));
  }
  return covered >= (to - from) * 0.6;
}

/**
 * Rows with no rule between them: when two or more columns have text on the same lines inside one
 * band, each line is its own row (figures in a statement). A cell whose text wraps keeps its band.
 */
function splitRows(grid: Grid, items: Item[]): number[] {
  const { xs, ys } = grid;
  const out: number[] = [ys[0]!];
  for (let r = 0; r < ys.length - 1; r++) {
    const y0 = ys[r]!, y1 = ys[r + 1]!;
    const band = items.filter((it) => !isSpace(it.text) && it.x + it.w / 2 > xs[0]! && it.x + it.w / 2 < xs[xs.length - 1]! && it.y - it.size * 0.3 > y0 && it.y - it.size * 0.3 < y1);
    const perColumn = xs.slice(0, -1).map((x, c) => band.filter((it) => it.x + it.w / 2 > x && it.x + it.w / 2 < xs[c + 1]!));
    const baselines = perColumn.map((col) => cluster(col.map((it) => it.y), 2));
    const shared = cluster(band.map((it) => it.y), 2).filter((b) => baselines.filter((bs) => bs.some((x) => Math.abs(x - b) < 2)).length >= 2);
    const multi = baselines.filter((bs) => bs.length >= 2).length;
    if (shared.length >= 2 && multi >= 2) {
      const size = Math.max(...band.map((it) => it.size));
      const lines = cluster(band.map((it) => it.y), 2);
      for (let k = 1; k < lines.length; k++) {
        const cut = (lines[k - 1]! + 0.3 * size + lines[k]! - 0.9 * size) / 2;
        if (cut > y0 + 1 && cut < y1 - 1) out.push(cut);
      }
    }
    out.push(y1);
  }
  return out;
}

export function buildTable(grid: Grid, page: PageData, bodySize: number, marginLeft: number): { table: DocxTable; used: Set<Item>; usedPics: Set<Pic>; paragraphs: number } {
  const xs = grid.xs;
  const ys = splitRows(grid, page.items);
  const rows = ys.length - 1, cols = xs.length - 1;
  const used = new Set<Item>();
  const usedPics = new Set<Pic>();
  let count = 0;
  // owner[r][c]: the top-left cell that covers (r, c).
  const owner: [number, number][][] = Array.from({ length: rows }, () => Array.from({ length: cols }, () => [-1, -1] as [number, number]));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (owner[r]![c]![0] !== -1) continue;
      let span = 1;
      // Cells merge only where text crosses the missing rule; an empty gap is just a borderless edge.
      const crosses = (x0: number, x1: number, y0: number, y1: number) => page.items.some((it) => !isSpace(it.text) && it.x < x1 - 1 && it.x + it.w > x0 + 1 && it.y - it.size * 0.3 > y0 && it.y - it.size * 0.3 < y1);
      while (c + span < cols && !ruled(grid.v, true, xs[c + span]!, ys[r]!, ys[r + 1]!) && crosses(xs[c + span]! - 2, xs[c + span]! + 2, ys[r]!, ys[r + 1]!)) span++;
      let down = 1;
      const original = (y: number) => grid.ys.some((g) => Math.abs(g - y) < 0.5);
      while (r + down < rows && original(ys[r + down]!) && !ruled(grid.h, false, ys[r + down]!, xs[c]!, xs[c + span]!) && crosses(xs[c]!, xs[c + span]!, ys[r + down]! - 2, ys[r + down]! + 2)) down++;
      for (let rr = r; rr < r + down; rr++) for (let cc = c; cc < c + span; cc++) owner[rr]![cc] = [r, c];
    }
  }
  const tableRows: DocxTable['rows'] = [];
  for (let r = 0; r < rows; r++) {
    const cells: DocxCell[] = [];
    for (let c = 0; c < cols;) {
      const [or, oc] = owner[r]![c]!;
      let span = 1;
      while (c + span < cols && owner[r]![c + span]![0] === or && owner[r]![c + span]![1] === oc) span++;
      let bottomRow = or;
      while (bottomRow + 1 < rows && owner[bottomRow + 1]![oc]![0] === or && owner[bottomRow + 1]![oc]![1] === oc) bottomRow++;
      const cell: DocxCell = { blocks: [], span: span > 1 ? span : undefined };
      {
        const x0 = xs[c]!, x1 = xs[c + span]!, y0 = ys[r]!, y1 = ys[r + 1]!;
        cell.borders = { top: ruled(grid.h, false, y0, x0, x1), bottom: ruled(grid.h, false, y1, x0, x1), left: ruled(grid.v, true, x0, y0, y1), right: ruled(grid.v, true, x1, y0, y1) };
      }
      if (bottomRow > or) cell.vMerge = r === or ? 'start' : 'continue';
      if (r === or) {
        const x0 = xs[oc]!, x1 = xs[c + span]!, y0 = ys[or]!, y1 = ys[bottomRow + 1]!;
        const inside = page.items.filter((it) => { const cx = it.x + it.w / 2, cy = it.y - it.size * 0.3; return cx > x0 && cx < x1 && cy > y0 && cy < y1; });
        inside.forEach((it) => used.add(it));
        const region = { left: x0 + 3, right: x1 - 3 };
        const built = paragraphs(buildLines(inside), region, bodySize);
        count += built.blocks.length;
        const pics = page.pics.filter((p) => p.x + p.w / 2 > x0 && p.x + p.w / 2 < x1 && p.y + p.h / 2 > y0 && p.y + p.h / 2 < y1);
        pics.forEach((p) => usedPics.add(p));
        const placed: { top: number; block: DocxParagraph | DocxImage }[] = [
          ...built.blocks.map(({ top, bottom: _b, size: _s, ...p }) => ({ top, block: { ...p, style: p.style?.startsWith('Heading') ? undefined : p.style } as DocxParagraph })),
          ...pics.map((p) => ({ top: p.y, block: { type: 'image' as const, data: p.data, format: p.format, width: Math.min(p.w, x1 - x0 - 6), height: p.h * (Math.min(p.w, x1 - x0 - 6) / p.w) } })),
        ].sort((a, b) => a.top - b.top);
        cell.blocks = placed.map((x) => x.block);
        const shade = page.fills.find((f) => f.x <= x0 + 2 && f.x + f.w >= x1 - 2 && f.y <= y0 + 2 && f.y + f.h >= y1 - 2);
        if (shade) cell.fill = shade.color.toUpperCase();
      }
      cells.push(cell);
      c += span;
    }
    tableRows.push({ cells, height: ys[r + 1]! - ys[r]! });
  }
  return { table: { type: 'table', columns: xs.slice(1).map((x, i) => x - xs[i]!), rows: tableRows, indentLeft: Math.max(0, xs[0]! - marginLeft) || undefined }, used, usedPics, paragraphs: count };
}

/* ------------------------------------------------------------------ the document */

/** Pieces of a line separated by gaps wider than a word space: the cells of a table without rules. */
function lineCells(l: Line): { x0: number; x1: number; items: Item[] }[] {
  const cells: { x0: number; x1: number; items: Item[] }[] = [];
  for (const it of l.items) {
    if (isSpace(it.text)) { cells[cells.length - 1]?.items.push(it); continue; }
    const last = cells[cells.length - 1];
    if (last && it.x - last.x1 < it.size * 0.6) { last.items.push(it); last.x1 = Math.max(last.x1, it.x + it.w); }
    else cells.push({ x0: it.x, x1: it.x + it.w, items: [it] });
  }
  return cells;
}

/**
 * Tables drawn without rules: runs of at least three lines that split into three or more cells,
 * whose cells line up in columns (no ink crosses a column gap).
 */
export function ruleless(lines: Line[], marginLeft: number): { table: DocxTable; top: number; bottom: number; lines: Line[] }[] {
  const out: { table: DocxTable; top: number; bottom: number; lines: Line[] }[] = [];
  const cellsOf = new Map(lines.map((l) => [l, lineCells(l)]));
  let i = 0;
  while (i < lines.length) {
    if (cellsOf.get(lines[i]!)!.length < 3) { i++; continue; }
    let j = i + 1;
    while (j < lines.length) {
      const a = lines[j - 1]!, b = lines[j]!;
      if (b.baseline - a.baseline > Math.max(a.size, b.size) * 2.6 || cellsOf.get(b)!.length < 2) break;
      j++;
    }
    const run = lines.slice(i, j);
    const wide = run.filter((l) => cellsOf.get(l)!.length >= 3).length;
    if (run.length >= 3 && wide >= 3) {
      // Columns: merge every cell's span; the gaps left over separate columns.
      const spans = run.flatMap((l) => cellsOf.get(l)!.map((c) => [c.x0, c.x1] as [number, number])).sort((a, b) => a[0] - b[0]);
      const cols: [number, number][] = [];
      for (const sp of spans) {
        const last = cols[cols.length - 1];
        if (last && sp[0] < last[1] + 1) last[1] = Math.max(last[1], sp[1]);
        else cols.push([...sp]);
      }
      // Every line must use at least a third of the columns, else this is prose with wide gaps.
      const fits = run.every((l) => cellsOf.get(l)!.length >= Math.min(3, cols.length) || cellsOf.get(l)!.length >= cols.length / 3);
      if (cols.length >= 3 && fits) {
        const bounds = cols.map((c, k) => k === 0 ? c[0] - 2 : (cols[k - 1]![1] + c[0]) / 2);
        bounds.push(cols[cols.length - 1]![1] + 2);
        // Cell padding (3.6 pt a side) comes on top of the text, so each column grows by it.
        const columns = bounds.slice(1).map((b, k) => Math.max(12, b - bounds[k]!) + 7.2);
        // Alignment per column: whichever edge varies least.
        const spread = (v: number[]) => v.length ? Math.max(...v) - Math.min(...v) : 0;
        const align = cols.map((_, k) => {
          const cs = run.flatMap((l) => cellsOf.get(l)!.filter((c) => c.x0 >= bounds[k]! && c.x1 <= bounds[k + 1]!));
          const l = spread(cs.map((c) => c.x0)), r = spread(cs.map((c) => c.x1)), m = spread(cs.map((c) => (c.x0 + c.x1) / 2));
          return r < l - 1 && r <= m ? 'right' as const : m < l - 1 ? 'center' as const : undefined;
        });
        const rows = run.map((l, r) => {
          const step = r + 1 < run.length ? run[r + 1]!.baseline - l.baseline : r > 0 ? l.baseline - run[r - 1]!.baseline : undefined;
          const cells: DocxCell[] = cols.map((_, k) => {
            const its = cellsOf.get(l)!.filter((c) => (c.x0 + c.x1) / 2 >= bounds[k]! && (c.x0 + c.x1) / 2 < bounds[k + 1]!).flatMap((c) => c.items);
            if (!its.length) return { blocks: [{ type: 'paragraph', runs: [] }], borders: { top: false, right: false, bottom: false, left: false } };
            const sub: Line = { ...l, items: its, left: its[0]!.x, right: Math.max(...its.map((x) => x.x + x.w)) };
            return { blocks: [{ type: 'paragraph', runs: lineRuns(sub, sub.left).runs.map((r) => ({ ...r, text: r.text.replace(/\t/g, ' ') })), align: align[k] }], borders: { top: false, right: false, bottom: false, left: false } };
          });
          return { cells, height: step ? round1(step) : undefined };
        });
        out.push({ table: { type: 'table', columns, rows, indentLeft: Math.max(0, bounds[0]! - 3.6 - marginLeft) || undefined, borders: false }, top: run[0]!.top, bottom: run[run.length - 1]!.bottom, lines: run });
        i = j;
        continue;
      }
    }
    i++;
  }
  return out;
}

/**
 * Two columns of text: a run of lines that a common vertical gap (the gutter) splits, with text
 * filling both sides. Lines on one side only (a paragraph's short last line) belong to the run too;
 * a line that crosses the gutter (a title over both columns) ends it. A two-column list of labels and
 * values is not columns: there the left side is short, so each side must fill most of its width.
 */
function findColumns(lines: Line[], region: Region): { lines: Line[]; gutter: [number, number] }[] {
  const width = region.right - region.left;
  if (lines.length < 6) return [];
  const cellsOf = new Map(lines.map((l) => [l, lineCells(l)]));
  // The gutter: the x in the middle half of the page that the most lines leave empty between two cells.
  let best = { x: 0, split: 0 };
  for (let x = region.left + width * 0.3; x <= region.left + width * 0.7; x += 1) {
    let split = 0;
    for (const l of lines) {
      const cs = cellsOf.get(l)!;
      const gap = cs.findIndex((c, k) => k > 0 && cs[k - 1]!.x1 < x - 4 && c.x0 > x + 4);
      if (gap > 0) split++;
    }
    if (split > best.split) best = { x, split };
  }
  if (best.split < 3) return [];
  const x = best.x;
  const crosses = (l: Line) => cellsOf.get(l)!.some((c) => c.x0 < x - 2 && c.x1 > x + 2);
  const out: { lines: Line[]; gutter: [number, number] }[] = [];
  let i = 0;
  while (i < lines.length) {
    if (crosses(lines[i]!)) { i++; continue; }
    let j = i;
    while (j < lines.length && !crosses(lines[j]!)) j++;
    const run = lines.slice(i, j);
    i = j;
    const left = run.flatMap((l) => l.items.filter((it) => !isSpace(it.text) && it.x + it.w / 2 < x));
    const right = run.flatMap((l) => l.items.filter((it) => !isSpace(it.text) && it.x + it.w / 2 >= x));
    const leftLines = run.filter((l) => l.items.some((it) => left.includes(it)));
    const rightLines = run.filter((l) => l.items.some((it) => right.includes(it)));
    if (leftLines.length < 4 || rightLines.length < 4) continue;
    const gL = Math.max(...left.map((it) => it.x + it.w)), gR = Math.min(...right.map((it) => it.x));
    if (gR - gL < 6) continue;
    // Each side's lines reach most of the way across it (the median line, so short last lines don't count).
    const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]!;
    const leftWidth = median(leftLines.map((l) => Math.max(...l.items.filter((it) => left.includes(it)).map((it) => it.x + it.w)) - region.left));
    const rightWidth = median(rightLines.map((l) => Math.max(...l.items.filter((it) => right.includes(it)).map((it) => it.x + it.w)) - gR));
    if (leftWidth < (gL - region.left) * 0.7 || rightWidth < (region.right - gR) * 0.6) continue;
    out.push({ lines: run, gutter: [gL, gR] });
  }
  return out;
}

/** A line's items on one side of x, as a line of their own. */
function side(l: Line, x: number, leftSide: boolean): Line | undefined {
  const items = l.items.filter((it) => (it.x + it.w / 2 < x) === leftSide);
  const solid = items.filter((it) => !isSpace(it.text));
  if (!solid.length) return undefined;
  return { ...l, items, left: solid[0]!.x, right: Math.max(...solid.map((it) => it.x + it.w)) };
}

/** Vertical space between blocks, measured on the page, as the page layout below does. */
function spaceOut(blocks: Placed[], top: number, bodySize: number): DocxParagraph[] {
  let prev = top;
  return blocks.map(({ top: t, bottom, size, ...p }) => {
    const out: DocxParagraph = { ...p, spaceBefore: Math.max(0, round1(t - prev - (size ?? bodySize) * 0.2)) };
    prev = Math.max(prev, bottom);
    return out;
  });
}

/** What both converters (Word and Excel) need from the document: each page read, and its usual look. */
export interface ReadDocument {
  pages: PageData[];
  /** 1-based page numbers, one per entry of pages. */
  numbers: number[];
  unreadable: number[];
  bodySize: number;
  bodyFont: string;
  margins: { left: number; right: number; top: number; bottom: number };
}

/** @internal Opens the PDF with pdf.js and reads the pages asked for; shared by PDF → Word and PDF → Excel. */
export async function readDocument(bytes: Uint8Array, opts: { pages?: string | number[]; wasmUrl?: string; recognizedPages?: number[] } = {}): Promise<ReadDocument> {
  ensurePromiseWithResolvers();
  const pdfjs = await openPdfJs();
  // maxImageSize: pictures over 40 megapixels (scanner masks of 150 MP exist) are left out instead of decoded.
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, fontExtraProperties: true, maxImageSize: 40_000_000,
    // Pictures must come back as pixels, not as browser bitmaps (which have no readable bytes).
    isOffscreenCanvasSupported: false, isImageDecoderSupported: false, ...(opts.wasmUrl ? { wasmUrl: opts.wasmUrl } : {}) });
  let doc: any;
  try {
    doc = await task.promise;
  } catch (err) {
    await task.destroy();
    if ((err as { name?: string })?.name === 'PasswordException') throw new HilvanaError('PASSWORD_REQUIRED');
    throw new HilvanaError('INVALID_PDF', { reason: String((err as Error)?.message ?? err).slice(0, 200) });
  }
  try {
    const numbers = typeof opts.pages === 'string'
      ? parsePageRange(opts.pages, doc.numPages).map((i) => i + 1)
      : (opts.pages?.length ? opts.pages : Array.from({ length: doc.numPages }, (_, i) => i + 1)).filter((n) => n >= 1 && n <= doc.numPages);
    const pages: PageData[] = [];
    const unreadable: number[] = [];
    for (const n of numbers) {
      // A damaged page comes out blank rather than losing the whole document.
      let page: any;
      try {
        page = await doc.getPage(n);
        pages.push(await readPage(pdfjs, page));
      } catch {
        unreadable.push(n);
        const [x0 = 0, y0 = 0, x1 = 612, y1 = 792] = (page?.view as number[] | undefined) ?? [];
        pages.push({ width: Math.abs(x1 - x0) || 612, height: Math.abs(y1 - y0) || 792, items: [], h: [], v: [], pics: [], fills: [] });
      } finally { page?.cleanup(); }
    }
    if (numbers.length && unreadable.length === numbers.length) throw new HilvanaError('INVALID_PDF', { reason: 'no page could be read' });

    // Recognized text measures each word on its own, a point or two apart: within 15% of the page's
    // usual size it is the same size, so lines do not break into runs or turn into headings.
    pages.forEach((p, index) => {
      if (!opts.recognizedPages?.includes(numbers[index]!) || !p.items.length) return;
      const sizes = p.items.map((i) => i.size).sort((a, b) => a - b);
      const median = sizes[Math.floor(sizes.length / 2)]!;
      for (const it of p.items) if (Math.abs(it.size - median) <= median * 0.15) it.size = median;
    });

    // The body size: the size most characters use.
    const bySize = new Map<number, number>();
    for (const p of pages) for (const it of p.items) bySize.set(round1(it.size), (bySize.get(round1(it.size)) ?? 0) + it.text.length);
    const bodySize = [...bySize.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11;
    const byFont = new Map<string, number>();
    for (const p of pages) for (const it of p.items) byFont.set(it.font.family, (byFont.get(it.font.family) ?? 0) + it.text.length);
    const bodyFont = [...byFont.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Calibri';

    // Margins: where content starts and ends across pages, within sensible bounds.
    const edges = pages.flatMap((p) => [...p.items.filter((i) => !isSpace(i.text)).map((i) => ({ l: i.x, r: i.x + i.w, t: i.y - i.size, b: i.y + i.size * 0.3, W: p.width, H: p.height })), ...p.pics.map((i) => ({ l: i.x, r: i.x + i.w, t: i.y, b: i.y + i.h, W: p.width, H: p.height }))]);
    const clamp = (v: number) => Math.min(108, Math.max(18, v));
    const margins = edges.length
      ? { left: clamp(Math.min(...edges.map((e) => e.l)) - 2), right: clamp(Math.min(...edges.map((e) => e.W - e.r)) - 2), top: clamp(Math.min(...edges.map((e) => e.t)) - 2), bottom: clamp(Math.min(...edges.map((e) => e.H - e.b)) - 2) }
      : { left: 72, right: 72, top: 72, bottom: 72 };
    return { pages, numbers, unreadable, bodySize, bodyFont, margins };
  } finally {
    await task.destroy();
  }
}

export async function pdfToWord(bytes: Uint8Array, opts: ToWordOptions = {}): Promise<{ bytes: Uint8Array; report: ToWordReport }> {
  const { pages, numbers, unreadable, bodySize, bodyFont, margins } = await readDocument(bytes, opts);
  {
    const first = pages[0] ?? { width: 612, height: 792 } as PageData;
    const report: ToWordReport = { pages: pages.length, paragraphs: 0, headings: 0, listItems: 0, tables: 0, images: 0, columns: 0, scannedPages: [], unreadablePages: unreadable };
    const blocks: DocxBlock[] = [];
    pages.forEach((page, index) => {
      const region = { left: margins.left, right: page.width - margins.right };
      const placed: { top: number; bottom?: number; size?: number; block: DocxBlock }[] = [];
      const usedItems = new Set<Item>();
      const usedPics = new Set<Pic>();
      for (const grid of findGrids(page.h, page.v)) {
        const t = buildTable(grid, page, bodySize, margins.left);
        // A box around a single paragraph is decoration, not a table: leave its text in the flow.
        if (t.table.rows.length * t.table.columns.length < 2 || (t.used.size === 0 && t.usedPics.size === 0 && t.table.rows.length * t.table.columns.length < 4)) continue;
        t.used.forEach((i) => usedItems.add(i));
        t.usedPics.forEach((p) => usedPics.add(p));
        placed.push({ top: grid.box.y0, bottom: grid.box.y1, block: t.table });
        report.tables++;
        report.paragraphs += t.paragraphs;
        report.images += t.usedPics.size;
      }
      let freeLines = buildLines(page.items.filter((i) => !usedItems.has(i)));
      for (const t of ruleless(freeLines, margins.left)) {
        placed.push({ top: t.top, bottom: t.bottom, block: t.table });
        report.tables++;
        report.paragraphs += t.lines.length;
        const gone = new Set(t.lines);
        freeLines = freeLines.filter((l) => !gone.has(l));
      }
      for (const band of findColumns(freeLines, region)) {
        const [gL, gR] = band.gutter;
        const mid = (gL + gR) / 2;
        const leftRegion = { left: region.left, right: gL };
        const rightRegion = { left: gR, right: region.right };
        const lefts = band.lines.map((l) => side(l, mid, true)).filter((l): l is Line => !!l);
        const rights = band.lines.map((l) => side(l, mid, false)).filter((l): l is Line => !!l);
        const a = paragraphs(lefts, leftRegion, bodySize), b = paragraphs(rights, rightRegion, bodySize);
        const top = Math.min(...band.lines.map((l) => l.top)), bottom = Math.max(...band.lines.map((l) => l.bottom));
        const total = region.right - region.left;
        const w1 = round1(gL - region.left), gap = round1(gR - gL);
        placed.push({ top, bottom, block: { type: 'columns', widths: [w1, round1(total - w1 - gap)], gaps: [gap], columns: [spaceOut(a.blocks, top, bodySize), spaceOut(b.blocks, top, bodySize)] } });
        report.headings += a.headings + b.headings;
        report.listItems += a.lists + b.lists;
        report.paragraphs += a.blocks.length + b.blocks.length;
        report.columns++;
        const gone = new Set(band.lines);
        freeLines = freeLines.filter((l) => !gone.has(l));
      }
      const built = paragraphs(freeLines, region, bodySize);
      report.headings += built.headings;
      report.listItems += built.lists;
      report.paragraphs += built.blocks.length;
      for (const { top, bottom, size, ...p } of built.blocks) placed.push({ top, bottom, size, block: p });
      const recognized = !!opts.recognizedPages?.includes(numbers[index]!) && page.items.some((i) => !isSpace(i.text));
      for (const pic of page.pics) {
        if (usedPics.has(pic)) continue;
        if (recognized && pic.w * pic.h > page.width * page.height * 0.5) continue;
        const maxW = region.right - region.left;
        const w = Math.min(pic.w, maxW), hgt = pic.h * (w / pic.w);
        const mid = pic.x + pic.w / 2;
        const align = Math.abs(mid - (region.left + region.right) / 2) < 12 && pic.w < maxW - 24 ? 'center' : undefined;
        placed.push({ top: pic.y, bottom: pic.y + Math.min(hgt, page.height - margins.top - margins.bottom), block: { type: 'image', data: pic.data, format: pic.format, width: w, height: Math.min(hgt, page.height - margins.top - margins.bottom), align, indentLeft: align ? undefined : Math.max(0, pic.x - region.left) || undefined } });
        report.images++;
      }
      // Scanned: no text at all, and a picture covering most of the page.
      const big = page.pics.some((p) => p.w * p.h > page.width * page.height * 0.5);
      if (!page.items.some((i) => !isSpace(i.text)) && big) report.scannedPages.push(numbers[index]!);
      placed.sort((a, b) => a.top - b.top);
      // Vertical space, measured on the page: from the top margin for the first block, then from
      // whatever came before (paragraph, table or picture).
      const spaced: typeof placed = [];
      let prevBottom = margins.top;
      for (const pl of placed) {
        const gap = pl.top - prevBottom;
        const b = pl.block;
        if (b.type === 'paragraph') b.spaceBefore = Math.max(0, round1(gap - (pl.size ?? bodySize) * 0.2));
        else if (b.type === 'image') b.spaceBefore = Math.max(0, round1(gap));
        else if (b.type === 'columns') { const f = b.columns[0]?.[0]; if (f) f.spaceBefore = Math.max(0, round1(gap)); }
        else if (gap > 3) spaced.push({ top: prevBottom, block: { type: 'paragraph', runs: [], exactLine: round1(gap) } });
        spaced.push(pl);
        prevBottom = Math.max(prevBottom, pl.bottom ?? pl.top);
      }
      placed.splice(0, placed.length, ...spaced);
      if (index > 0) {
        const head = placed[0]?.block;
        if (head) head.pageBreakBefore = true;
        else placed.push({ top: 0, block: { type: 'paragraph', runs: [], pageBreakBefore: true } });
      }
      blocks.push(...placed.map((p) => p.block));
    });

    const out = buildDocx({ page: { width: first.width, height: first.height, margins }, blocks, defaultFont: bodyFont, defaultSize: bodySize, title: opts.title });
    return { bytes: out, report };
  }
}
