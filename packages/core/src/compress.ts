import {
  PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream,
  type PDFObject,
} from 'pdf-lib';
import { unzlibSync, zlibSync } from 'fflate';
import jpeg from 'jpeg-js';
import { dropSignatures, load, type PdfBytes } from './operations.js';
import { encodeJpeg, encodeJpegBest } from './jpeg.js';

export { encodeJpeg };

export type CompressionLevel = 'lossless' | 'balanced' | 'strong' | 'max';

/**
 * Target resolution and JPEG quality per level. Lossless never touches image pixels.
 * Qualities are tuned for MozJPEG so scanned text stays readable: on Spanish scans at 300 dpi, OCR
 * word F1 is 99.0 % (balanced), 98.3 % (strong) and 76 % (max) against 98.8 % for the original
 * (bench/run.mjs, "compress" task). Max gives up small print for size.
 */
const LEVELS: Record<Exclude<CompressionLevel, 'lossless'>, { dpi: number; quality: number }> = {
  balanced: { dpi: 150, quality: 75 },
  strong: { dpi: 110, quality: 60 },
  max: { dpi: 72, quality: 70 },
};

/** Finer settings used when aiming for a target size, from gentlest to strongest. Below 100 dpi the
 * quality rises again: at low resolution, JPEG artifacts are what make small print unreadable. */
const LADDER = [
  { dpi: 150, quality: 75 }, { dpi: 135, quality: 70 }, { dpi: 120, quality: 65 }, { dpi: 110, quality: 60 },
  { dpi: 100, quality: 60 }, { dpi: 90, quality: 64 }, { dpi: 80, quality: 67 }, { dpi: 72, quality: 70 },
];

const levelOf = (s: { dpi: number }): CompressionLevel => (s.dpi >= 140 ? 'balanced' : s.dpi >= 100 ? 'strong' : 'max');

export interface CompressionReport {
  /** Level that produced the returned bytes; "none" when nothing made the file smaller. */
  level: CompressionLevel | 'none';
  /** Image resolution and JPEG quality used (absent for lossless). */
  settings?: { dpi: number; quality: number };
  before: number;
  after: number;
  images: { found: number; recompressed: number; downsampled: number; skipped: number };
  /** Only when a target was given. */
  targetMet?: boolean;
}

export interface CompressOptions {
  level?: CompressionLevel;
  /** Try increasingly strong levels until the file is at most this many bytes. */
  targetBytes?: number;
}

/**
 * Makes a PDF smaller. Text and vectors are never rasterized: only image pixels change
 * (downsampled to the level's resolution at their displayed size, and re-encoded), plus lossless
 * clean-up: compressing uncompressed streams, dropping unreachable objects and object streams.
 * Returns the original bytes if no level makes the file smaller.
 */
export async function compress(bytes: PdfBytes, opts: CompressOptions = {}): Promise<{ bytes: PdfBytes; report: CompressionReport }> {
  const before = bytes.byteLength;
  let result: { bytes: PdfBytes; report: CompressionReport };
  if (opts.targetBytes === undefined) {
    const level = opts.level ?? 'balanced';
    result = await compressAt(bytes, level === 'lossless' ? null : LEVELS[level]);
  } else {
    // Gentlest setting that meets the target: lossless first, then a binary search on the ladder
    // (file size shrinks monotonically along it). If nothing meets it, the strongest result.
    const target = opts.targetBytes;
    result = await compressAt(bytes, null);
    if (result.bytes.byteLength > target) {
      let lo = 0, hi = LADDER.length - 1;
      const strongest = await compressAt(bytes, LADDER[hi]!);
      result = strongest;
      if (strongest.bytes.byteLength <= target) {
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          const attempt = await compressAt(bytes, LADDER[mid]!);
          if (attempt.bytes.byteLength <= target) { result = attempt; hi = mid; } else lo = mid + 1;
        }
        if (result.report.settings !== LADDER[lo]) result = await compressAt(bytes, LADDER[lo]!);
      }
    }
  }
  if (result.bytes.byteLength >= before) {
    result = { bytes, report: { ...result.report, level: 'none', after: before } };
  }
  if (opts.targetBytes !== undefined) result.report.targetMet = result.bytes.byteLength <= opts.targetBytes;
  return result;
}

export interface CompressionEstimate {
  /** Size of the file now, in bytes. */
  before: number;
  /**
   * Expected size per level, in bytes, never more than `before` (compression returns the original
   * when nothing makes it smaller). `lossless` is exact; the others are estimates unless `exact`.
   */
  levels: Record<CompressionLevel, number>;
  images: {
    /** Images that compression could recompress (not counting soft masks or images it leaves as they are). */
    eligible: number;
    /** Of those, how many were encoded for the estimate; the rest follow their bytes-weighted ratio. */
    measured: number;
  };
  /** True when every eligible image was measured: the figures then match compression within a few bytes. */
  exact: boolean;
}

