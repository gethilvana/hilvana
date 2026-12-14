/**
 * Extracts the images a PDF embeds, on the device. JPEG photos come out with their original bytes
 * (no quality loss); other images are decoded and saved as PNG, with transparency when they have a
 * soft mask. Formats pdf-lib cannot decode here (JBIG2, CCITT fax, JPEG 2000, LZW…) are read with pdf.js.
 */
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFString, PDFHexString, type PDFDocument, type PDFObject } from 'pdf-lib';
import { unzlibSync } from 'fflate';
import { components, decodeStream } from './compress.js';
import { load } from './operations.js';
import { parsePageRange } from './pages.js';
import { encodePng } from './png.js';
import { openPdfJs } from './redact.js';

export interface ExtractedImage {
  /** First page (1-based) that shows the image. An image used on several pages comes out once. */
  page: number;
  /** Order of the image on that page, 1-based. */
  index: number;
  format: 'jpg' | 'png';
  width: number;
  height: number;
  bytes: Uint8Array;
}

export interface ExtractImagesOptions {
  /** Page range; defaults to every page. */
  pages?: string;
  /** Images narrower or shorter than this many pixels are left out (lines, dots, spacers). Default 32. */
  minSize?: number;
  /**
   * Folder (URL or path, ending in "/") with pdf.js's WebAssembly decoders for JBIG2 and JPEG 2000.
   * In Node it is found in node_modules; a browser passes the site's own copy.
   */
  wasmUrl?: string;
}

const isNode = typeof process === 'object' && typeof process.versions === 'object' && !!process.versions.node;

/** Folder of pdf.js's WebAssembly decoders: the one given, or in Node the copy in node_modules. */
export async function pdfjsWasm(given?: string): Promise<string | undefined> {
  if (given || !isNode) return given;
  try {
  // A bundled server (the Claude plugin, scripts/plugin-bundle.mjs) ships its files in one folder, HILVANA_ASSETS.
    if (process.env.HILVANA_ASSETS) return `${process.env.HILVANA_ASSETS}/pdfjs/wasm/`;
    const [{ createRequire }, { dirname }] = await Promise.all([import('node:module'), import('node:path')]);
    return `${dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))}/wasm/`;
  } catch {
    return undefined;
  }
}

export interface ExtractImagesReport {
  images: ExtractedImage[];
  /** Images left out for being smaller than minSize. */
  small: number;
  /** Images that could not be decoded. */
  unreadable: number;
}

interface Found { ref: PDFRef; page: number; stream: PDFRawStream }

function filtersOf(d: PDFDict): string[] {
  const f = d.get(PDFName.of('Filter'));
  if (f instanceof PDFName) return [f.asString()];
  if (f instanceof PDFArray) return f.asArray().map((x) => (x instanceof PDFName ? x.asString() : '?'));
  return [];
}

const num = (d: PDFDict, k: string) => d.lookupMaybe(PDFName.of(k), PDFNumber)?.asNumber();

/** Image XObjects drawn by each chosen page, form XObjects included, each image once. */
function collect(doc: PDFDocument, pages: number[]): Found[] {
  const seen = new Set<string>();
  const out: Found[] = [];
  const walk = (resources: PDFDict | undefined, page: number, depth: number) => {
    const xobjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict);
    if (!xobjects || depth > 8) return;
    for (const [, raw] of xobjects.entries()) {
      if (!(raw instanceof PDFRef)) continue;
      const obj = doc.context.lookup(raw);
      if (!(obj instanceof PDFRawStream)) continue;
      const subtype = obj.dict.lookup(PDFName.of('Subtype'));
      if (subtype === PDFName.of('Form')) {
        if (seen.has(`form:${raw}`)) continue;
        seen.add(`form:${raw}`);
        walk(obj.dict.lookupMaybe(PDFName.of('Resources'), PDFDict), page, depth + 1);
      } else if (subtype === PDFName.of('Image')) {
        if (seen.has(String(raw))) continue;
        seen.add(String(raw));
        out.push({ ref: raw, page, stream: obj });
      }
    }
  };
  for (const i of pages) walk(doc.getPage(i).node.Resources(), i + 1, 0);
  return out;
}