export interface EstimateOptions {
  /** Most images to decode and encode (the largest first). Default 24; the time budget usually stops it first. */
  maxImages?: number;
  /** Stop measuring more images after this many milliseconds (at least one is always measured). Default 3000. */
  timeBudgetMs?: number;
}

/**
 * Expected size of the file at each compression level, computed on this device without writing the
 * compressed file. The lossless clean-up runs for real (its size is exact); then the largest images,
 * which make up most of the bytes, are decoded once and encoded at each level exactly as compression
 * would; images left unmeasured are assumed to shrink like the measured ones, by bytes.
 */
export async function estimateCompression(bytes: PdfBytes, opts: EstimateOptions = {}): Promise<CompressionEstimate> {
  const started = Date.now();
  const maxImages = opts.maxImages ?? 24;
  const budget = opts.timeBudgetMs ?? 3000;
  const before = bytes.byteLength;
  const doc = await load(bytes);
  const usage = measureImageUsage(doc);
  const fallback = Math.max(...doc.getPages().map((p) => Math.max(p.getWidth(), p.getHeight())), 612);
  const smasks = new Set<string>();
  const candidates: { ref: PDFRef; img: PDFRawStream }[] = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      const sm = obj.dict.get(PDFName.of('SMask'));
      if (sm instanceof PDFRef) smasks.add(sm.toString());
    }
  }
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || obj.dict.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
    if (smasks.has(ref.toString()) || !recompressible(doc, obj)) continue;
    candidates.push({ ref, img: obj });
  }

  // The lossless result, exactly as compression makes it. The image objects kept above are the originals.
  deflateUncompressedStreams(doc);
  dropSignatures(doc);
  removeUnreachable(doc);
  const lossless = (await doc.save({ useObjectStreams: true })).byteLength;
  const sizeNow = (ref: PDFRef | undefined) => {
    const o = ref ? doc.context.lookup(ref) : undefined;
    return o instanceof PDFRawStream ? o.contents.length : 0;
  };
  const eligible = candidates
    .filter((c) => doc.context.lookup(c.ref) !== undefined) // unreachable images are dropped anyway
    .map((c) => ({ ...c, size: sizeNow(c.ref) }))
    .sort((a, b) => b.size - a.size);

  type Lossy = Exclude<CompressionLevel, 'lossless'>;
  const lossy = Object.keys(LEVELS) as Lossy[];
  const delta: Record<Lossy, number> = { balanced: 0, strong: 0, max: 0 };
  let measuredBytes = 0;
  let measured = 0;
  for (const c of eligible) {
    if (measured >= maxImages || (measured > 0 && Date.now() - started > budget)) break;
    measured++;
    measuredBytes += c.size;
    const decoded = decodeImage(doc, c.img);
    if (!decoded) continue; // left as it is: no change at any level
    const maskSize = sizeNow(decoded.smaskRef);
    for (const level of lossy) {
      const enc = await encodeImage(decoded, LEVELS[level], usage.get(c.ref.toString()) ?? { w: fallback, h: fallback }, c.img.contents.length);
      if (!enc) continue;
      delta[level] += enc.data.length - c.size;
      if (enc.mask) delta[level] += maskStream(doc, enc).contents.length - maskSize;
    }
  }
  const unmeasuredBytes = eligible.slice(measured).reduce((n, c) => n + c.size, 0);
  const levels = { lossless: Math.min(lossless, before) } as Record<CompressionLevel, number>;
  for (const level of lossy) {
    // Images not measured shrink like the measured ones: the same share of their bytes.
    const extra = measuredBytes > 0 ? (delta[level] / measuredBytes) * unmeasuredBytes : 0;
    levels[level] = Math.min(before, Math.max(0, Math.round(lossless + delta[level] + extra)));
  }
  return { before, levels, images: { eligible: eligible.length, measured }, exact: measured === eligible.length };
}