/** 1, 2 or 4 bits per sample, unpacked to one byte per sample. */
function unpack(data: Uint8Array, w: number, h: number, samples: number, bpc: number): Uint8Array {
  if (bpc === 8) return data;
  const out = new Uint8Array(w * h * samples);
  const rowBytes = Math.ceil((w * samples * bpc) / 8);
  const max = (1 << bpc) - 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w * samples; x++) {
      const bit = x * bpc;
      const byte = data[y * rowBytes + (bit >> 3)] ?? 0;
      out[y * w * samples + x] = (byte >> (8 - bpc - (bit & 7))) & max;
    }
  }
  return out;
}

/** Bytes of a lookup table given as a string or a stream. */
function lookupBytes(doc: PDFDocument, o: PDFObject | undefined): Uint8Array | undefined {
  const v = o instanceof PDFRef ? doc.context.lookup(o) : o;
  if (v instanceof PDFHexString || v instanceof PDFString) return v.asBytes();
  if (v instanceof PDFRawStream) return decodeStream(v);
  return undefined;
}

/** Pixels (1 or 3 channels, 8 bits) from the decoded samples, or undefined for color spaces not handled here. */
function toPixels(doc: PDFDocument, d: PDFDict, samples: Uint8Array, w: number, h: number): { px: Uint8Array; ch: 1 | 3 } | undefined {
  const bpc = num(d, 'BitsPerComponent') ?? 8;
  const csRaw = d.get(PDFName.of('ColorSpace'));
  const cs = csRaw instanceof PDFRef ? doc.context.lookup(csRaw) : csRaw;
  const decode = d.lookupMaybe(PDFName.of('Decode'), PDFArray)?.asArray().map((x) => (x as PDFNumber).asNumber());
  const n = components(doc, csRaw);
  if (n === 1 || n === 3) {
    if (![1, 2, 4, 8].includes(bpc)) return undefined;
    const raw = unpack(samples, w, h, n, bpc);
    if (raw.length < w * h * n) return undefined;
    const px = new Uint8Array(w * h * n);
    const max = (1 << bpc) - 1;
    const inverted = decode && decode[0] === 1 && decode[1] === 0;
    for (let i = 0; i < px.length; i++) { const v = Math.round((raw[i]! * 255) / max); px[i] = inverted ? 255 - v : v; }
    return { px, ch: n };
  }
  if (cs === PDFName.of('DeviceCMYK') && bpc === 8 && samples.length >= w * h * 4) {
    const px = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      const [c, m, y, k] = [samples[i * 4]!, samples[i * 4 + 1]!, samples[i * 4 + 2]!, samples[i * 4 + 3]!];
      px[i * 3] = 255 - Math.min(255, c + k);
      px[i * 3 + 1] = 255 - Math.min(255, m + k);
      px[i * 3 + 2] = 255 - Math.min(255, y + k);
    }
    return { px, ch: 3 };
  }
  if (cs instanceof PDFArray && cs.lookup(0) === PDFName.of('Indexed')) {
    const base = components(doc, cs.get(1));
    const hival = (cs.lookup(2) as PDFNumber | undefined)?.asNumber() ?? 255;
    const table = lookupBytes(doc, cs.get(3));
    if (!base || !table || ![1, 2, 4, 8].includes(bpc)) return undefined;
    const idx = unpack(samples, w, h, 1, bpc);
    const px = new Uint8Array(w * h * base);
    for (let i = 0; i < w * h; i++) {
      const k = Math.min(idx[i]!, hival) * base;
      for (let c = 0; c < base; c++) px[i * base + c] = table[k + c] ?? 0;
    }
    return { px, ch: base as 1 | 3 };
  }
  return undefined;
}