async function compressAt(input: PdfBytes, settings: { dpi: number; quality: number } | null): Promise<{ bytes: PdfBytes; report: CompressionReport }> {
  const doc = await load(input);
  const images = { found: 0, recompressed: 0, downsampled: 0, skipped: 0 };
  if (settings) {
    const usage = measureImageUsage(doc);
    const fallback = Math.max(...doc.getPages().map((p) => Math.max(p.getWidth(), p.getHeight())), 612);
    const smasks = new Set<string>();
    for (const [, obj] of doc.context.enumerateIndirectObjects()) {
      if (obj instanceof PDFRawStream) {
        const sm = obj.dict.get(PDFName.of('SMask'));
        if (sm instanceof PDFRef) smasks.add(sm.toString());
      }
    }
    for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFRawStream) || obj.dict.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
      if (smasks.has(ref.toString())) continue; // handled with its parent image
      images.found++;
      const outcome = await recompressImage(doc, ref, obj, settings, usage.get(ref.toString()) ?? { w: fallback, h: fallback });
      if (outcome === 'skipped') images.skipped++;
      else {
        images.recompressed++;
        if (outcome === 'downsampled') images.downsampled++;
      }
    }
  }
  deflateUncompressedStreams(doc);
  dropSignatures(doc);
  removeUnreachable(doc);
  const out = await doc.save({ useObjectStreams: true });
  return {
    bytes: out,
    report: { level: settings ? levelOf(settings) : 'lossless', settings: settings ?? undefined, before: input.byteLength, after: out.byteLength, images },
  };
}

/* ------------------------------------------------------------------ stream helpers */

/** Filters decodeStream undoes: the ones a recompressed image can lose without losing anything. */
const TEXT_AND_LOSSLESS = new Set(['/FlateDecode', '/Fl', '/LZWDecode', '/LZW', '/ASCII85Decode', '/A85', '/ASCIIHexDecode', '/AHx', '/RunLengthDecode', '/RL']);

function filters(dict: PDFDict): string[] {
  const f = dict.get(PDFName.of('Filter'));
  if (f instanceof PDFName) return [f.asString()];
  if (f instanceof PDFArray) return f.asArray().map((x) => (x instanceof PDFName ? x.asString() : '?'));
  return [];
}

/** Decoded bytes of a stream, or undefined when one of its filters is not supported here.
 *  Handles chains (ReportLab writes page content as [/ASCII85Decode /FlateDecode]): Flate, LZW, ASCII85,
 *  ASCIIHex and RunLength, with PNG predictors on Flate and LZW. Image codecs (DCT, JPX, JBIG2, CCITT) are not. */
export function decodeStream(s: PDFRawStream): Uint8Array | undefined {
  return decodeFilters(s, filters(s.dict).length);
}

/**
 * The JPEG bytes of an image whose last filter is DCTDecode, with any text or lossless filters around
 * them undone ([/ASCII85Decode /DCTDecode] as ReportLab writes it). Undefined for any other image.
 */
export function jpegBytes(s: PDFRawStream): Uint8Array | undefined {
  const f = filters(s.dict);
  if (!f.length || (f[f.length - 1] !== '/DCTDecode' && f[f.length - 1] !== '/DCT')) return undefined;
  if (!f.slice(0, -1).every((x) => TEXT_AND_LOSSLESS.has(x))) return undefined;
  return decodeFilters(s, f.length - 1);
}

/** True when decodeStream can undo every filter of the stream (raw pixels for an image). */
export function decodable(s: PDFRawStream): boolean {
  return filters(s.dict).every((x) => TEXT_AND_LOSSLESS.has(x));
}

/**
 * Applies the first `count` filters of a stream's chain. With `count` one less than the chain's length,
 * this unwraps what sits around an image codec: [/ASCII85Decode /DCTDecode] gives the JPEG bytes.
 */
function decodeFilters(s: PDFRawStream, count: number): Uint8Array | undefined {
  const f = filters(s.dict);
  if (f.length === 0 || count === 0) return s.contents;
  const p = s.dict.lookup(PDFName.of('DecodeParms'));
  const parmsAt = (i: number): PDFDict | undefined => {
    if (p instanceof PDFDict) return f.length === 1 ? p : i === 0 ? p : undefined;
    if (p instanceof PDFArray) { const x = s.dict.context.lookup(p.get(i)); return x instanceof PDFDict ? x : undefined; }
    return undefined;
  };
  let data = s.contents;
  try {
    for (let i = 0; i < count; i++) {
      const name = f[i];
      const parms = parmsAt(i);
      if (name === '/FlateDecode' || name === '/Fl') data = unpredict(unzlibSync(data), parms) as Uint8Array;
      else if (name === '/LZWDecode' || name === '/LZW') {
        const early = parms?.lookupMaybe(PDFName.of('EarlyChange'), PDFNumber)?.asNumber() ?? 1;
        data = unpredict(lzwDecode(data, early), parms) as Uint8Array;
      }
      else if (name === '/ASCII85Decode' || name === '/A85') data = ascii85Decode(data);
      else if (name === '/ASCIIHexDecode' || name === '/AHx') data = asciiHexDecode(data);
      else if (name === '/RunLengthDecode' || name === '/RL') data = runLengthDecode(data);
      else return undefined;
      if (!data) return undefined;
    }
    return data;
  } catch {
    return undefined;
  }
}

function unpredict(raw: Uint8Array, parms: PDFDict | undefined): Uint8Array | undefined {
  const predictor = parms?.lookupMaybe(PDFName.of('Predictor'), PDFNumber)?.asNumber() ?? 1;
  if (predictor === 1) return raw;
  if (predictor < 10) return undefined; // TIFF predictor 2: not used by content streams
  const colors = parms?.lookupMaybe(PDFName.of('Colors'), PDFNumber)?.asNumber() ?? 1;
  const bpc = parms?.lookupMaybe(PDFName.of('BitsPerComponent'), PDFNumber)?.asNumber() ?? 8;
  const columns = parms?.lookupMaybe(PDFName.of('Columns'), PDFNumber)?.asNumber() ?? 1;
  return unpredictPng(raw, Math.ceil((colors * bpc * columns) / 8), Math.max(1, Math.ceil((colors * bpc) / 8)));
}

const isWhite = (c: number) => c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || c === 0x0c || c === 0x00;

/** ASCII85 (PDF 32000-1, 7.4.3): groups of five characters from ! to u, z for four zeros, ending at ~>. */
export function ascii85Decode(src: Uint8Array): Uint8Array {
  const out: number[] = [];
  let group: number[] = [];
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (isWhite(c)) continue;
    if (c === 0x7e) break; // ~>
    if (c === 0x7a && group.length === 0) { out.push(0, 0, 0, 0); continue; } // z
    if (c < 0x21 || c > 0x75) throw new Error('bad ASCII85');
    group.push(c - 33);
    if (group.length === 5) {
      let v = 0;
      for (const d of group) v = v * 85 + d;
      out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
      group = [];
    }
  }
  if (group.length === 1) throw new Error('bad ASCII85');
  if (group.length > 1) {
    const n = group.length;
    while (group.length < 5) group.push(84);
    let v = 0;
    for (const d of group) v = v * 85 + d;
    const bytes = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    out.push(...bytes.slice(0, n - 1));
  }
  return Uint8Array.from(out);
}

/** ASCIIHex: pairs of hexadecimal digits, whitespace ignored, ending at >; an odd last digit is followed by 0. */
export function asciiHexDecode(src: Uint8Array): Uint8Array {
  const out: number[] = [];
  let hi = -1;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (isWhite(c)) continue;
    if (c === 0x3e) break;
    const v = c >= 0x30 && c <= 0x39 ? c - 0x30 : c >= 0x41 && c <= 0x46 ? c - 55 : c >= 0x61 && c <= 0x66 ? c - 87 : -1;
    if (v < 0) throw new Error('bad ASCIIHex');
    if (hi < 0) hi = v; else { out.push(hi * 16 + v); hi = -1; }
  }
  if (hi >= 0) out.push(hi * 16);
  return Uint8Array.from(out);
}

/** RunLength: a length byte n, then n+1 literal bytes (n < 128) or one byte repeated 257-n times (n > 128); 128 ends. */
export function runLengthDecode(src: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < src.length) {
    const n = src[i++]!;
    if (n === 128) break;
    if (n < 128) { for (let k = 0; k <= n && i < src.length; k++) out.push(src[i++]!); }
    else { const b = src[i++]!; for (let k = 0; k < 257 - n; k++) out.push(b); }
  }
  return Uint8Array.from(out);
}

/** LZW as PDF uses it: 9 to 12-bit codes, 256 clears, 257 ends; EarlyChange 1 grows the code one entry early. */
export function lzwDecode(src: Uint8Array, early = 1): Uint8Array {
  const out: number[] = [];
  let dict: number[][] = [];
  const reset = () => { dict = []; for (let i = 0; i < 256; i++) dict.push([i]); dict.push([], []); };
  reset();
  let bits = 9, buf = 0, nbuf = 0, prev: number[] | null = null;
  for (let i = 0; i < src.length; i++) {
    buf = (buf << 8) | src[i]!; nbuf += 8;
    while (nbuf >= bits) {
      const code = (buf >>> (nbuf - bits)) & ((1 << bits) - 1);
      nbuf -= bits; buf &= (1 << nbuf) - 1;
      if (code === 256) { reset(); bits = 9; prev = null; continue; }
      if (code === 257) return Uint8Array.from(out);
      let entry: number[];
      if (code < dict.length && (code < 256 || code > 257)) entry = dict[code]!;
      else if (code === dict.length && prev) entry = [...prev, prev[0]!];
      else throw new Error('bad LZW');
      out.push(...entry);
      if (prev) dict.push([...prev, entry[0]!]);
      prev = entry;
      const size = dict.length + early;
      if (size >= 4096) bits = 12; else if (size >= 2048) bits = 12; else if (size >= 1024) bits = 11; else if (size >= 512) bits = 10;
    }
  }
  return Uint8Array.from(out);
}