/** The soft mask's alpha values, when it is a plain 8-bit gray image of the same size. */
function alphaOf(doc: PDFDocument, d: PDFDict, w: number, h: number): Uint8Array | undefined {
  const sm = d.get(PDFName.of('SMask'));
  const s = sm instanceof PDFRef ? doc.context.lookup(sm) : undefined;
  if (!(s instanceof PDFRawStream)) return undefined;
  if (num(s.dict, 'Width') !== w || num(s.dict, 'Height') !== h) return undefined;
  const bpc = num(s.dict, 'BitsPerComponent') ?? 8;
  const data = decodeStream(s);
  if (!data) return undefined;
  const a = unpack(data, w, h, 1, bpc);
  if (a.length < w * h) return undefined;
  if (bpc === 8) return a;
  const max = (1 << bpc) - 1;
  return a.map((v) => Math.round((v * 255) / max));
}

function withAlpha(px: Uint8Array, ch: 1 | 3, alpha: Uint8Array | undefined, w: number, h: number): { data: Uint8Array; ch: 1 | 2 | 3 | 4 } {
  if (!alpha) return { data: px, ch };
  const out = new Uint8Array(w * h * (ch + 1));
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < ch; c++) out[i * (ch + 1) + c] = px[i * ch + c]!;
    out[i * (ch + 1) + ch] = alpha[i]!;
  }
  return { data: out, ch: (ch + 1) as 2 | 4 };
}

/** One image, decoded here, or undefined when pdf.js has to read it. */
function extractOne(doc: PDFDocument, f: Found): Omit<ExtractedImage, 'page' | 'index'> | undefined {
  const d = f.stream.dict;
  const w = num(d, 'Width') ?? 0, h = num(d, 'Height') ?? 0;
  const fl = filtersOf(d);
  const alpha = alphaOf(doc, d, w, h);
  const jpegLast = fl[fl.length - 1] === '/DCTDecode' && (fl.length === 1 || (fl.length === 2 && fl[0] === '/FlateDecode'));
  if (jpegLast) {
    let bytes: Uint8Array;
    try { bytes = fl.length === 2 ? unzlibSync(f.stream.contents) : f.stream.contents; } catch { return undefined; }
    const n = components(doc, d.get(PDFName.of('ColorSpace')));
    // A plain gray or RGB JPEG is saved as it is. CMYK ones (Adobe stores them inverted), masked ones and
    // ones with a /Decode array are left to pdf.js, which applies all of that.
    if ((n === 1 || n === 3) && !alpha && !d.has(PDFName.of('Decode'))) return { format: 'jpg', width: w, height: h, bytes };
    return undefined;
  }
  if (fl.length > 1 || (fl.length === 1 && fl[0] !== '/FlateDecode')) return undefined;
  const samples = decodeStream(f.stream);
  if (!samples) return undefined;
  const pix = toPixels(doc, d, samples, w, h);
  if (!pix) return undefined;
  const out = withAlpha(pix.px, pix.ch, alpha, w, h);
  return { format: 'png', width: w, height: h, bytes: encodePng(w, h, out.ch, out.data) };
}

/**
 * Images pdf.js decoded for one page, as RGB(A) pixels. Used only for images this module cannot decode,
 * matched to them by page and size.
 */