/** Reverses PNG row filters (PDF predictors 10–15). */
function unpredictPng(data: Uint8Array, rowBytes: number, bpp: number): Uint8Array {
  const rows = Math.floor(data.length / (rowBytes + 1));
  const out = new Uint8Array(rows * rowBytes);
  for (let r = 0; r < rows; r++) {
    const type = data[r * (rowBytes + 1)]!;
    const src = r * (rowBytes + 1) + 1;
    const dst = r * rowBytes;
    for (let i = 0; i < rowBytes; i++) {
      const x = data[src + i]!;
      const a = i >= bpp ? out[dst + i - bpp]! : 0;
      const b = r > 0 ? out[dst - rowBytes + i]! : 0;
      const c = r > 0 && i >= bpp ? out[dst - rowBytes + i - bpp]! : 0;
      let v: number;
      switch (type) {
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: { const p = a + b - c; const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); break; }
        default: v = x;
      }
      out[dst + i] = v & 255;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ how big each image is drawn */

type Matrix = [number, number, number, number, number, number];
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];

/**
 * Walks page content streams (and form XObjects) tracking the transformation matrix,
 * to know the largest size, in points, at which each image is displayed.
 */
function measureImageUsage(doc: PDFDocument): Map<string, { w: number; h: number }> {
  const usage = new Map<string, { w: number; h: number }>();
  const record = (ref: PDFRef, m: Matrix) => {
    const w = Math.hypot(m[0], m[1]);
    const h = Math.hypot(m[2], m[3]);
    const prev = usage.get(ref.toString());
    usage.set(ref.toString(), { w: Math.max(prev?.w ?? 0, w), h: Math.max(prev?.h ?? 0, h) });
  };

  const walk = (content: Uint8Array, resources: PDFDict | undefined, start: Matrix, depth: number) => {
    if (depth > 6) return;
    const xobjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict);
    const stack: Matrix[] = [];
    let ctm = start;
    const operands: string[] = [];
    for (const tok of tokenize(content)) {
      if (tok.kind === 'operand') { operands.push(tok.value); continue; }
      switch (tok.value) {
        case 'q': stack.push(ctm); break;
        case 'Q': ctm = stack.pop() ?? start; break;
        case 'cm': {
          const n = operands.slice(-6).map(Number);
          if (n.length === 6 && n.every(Number.isFinite)) ctm = multiply(n as Matrix, ctm);
          break;
        }
        case 'Do': {
          const name = operands[operands.length - 1];
          const ref = name && xobjects?.get(PDFName.of(name.slice(1)));
          if (ref instanceof PDFRef) {
            const xo = doc.context.lookup(ref);
            if (xo instanceof PDFRawStream) {
              const subtype = xo.dict.get(PDFName.of('Subtype'));
              if (subtype === PDFName.of('Image')) record(ref, ctm);
              else if (subtype === PDFName.of('Form')) {
                const inner = decodeStream(xo);
                const mArr = xo.dict.lookupMaybe(PDFName.of('Matrix'), PDFArray);
                const fm = (mArr?.asArray().map((x) => (x instanceof PDFNumber ? x.asNumber() : 0)) ?? [1, 0, 0, 1, 0, 0]) as Matrix;
                const res = xo.dict.lookupMaybe(PDFName.of('Resources'), PDFDict) ?? resources;
                if (inner) walk(inner, res, multiply(fm, ctm), depth + 1);
              }
            }
          }
          break;
        }
        default: break;
      }
      operands.length = 0;
    }
  };

  for (const page of doc.getPages()) {
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents];
    const parts: Uint8Array[] = [];
    for (const s of streams) {
      if (s instanceof PDFRawStream) { const d = decodeStream(s); if (d) parts.push(d); }
    }
    const joined = new Uint8Array(parts.reduce((n, p) => n + p.length + 1, 0));
    let o = 0;
    for (const p of parts) { joined.set(p, o); o += p.length; joined[o++] = 10; }
    walk(joined, page.node.Resources(), [1, 0, 0, 1, 0, 0], 0);
  }
  return usage;
}