type Decoded = { ref?: string; width: number; height: number; data: Uint8Array; ch: 1 | 3 | 4 };
async function pdfjsImages(bytes: Uint8Array, pageNumber: number, wasmUrl: string | undefined): Promise<{ decoded: Decoded[]; failed: number }> {
  const pdfjs = await openPdfJs();
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, useSystemFonts: false, isOffscreenCanvasSupported: false, ...(wasmUrl ? { wasmUrl } : {}) } as never);
  const out: Decoded[] = [];
  let failed = 0;
  try {
    const doc = await task.promise;
    const page = await doc.getPage(pageNumber);
    const OPS = pdfjs.OPS as Record<string, number>;
    const ol = await page.getOperatorList({ annotationMode: (pdfjs as unknown as { AnnotationMode: { DISABLE: number } }).AnnotationMode.DISABLE });
    const ids = new Set<string>();
    ol.fnArray.forEach((fn, i) => { if (fn === OPS.paintImageXObject || fn === OPS.paintImageXObjectRepeat) ids.add(String((ol.argsArray[i] as unknown[])[0])); });
    for (const id of ids) {
      let img: { width: number; height: number; kind?: number; data?: Uint8Array | Uint8ClampedArray; ref?: string } | undefined;
      // pdf.js decodes images after it returns the operator list: wait for each one (up to 30 s).
      const objs = (id.startsWith('g_') ? page.commonObjs : page.objs) as unknown as { get(id: string, cb: (o: unknown) => void): void };
      img = await new Promise<typeof img>((resolve) => {
        const timer = setTimeout(() => resolve(undefined), 30_000);
        try { objs.get(id, (o) => { clearTimeout(timer); resolve(o as typeof img); }); } catch { clearTimeout(timer); resolve(undefined); }
      });
      if (!img?.data) { failed++; continue; }
      const { width, height, kind, data, ref } = img;
      if (kind === 1) { // 1 bit per pixel, packed rows; a set bit is white
        const rowBytes = (width + 7) >> 3;
        const px = new Uint8Array(width * height);
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) px[y * width + x] = (data[y * rowBytes + (x >> 3)]! >> (7 - (x & 7))) & 1 ? 255 : 0;
        out.push({ ref, width, height, data: px, ch: 1 });
      } else out.push({ ref, width, height, data: new Uint8Array(data), ch: kind === 3 ? 4 : 3 });
    }
  } catch {
    // Nothing more can be read from this page.
  } finally {
    await task.destroy();
  }
  return { decoded: out, failed };
}

/** Extracts the embedded images of a PDF. See the module comment. */
export async function extractImages(bytes: Uint8Array, opts: ExtractImagesOptions = {}): Promise<ExtractImagesReport> {
  const doc = await load(bytes);
  const pages = parsePageRange(opts.pages ?? 'all', doc.getPageCount());
  const min = opts.minSize ?? 32;
  const report: ExtractImagesReport = { images: [], small: 0, unreadable: 0 };
  const pending = new Map<number, { w: number; h: number; slot: number; ref: string }[]>();
  const results: (ExtractedImage | undefined)[] = [];
  const perPage = new Map<number, number>();
  for (const f of collect(doc, pages)) {
    const d = f.stream.dict;
    if (d.get(PDFName.of('ImageMask'))) continue; // a stencil (a shape filled with a color), not a picture
    const w = num(d, 'Width') ?? 0, h = num(d, 'Height') ?? 0;
    if (w < min || h < min) { report.small++; continue; }
    const index = (perPage.get(f.page) ?? 0) + 1;
    perPage.set(f.page, index);
    const got = extractOne(doc, f);
    if (got) results.push({ page: f.page, index, ...got });
    else {
      // Filled in below by pdf.js, matched by the object it names ("12R").
      results.push({ page: f.page, index, format: 'png', width: w, height: h, bytes: new Uint8Array() });
      pending.set(f.page, [...(pending.get(f.page) ?? []), { w, h, slot: results.length - 1, ref: `${f.ref.objectNumber}R${f.ref.generationNumber || ''}` }]);
    }
  }
  const wasm = pending.size ? await pdfjsWasm(opts.wasmUrl) : undefined;
  for (const [page, wanted] of pending) {
    const { decoded, failed } = await pdfjsImages(bytes, page, wasm);
    // Images the page declares but never draws (masks, leftovers) are not missing: only the ones pdf.js
    // tried to draw and could not decode count as unreadable.
    for (const want of wanted) {
      // pdf.js names the object it decoded ("12R"); size is the fallback when it does not.
      let k = decoded.findIndex((x) => x.ref === want.ref);
      if (k < 0) k = decoded.findIndex((x) => !x.ref && x.width === want.w && x.height === want.h);
      if (k < 0) { results[want.slot] = undefined; continue; }
      const img = decoded.splice(k, 1)[0]!;
      results[want.slot]!.bytes = encodePng(img.width, img.height, img.ch, img.data);
    }
    report.unreadable += Math.min(failed, wanted.length);
  }
  report.images = results.filter((r): r is ExtractedImage => !!r && r.bytes.length > 0);
  // Number images per page again, now that undrawn ones are gone.
  const count = new Map<number, number>();
  for (const img of report.images) { img.index = (count.get(img.page) ?? 0) + 1; count.set(img.page, img.index); }
  return report;
}