/** Minimal content-stream tokenizer: enough to follow q/Q/cm/Do, skipping strings and inline images. */
function* tokenize(buf: Uint8Array): Generator<{ kind: 'operand' | 'op'; value: string }> {
  const n = buf.length;
  let i = 0;
  const isWs = (c: number) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
  const isDelim = (c: number) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
  while (i < n) {
    const c = buf[i]!;
    if (isWs(c)) { i++; continue; }
    if (c === 37) { while (i < n && buf[i] !== 10 && buf[i] !== 13) i++; continue; } // comment
    if (c === 40) { // (string) with nesting and escapes
      let depth = 1; i++;
      while (i < n && depth > 0) { const d = buf[i]!; if (d === 92) i++; else if (d === 40) depth++; else if (d === 41) depth--; i++; }
      yield { kind: 'operand', value: '()' };
      continue;
    }
    if (c === 60 && buf[i + 1] !== 60) { while (i < n && buf[i] !== 62) i++; i++; yield { kind: 'operand', value: '<>' }; continue; }
    if ((c === 60 && buf[i + 1] === 60) || (c === 62 && buf[i + 1] === 62)) { i += 2; continue; }
    if (c === 91 || c === 93 || c === 123 || c === 125) { i++; continue; }
    let j = i + 1;
    while (j < n && !isWs(buf[j]!) && !isDelim(buf[j]!)) j++;
    let word = '';
    for (let k = i; k < j; k++) word += String.fromCharCode(buf[k]!);
    i = j;
    if (c === 47) { yield { kind: 'operand', value: word }; continue; }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) { yield { kind: 'operand', value: word }; continue; }
    if (word === 'ID') {
      // Inline image data runs until whitespace + "EI" + whitespace.
      i++;
      while (i < n - 2 && !(isWs(buf[i - 1]!) && buf[i] === 69 && buf[i + 1] === 73 && (i + 2 >= n || isWs(buf[i + 2]!)))) i++;
      i += 2;
      yield { kind: 'op', value: 'EI' };
      continue;
    }
    yield { kind: 'op', value: word };
  }
}

/* ------------------------------------------------------------------ images */

export function components(doc: PDFDocument, cs: PDFObject | undefined): number | undefined {
  const v = cs instanceof PDFRef ? doc.context.lookup(cs) : cs;
  if (v === PDFName.of('DeviceRGB') || v === PDFName.of('CalRGB')) return 3;
  if (v === PDFName.of('DeviceGray') || v === PDFName.of('CalGray')) return 1;
  if (v instanceof PDFArray && v.get(0) === PDFName.of('ICCBased')) {
    const icc = doc.context.lookup(v.get(1));
    const n = icc instanceof PDFRawStream ? icc.dict.lookupMaybe(PDFName.of('N'), PDFNumber)?.asNumber() : undefined;
    return n === 1 || n === 3 ? n : undefined;
  }
  return undefined; // CMYK, Indexed, Separation, DeviceN, Lab: left untouched
}

/** Area-averaging downscale; channels = samples per pixel. */
function downsample(src: Uint8Array, w: number, h: number, channels: number, nw: number, nh: number): Uint8Array {
  const out = new Uint8Array(nw * nh * channels);
  const sx = w / nw;
  const sy = h / nh;
  for (let y = 0; y < nh; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.min(h, Math.floor((y + 1) * sy)));
    for (let x = 0; x < nw; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.min(w, Math.floor((x + 1) * sx)));
      const count = (y1 - y0) * (x1 - x0);
      for (let c = 0; c < channels; c++) {
        let sum = 0;
        for (let yy = y0; yy < y1; yy++) {
          let idx = (yy * w + x0) * channels + c;
          for (let xx = x0; xx < x1; xx++, idx += channels) sum += src[idx]!;
        }
        out[(y * nw + x) * channels + c] = Math.round(sum / count);
      }
    }
  }
  return out;
}

/** Photos have many distinct colors; screenshots, charts and line art have few and compress better losslessly. */
function looksLikePhoto(px: Uint8Array, channels: number): boolean {
  const total = px.length / channels;
  const step = Math.max(1, Math.floor(total / 4096));
  const seen = new Set<number>();
  for (let i = 0; i < total; i += step) {
    const o = i * channels;
    seen.add(channels === 1 ? px[o]! : (px[o]! << 16) | (px[o + 1]! << 8) | px[o + 2]!);
    if (seen.size > 600) return true;
  }
  return false;
}

function fromRgba(rgba: Uint8Array, channels: number): Uint8Array {
  const n = rgba.length / 4;
  const out = new Uint8Array(n * channels);
  for (let i = 0; i < n; i++) {
    if (channels === 1) out[i] = rgba[i * 4]!;
    else { out[i * 3] = rgba[i * 4]!; out[i * 3 + 1] = rgba[i * 4 + 1]!; out[i * 3 + 2] = rgba[i * 4 + 2]!; }
  }
  return out;
}

/** An image decoded to raw samples, ready to be encoded at any level. */
interface DecodedImage {
  W: number;
  H: number;
  ch: 1 | 3;
  isJpeg: boolean;
  px: Uint8Array;
  /** Samples of the soft mask, when it has the image's size and can be resized with it (decoded on first use). */
  maskOf: () => Uint8Array | undefined;
  smaskRef?: PDFRef;
}

/** The cheap checks that decide whether an image can be recompressed at all, without decoding it. */
function recompressible(doc: PDFDocument, img: PDFRawStream): boolean {
  const d = img.dict;
  const W = d.lookupMaybe(PDFName.of('Width'), PDFNumber)?.asNumber() ?? 0;
  const H = d.lookupMaybe(PDFName.of('Height'), PDFNumber)?.asNumber() ?? 0;
  const bpc = d.lookupMaybe(PDFName.of('BitsPerComponent'), PDFNumber)?.asNumber();
  const f = filters(d);
  if (W * H < 64 * 64 || img.contents.length < 16 * 1024) return false;
  if (d.get(PDFName.of('ImageMask')) || d.get(PDFName.of('Decode')) || d.get(PDFName.of('Mask'))) return false;
  const ch = components(doc, d.get(PDFName.of('ColorSpace')));
  if (!ch || bpc !== 8) return false;
  // A JPEG, possibly wrapped in other filters: some producers deflate it once more, others (ReportLab)
  // wrap it in ASCII85 or ASCIIHex text. The wrapping is undone and the JPEG recompressed like any other.
  const isJpeg = f[f.length - 1] === '/DCTDecode';
  return isJpeg || f.every((x) => TEXT_AND_LOSSLESS.has(x));
}

function decodeImage(doc: PDFDocument, img: PDFRawStream): DecodedImage | undefined {
  if (!recompressible(doc, img)) return undefined;
  const d = img.dict;
  const W = d.lookup(PDFName.of('Width'), PDFNumber).asNumber();
  const H = d.lookup(PDFName.of('Height'), PDFNumber).asNumber();
  const ch = components(doc, d.get(PDFName.of('ColorSpace'))) as 1 | 3;
  const f = filters(d);
  const isJpeg = f[f.length - 1] === '/DCTDecode';
  let px: Uint8Array | undefined;
  if (isJpeg) {
    try {
      const jpegBytes = decodeFilters(img, f.length - 1);
      if (!jpegBytes) return undefined;
      const decoded = jpeg.decode(jpegBytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024, maxResolutionInMP: 200 });
      if (decoded.width !== W || decoded.height !== H) return undefined;
      px = fromRgba(decoded.data, ch);
    } catch {
      return undefined;
    }
  } else {
    px = decodeStream(img);
    if (!px || px.length < W * H * ch) return undefined;
  }
  const smaskRef = d.get(PDFName.of('SMask'));
  let mask: Uint8Array | null | undefined;
  const maskOf = () => {
    if (mask !== undefined) return mask ?? undefined;
    mask = null;
    const sm = smaskRef instanceof PDFRef ? doc.context.lookup(smaskRef) : undefined;
    if (!(sm instanceof PDFRawStream)) return undefined;
    const mw = sm.dict.lookupMaybe(PDFName.of('Width'), PDFNumber)?.asNumber();
    const mh = sm.dict.lookupMaybe(PDFName.of('Height'), PDFNumber)?.asNumber();
    const mbpc = sm.dict.lookupMaybe(PDFName.of('BitsPerComponent'), PDFNumber)?.asNumber();
    const mpx = mbpc === 8 && mw === W && mh === H ? decodeStream(sm) : undefined;
    if (mpx && mpx.length >= W * H) mask = mpx;
    return mask ?? undefined;
  };
  return { W, H, ch, isJpeg, px: px.subarray(0, W * H * ch), maskOf, smaskRef: smaskRef instanceof PDFRef ? smaskRef : undefined };
}

interface EncodedImage {
  data: Uint8Array;
  filter: 'DCTDecode' | 'FlateDecode';
  /** Set when the encoder changed the color space (the fallback writes gray images as RGB). */
  rgb: boolean;
  nw: number;
  nh: number;
  /** Samples of the soft mask resized with the image. */
  mask?: Uint8Array;
}

/** Encodes a decoded image for one level, or undefined when the result would not be clearly smaller than `original` bytes. */
async function encodeImage(
  img: DecodedImage,
  target: { dpi: number; quality: number },
  displayed: { w: number; h: number },
  original: number,
): Promise<EncodedImage | undefined> {
  const { W, H, ch, isJpeg, px } = img;
  // Target size from the largest size the image is drawn at.
  const needW = Math.ceil((displayed.w / 72) * target.dpi);
  const needH = Math.ceil((displayed.h / 72) * target.dpi);
  const scale = Math.min(1, needW / W, needH / H);
  let nw = W, nh = H;
  if (scale < 0.9) { nw = Math.max(1, Math.round(W * scale)); nh = Math.max(1, Math.round(H * scale)); }

  // A soft mask (transparency) must follow the image size; one that cannot be resized keeps the image at its size.
  let mask: Uint8Array | undefined;
  if (img.smaskRef && (nw !== W || nh !== H)) {
    const samples = img.maskOf();
    if (!samples) { nw = W; nh = H; }
    else mask = downsample(samples, W, H, 1, nw, nh);
  }

  const resized = nw !== W || nh !== H ? downsample(px, W, H, ch, nw, nh) : px;
  const sameSize = nw === W && nh === H;
  // JPEG sources stay JPEG. Otherwise compare: lossless keeps text and edges crisp (screenshots,
  // charts, logos), so it wins unless JPEG is much smaller, which happens with real photos.
  const jpegOut = isJpeg || looksLikePhoto(resized, ch)
    ? await encodeJpegBest(resized, nw, nh, ch, target.quality)
    : undefined;
  const flateData = !isJpeg && !(sameSize && jpegOut === undefined) ? zlibSync(resized, { level: 9 }) : undefined;
  if (!jpegOut && !flateData) return undefined;
  const useJpeg = !!jpegOut && (!flateData || flateData.length > jpegOut.data.length * 1.5);
  const data = useJpeg ? jpegOut!.data : flateData!;
  if (data.length >= original * 0.95) return undefined;
  return { data, filter: useJpeg ? 'DCTDecode' : 'FlateDecode', rgb: useJpeg && jpegOut!.components !== ch, nw, nh, mask };
}

function maskStream(doc: PDFDocument, enc: EncodedImage): PDFRawStream {
  return doc.context.flateStream(enc.mask!, {
    Type: 'XObject', Subtype: 'Image', Width: enc.nw, Height: enc.nh, ColorSpace: 'DeviceGray', BitsPerComponent: 8,
  }) as unknown as PDFRawStream;
}

async function recompressImage(
  doc: PDFDocument,
  ref: PDFRef,
  img: PDFRawStream,
  target: { dpi: number; quality: number },
  displayed: { w: number; h: number },
): Promise<'skipped' | 'recompressed' | 'downsampled'> {
  const decoded = decodeImage(doc, img);
  if (!decoded) return 'skipped';
  const enc = await encodeImage(decoded, target, displayed, img.contents.length);
  if (!enc) return 'skipped';
  const d = img.dict;
  const dict: Record<string, unknown> = { Type: 'XObject', Subtype: 'Image', Width: enc.nw, Height: enc.nh, BitsPerComponent: 8, Filter: enc.filter };
  const stream = doc.context.stream(enc.data, dict as never);
  stream.dict.set(PDFName.of('ColorSpace'), enc.rgb ? PDFName.of('DeviceRGB') : d.get(PDFName.of('ColorSpace'))!);
  if (decoded.smaskRef) {
    stream.dict.set(PDFName.of('SMask'), decoded.smaskRef);
    if (enc.mask) doc.context.assign(decoded.smaskRef, maskStream(doc, enc));
  }
  const interp = d.get(PDFName.of('Interpolate'));
  if (interp) stream.dict.set(PDFName.of('Interpolate'), interp);
  doc.context.assign(ref, stream);
  return enc.nw !== decoded.W || enc.nh !== decoded.H ? 'downsampled' : 'recompressed';
}

/* ------------------------------------------------------------------ lossless clean-up */

function deflateUncompressedStreams(doc: PDFDocument) {
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    if (filters(obj.dict).length > 0 || obj.contents.length < 256) continue;
    if (obj.dict.get(PDFName.of('Type')) === PDFName.of('Metadata')) continue; // XMP stays readable
    const packed = zlibSync(obj.contents, { level: 9 });
    if (packed.length >= obj.contents.length * 0.9) continue;
    const s = doc.context.stream(packed, {});
    for (const [k, v] of obj.dict.entries()) if (k !== PDFName.of('Length')) s.dict.set(k, v);
    s.dict.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
    doc.context.assign(ref, s);
  }
}

/** Deletes objects no longer reachable from the document catalog or info dictionary (e.g. replaced images). */
export function removeUnreachable(doc: PDFDocument) {
  const ctx = doc.context;
  const seen = new Set<string>();
  const queue: PDFObject[] = [ctx.trailerInfo.Root, ctx.trailerInfo.Info].filter(Boolean) as PDFObject[];
  while (queue.length) {
    const o = queue.pop()!;
    if (o instanceof PDFRef) {
      const key = o.toString();
      if (seen.has(key)) continue;
      seen.add(key);
      const v = ctx.lookup(o);
      if (v) queue.push(v);
    } else if (o instanceof PDFDict) {
      for (const [, v] of o.entries()) queue.push(v);
    } else if (o instanceof PDFArray) {
      for (const v of o.asArray()) queue.push(v);
    } else if (o instanceof PDFStream) {
      queue.push(o.dict);
    }
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) {
    if (!seen.has(ref.toString())) ctx.delete(ref);
  }
}
