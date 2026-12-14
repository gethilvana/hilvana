/**
 * Repairs damaged PDFs locally: a broken or missing cross-reference table, a missing trailer, a file
 * cut short (an interrupted download or copy), junk before the header, a broken page tree, content
 * that no longer decompresses whole, and references to objects that are gone. The file is read
 * object by object, the way a reader recovers it, and saved again as a clean, consistent copy.
 *
 * It says honestly what it recovered and what it could not: pages lost or left blank, pages whose
 * content was cut short, and a guessed page size. A file with nothing to repair comes back unchanged.
 */
import { Inflate, unzlibSync, zlibSync } from 'fflate';
import {
  PDFArray,
  PDFContext,
  PDFDict,
  PDFDocument,
  PDFHeader,
  PDFName,
  PDFNumber,
  PDFObject,
  PDFObjectParser,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFWriter,
} from 'pdf-lib';
import { HilvanaError } from './errors.js';
import { inspect, load, type PdfBytes } from './operations.js';
import { unlock, type Protection } from './unlock.js';

/** A kind of damage repair() found. */
export type RepairProblem =
  /** Bytes before the %PDF header, or no header at all. */
  | 'header'
  /** The cross-reference table is missing or points at the wrong places. */
  | 'xref'
  /** No trailer naming the document's catalog. */
  | 'trailer'
  /** The file ends early: it was cut short. */
  | 'truncated'
  /** Objects that could not be read at all. */
  | 'objects'
  /** Compressed content that only partly decompresses, or a stream cut short. */
  | 'streams'
  /** References to objects that are not in the file. */
  | 'missingObjects'
  /** The document catalog was missing and had to be recreated. */
  | 'catalog'
  /** The page tree was broken and was rebuilt from the pages found in the file. */
  | 'pageTree';

export interface RepairReport {
  /** False when the file had nothing to repair: it comes back unchanged. */
  repaired: boolean;
  problems: RepairProblem[];
  /** Pages in the repaired file. */
  pages: number;
  /** Pages the file said it had, when it said so. */
  declaredPages?: number;
  /** Pages the file said it had that could not be found (declaredPages − pages, when positive). */
  lostPages: number;
  /** Pages found in the file but missing from its page tree, added back at the end. Their order is a guess. */
  addedPages: number;
  /** Pages (1-based) whose whole content was lost: they come out blank. */
  blankPages: number[];
  /** Pages (1-based) whose content was cut short: what survived is kept, the rest is lost. */
  partialPages: number[];
  /** Pages (1-based) whose size was lost and was taken from the other pages (or US Letter). */
  guessedSize: number[];
  /** Objects that could not be read at all. */
  unreadableObjects: number;
  /** Streams (images, fonts, content) that are damaged and were kept as they are, or cut short. */
  damagedStreams: number;
  /** Distinct objects that something referred to but that are not in the file. */
  missingObjects: number;
  protection: Protection;
}

export interface RepairResult {
  bytes: PdfBytes;
  report: RepairReport;
}

interface Found {
  gen: number;
  obj: PDFObject;
  /** Where it starts in the file, to let later definitions (incremental updates) win. */
  pos: number;
  /** A stream recovered from the bytes left when it could not be parsed whole. */
  cut?: boolean;
}

const latin1 = (bytes: Uint8Array, start = 0, end = bytes.length): string => {
  let out = '';
  for (let i = start; i < end; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, Math.min(end, i + 0x8000)));
  return out;
};

const isWhite = (c: number) => c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || c === 0x0c || c === 0x00;

/** The offset a PDFObjectParser has reached (pdf-lib keeps its byte stream protected). */
const parserOffset = (p: PDFObjectParser): number => (p as unknown as { bytes: { offset(): number } }).bytes.offset();

/** Decompresses Flate data, whole if it can, else as far as it goes. */
function inflateAsFarAsPossible(data: Uint8Array): { out: Uint8Array; whole: boolean } {
  try {
    return { out: unzlibSync(data), whole: true };
  } catch {
    /* fall through to a partial decode */
  }
  // zlib header (CMF/FLG): skip it and read the raw deflate data chunk by chunk, keeping what came out.
  const zlib = data.length >= 2 && (data[0]! & 0x0f) === 8 && ((data[0]! << 8) | data[1]!) % 31 === 0;
  const body = zlib ? data.subarray(2) : data;
  const parts: Uint8Array[] = [];
  const inf = new Inflate((chunk) => parts.push(chunk.slice()));
  try {
    for (let i = 0; i < body.length; i += 4096) inf.push(body.subarray(i, Math.min(body.length, i + 4096)), false);
  } catch {
    /* corrupt from here on: keep what was decoded */
  }
  const size = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return { out, whole: false };
}

function filters(dict: PDFDict): string[] {
  const f = dict.get(PDFName.of('Filter'));
  if (f instanceof PDFName) return [f.decodeText()];
  if (f instanceof PDFArray) return f.asArray().map((x) => (x instanceof PDFName ? x.decodeText() : '?'));
  return [];
}

/**
 * Reads every "N G obj" in the file, in order, as a reader recovering a damaged file does. Objects
 * defined later (incremental updates) replace earlier ones with the same number.
 */
function scanObjects(bytes: Uint8Array, ctx: PDFContext) {
  const text = latin1(bytes);
  const header = /(?<![0-9])(\d{1,10})[ \t\r\n\f\0]+(\d{1,5})[ \t\r\n\f\0]+obj\b/g;
  const starts: { num: number; gen: number; pos: number; body: number }[] = [];
  for (let m; (m = header.exec(text)); ) starts.push({ num: Number(m[1]), gen: Number(m[2]), pos: m.index, body: m.index + m[0].length });
  const found = new Map<number, Found>();
  let unreadable = 0;
  let consumed = 0;
  for (let k = 0; k < starts.length; k++) {
    const s = starts[k]!;
    if (s.pos < consumed) continue; // inside the data of a stream already read
    const next = starts.slice(k + 1).find((t) => t.pos >= s.body)?.pos ?? bytes.length;
    let obj: PDFObject | undefined;
    let cut = false;
    try {
      const parser = PDFObjectParser.forBytes(bytes.subarray(s.body), ctx);
      obj = parser.parseObject();
      consumed = s.body + parserOffset(parser);
    } catch {
      const salvaged = salvage(bytes.subarray(s.body, next), ctx);
      if (salvaged) {
        obj = salvaged;
        cut = true;
        consumed = next;
      }
    }
    if (!obj) {
      unreadable++;
      continue;
    }
    const prev = found.get(s.num);
    if (!prev || prev.pos <= s.pos) found.set(s.num, { gen: s.gen, obj, pos: s.pos, ...(cut ? { cut } : {}) });
  }
  return { found, unreadable, text };
}

/** A stream whose data was cut short or has no "endstream": its dictionary and the bytes that remain. */
function salvage(slice: Uint8Array, ctx: PDFContext): PDFObject | undefined {
  const text = latin1(slice);
  const at = text.search(/>>\s*stream(\r\n|\n|\r)/);
  if (at < 0) return undefined;
  let dict: PDFObject;
  try {
    dict = PDFObjectParser.forBytes(slice.subarray(0, text.indexOf('stream', at)), ctx).parseObject();
  } catch {
    return undefined;
  }
  if (!(dict instanceof PDFDict)) return undefined;
  const m = /stream(\r\n|\n|\r)/.exec(text.slice(at))!;
  const dataStart = at + m.index + m[0].length;
  let end = text.indexOf('endstream', dataStart);
  if (end < 0) {
    end = slice.length;
    const obj = text.lastIndexOf('endobj');
    if (obj > dataStart) end = obj;
  }
  while (end > dataStart && isWhite(slice[end - 1]!)) end--;
  return PDFRawStream.of(dict, slice.slice(dataStart, end));
}

/** The objects packed in an object stream (as far as it decompresses). */
function unpackObjectStream(stream: PDFRawStream, ctx: PDFContext): { objs: [number, PDFObject][]; damaged: boolean; unreadable: number } {
  const fs = filters(stream.dict);
  let data = stream.contents;
  let damaged = false;
  if (fs.length === 1 && fs[0] === 'FlateDecode') {
    const res = inflateAsFarAsPossible(data);
    data = res.out;
    damaged = !res.whole;
  } else if (fs.length) return { objs: [], damaged: true, unreadable: 0 };
  const n = stream.dict.lookupMaybe(PDFName.of('N'), PDFNumber)?.asNumber() ?? 0;
  const first = stream.dict.lookupMaybe(PDFName.of('First'), PDFNumber)?.asNumber() ?? 0;
  const nums = latin1(data, 0, Math.min(first, data.length)).trim().split(/\s+/).map(Number);
  const objs: [number, PDFObject][] = [];
  let unreadable = 0;
  for (let i = 0; i < n && 2 * i + 1 < nums.length; i++) {
    const num = nums[2 * i]!;
    const off = first + nums[2 * i + 1]!;
    if (!Number.isFinite(num) || !Number.isFinite(off) || off >= data.length) {
      unreadable++;
      continue;
    }
    try {
      objs.push([num, PDFObjectParser.forBytes(data.subarray(off), ctx).parseObject()]);
    } catch {
      unreadable++;
    }
  }
  return { objs, damaged, unreadable };
}

/** Does the cross-reference data at the last startxref describe this file? */
function xrefIsSound(bytes: Uint8Array, text: string, ctx: PDFContext): boolean {
  const objectAt = (off: number, num: number) => {
    const m = /^\s*(\d+)\s+(\d+)\s+obj\b/.exec(text.slice(off, off + 40));
    return !!m && Number(m[1]) === num;
  };
  const sx = text.lastIndexOf('startxref');
  if (sx < 0) return false;
  let offset = Number(/^startxref\s+(\d+)/.exec(text.slice(sx, sx + 40))?.[1] ?? NaN);
  const seen = new Set<number>();
  for (let hops = 0; Number.isFinite(offset) && hops < 32; hops++) {
    if (offset < 0 || offset >= bytes.length || seen.has(offset)) return false;
    seen.add(offset);
    let prev: number | undefined;
    if (/^\s*xref\b/.test(text.slice(offset, offset + 16))) {
      let at = text.indexOf('xref', offset) + 4;
      const sub = /\s*(\d+)\s+(\d+)\s*(?:\r\n|\n|\r)/y;
      for (;;) {
        sub.lastIndex = at;
        const m = sub.exec(text);
        if (!m) break;
        let num = Number(m[1]);
        const count = Number(m[2]);
        at = sub.lastIndex;
        for (let i = 0; i < count; i++, num++) {
          const e = /^\s*(\d{10}) (\d{5}) ([nf])/.exec(text.slice(at, at + 24));
          if (!e) return false;
          at += 20;
          if (e[3] === 'n' && Number(e[1]) !== 0 && !objectAt(Number(e[1]), num)) return false;
        }
      }
      const t = text.indexOf('trailer', at);
      if (t < 0) return false;
      try {
        const trailer = PDFObjectParser.forBytes(bytes.subarray(t + 7), ctx).parseObject();
        if (!(trailer instanceof PDFDict)) return false;
        prev = trailer.lookupMaybe(PDFName.of('Prev'), PDFNumber)?.asNumber();
      } catch {
        return false;
      }
    } else {
      // A cross-reference stream.
      const m = /^\s*(\d+)\s+(\d+)\s+obj\b/.exec(text.slice(offset, offset + 40));
      if (!m) return false;
      let stream: PDFObject;
      try {
        stream = PDFObjectParser.forBytes(bytes.subarray(offset + m[0].length), ctx).parseObject();
      } catch {
        return false;
      }
      if (!(stream instanceof PDFRawStream) || stream.dict.get(PDFName.of('Type')) !== PDFName.of('XRef')) return false;
      const fs = filters(stream.dict);
      if (fs.length > 1 || (fs.length === 1 && fs[0] !== 'FlateDecode')) return true; // cannot check it: trust it
      let data: Uint8Array;
      try {
        data = fs.length ? unzlibSync(stream.contents) : stream.contents;
      } catch {
        return false;
      }
      const w = stream.dict.lookupMaybe(PDFName.of('W'), PDFArray)?.asArray().map((x) => (x instanceof PDFNumber ? x.asNumber() : 0));
      if (!w || w.length !== 3) return false;
      const size = stream.dict.lookupMaybe(PDFName.of('Size'), PDFNumber)?.asNumber() ?? 0;
      const index = stream.dict.lookupMaybe(PDFName.of('Index'), PDFArray)?.asArray().map((x) => (x instanceof PDFNumber ? x.asNumber() : 0)) ?? [0, size];
      const rowLen = w[0]! + w[1]! + w[2]!;
      const parms = stream.dict.lookupMaybe(PDFName.of('DecodeParms'), PDFDict);
      const pred = parms?.lookupMaybe(PDFName.of('Predictor'), PDFNumber)?.asNumber() ?? 1;
      if (pred >= 10) data = undoPng(data, rowLen);
      let row = 0;
      const field = (start: number, len: number, dflt: number) => {
        if (!len) return dflt;
        let v = 0;
        for (let i = 0; i < len; i++) v = v * 256 + (data[start + i] ?? 0);
        return v;
      };
      for (let s = 0; s + 1 < index.length; s += 2) {
        for (let i = 0; i < index[s + 1]!; i++, row++) {
          const at = row * rowLen;
          if (at + rowLen > data.length) return false;
          const type = field(at, w[0]!, 1);
          const off = field(at + w[0]!, w[1]!, 0);
          if (type === 1 && off !== 0 && !objectAt(off, index[s]! + i)) return false;
        }
      }
      prev = stream.dict.lookupMaybe(PDFName.of('Prev'), PDFNumber)?.asNumber();
    }
    if (prev === undefined) return true;
    offset = prev;
  }
  return false;
}

/** Undoes the PNG "Up" style predictors used on cross-reference stream rows. */
function undoPng(data: Uint8Array, cols: number): Uint8Array {
  const rows = Math.floor(data.length / (cols + 1));
  const out = new Uint8Array(rows * cols);
  for (let r = 0; r < rows; r++) {
    const type = data[r * (cols + 1)]!;
    for (let c = 0; c < cols; c++) {
      const raw = data[r * (cols + 1) + 1 + c]!;
      const up = r ? out[(r - 1) * cols + c]! : 0;
      const left = c ? out[r * cols + c - 1]! : 0;
      const upLeft = r && c ? out[(r - 1) * cols + c - 1]! : 0;
      let v = raw;
      if (type === 1) v = raw + left;
      else if (type === 2) v = raw + up;
      else if (type === 3) v = raw + ((left + up) >> 1);
      else if (type === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
        v = raw + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft);
      }
      out[r * cols + c] = v & 0xff;
    }
  }
  return out;
}

/** Cuts damaged page content back to its last whole operator and closes what it left open. */
function closeContent(data: Uint8Array): Uint8Array {
  let end = data.length;
  while (end > 0 && !isWhite(data[end - 1]!)) end--;
  const text = latin1(data, 0, end);
  const tokens = text.split(/\s+/);
  let q = 0, bt = 0;
  for (const t of tokens) {
    if (t === 'q') q++;
    else if (t === 'Q') q = Math.max(0, q - 1);
    else if (t === 'BT') bt++;
    else if (t === 'ET') bt = Math.max(0, bt - 1);
  }
  const tail = '\n' + 'ET\n'.repeat(bt) + 'Q\n'.repeat(q);
  const out = new Uint8Array(end + tail.length);
  out.set(data.subarray(0, end));
  for (let i = 0; i < tail.length; i++) out[end + i] = tail.charCodeAt(i);
  return out;
}

const LETTER = [0, 0, 612, 792];

function boxOf(o: PDFObject | undefined, ctx: PDFContext): number[] | undefined {
  const v = o instanceof PDFRef ? ctx.lookup(o) : o;
  if (!(v instanceof PDFArray) || v.size() !== 4) return undefined;
  const nums = v.asArray().map((x) => {
    const y = x instanceof PDFRef ? ctx.lookup(x) : x;
    return y instanceof PDFNumber ? y.asNumber() : NaN;
  });
  if (nums.some((n) => !Number.isFinite(n))) return undefined;
  if (Math.abs(nums[2]! - nums[0]!) < 1 || Math.abs(nums[3]! - nums[1]!) < 1) return undefined;
  return nums;
}

/**
 * Repairs a damaged PDF. Encrypted files are opened first (with `password` when they need one).
 * Throws UNREPAIRABLE when no page can be recovered.
 */
export async function repair(input: PdfBytes, opts: { password?: string } = {}): Promise<RepairResult> {
  try {
    return await repairUnchecked(input, opts);
  } catch (err) {
    if (err instanceof HilvanaError) throw err;
    // Damage this code did not foresee: say the file cannot be repaired rather than fail obscurely.
    throw new HilvanaError('UNREPAIRABLE', { reason: String((err as Error)?.message ?? err).slice(0, 200) });
  }
}

async function repairUnchecked(input: PdfBytes, opts: { password?: string }): Promise<RepairResult> {
  let bytes = input;
  let protection: Protection = 'none';
  try {
    const open = await unlock(input, opts.password ?? '');
    bytes = open.bytes;
    protection = open.protection;
  } catch (err) {
    if (err instanceof HilvanaError && err.code !== 'INVALID_PDF') throw err;
    // An encrypted file too damaged to open cannot be read at all.
    if (/\/Encrypt\b/.test(latin1(input, Math.max(0, input.length - 65536)))) throw new HilvanaError('UNREPAIRABLE', { reason: 'encrypted' });
  }

  const problems = new Set<RepairProblem>();
  const head = latin1(bytes, 0, Math.min(bytes.length, 1024));
  const pdfAt = head.indexOf('%PDF-');
  if (pdfAt !== 0) problems.add('header');
  const version = /%PDF-(\d)\.(\d)/.exec(head);
  const tail = latin1(bytes, Math.max(0, bytes.length - 2048));
  if (!/%%EOF\s*$/.test(tail.slice(-64)) && !/%%EOF/.test(tail)) problems.add('truncated');

  const ctx = PDFContext.create();
  const { found, unreadable: unreadableTop, text } = scanObjects(bytes, ctx);
  if (problems.has('truncated') || !/startxref/.test(tail) || (pdfAt === 0 && !xrefIsSound(bytes, text, ctx))) problems.add('xref');
  let unreadable = unreadableTop;
  let damagedStreams = 0;
  const cutStreams = new Set<PDFRawStream>();

  // Unpack object streams; their objects rank by the position of the stream that holds them.
  const objects = new Map<number, Found>();
  const put = (num: number, f: Found) => {
    const prev = objects.get(num);
    if (!prev || prev.pos <= f.pos) objects.set(num, f);
  };
  const trailers: { dict: PDFDict; pos: number }[] = [];
  for (const [num, f] of found) {
    if (f.obj instanceof PDFRawStream) {
      const type = f.obj.dict.get(PDFName.of('Type'));
      if (type === PDFName.of('ObjStm')) {
        const res = unpackObjectStream(f.obj, ctx);
        if (res.damaged || f.cut) damagedStreams++;
        unreadable += res.unreadable;
        for (const [n, o] of res.objs) put(n, { gen: 0, obj: o, pos: f.pos });
        continue;
      }
      if (type === PDFName.of('XRef')) {
        trailers.push({ dict: f.obj.dict, pos: f.pos });
        continue;
      }
      if (f.cut) cutStreams.add(f.obj);
    }
    put(num, f);
  }
  for (const m of text.matchAll(/trailer\s*<</g)) {
    try {
      const d = PDFObjectParser.forBytes(bytes.subarray(m.index! + 7), ctx).parseObject();
      if (d instanceof PDFDict) trailers.push({ dict: d, pos: m.index! });
    } catch {
      /* a damaged trailer: the catalog is found another way */
    }
  }
  trailers.sort((a, b) => a.pos - b.pos);
  for (const [num, f] of objects) ctx.assign(PDFRef.of(num, f.gen), f.obj);

  const byNum = (ref: PDFRef): PDFRef | undefined => {
    const f = objects.get(ref.objectNumber);
    return f ? PDFRef.of(ref.objectNumber, f.gen) : undefined;
  };
  const deref = (o: PDFObject | undefined): PDFObject | undefined => {
    if (!(o instanceof PDFRef)) return o;
    const r = byNum(o);
    return r ? ctx.lookup(r) : undefined;
  };

  // The catalog: from the newest trailer that names one, else the last object that says it is one.
  const isCatalog = (o: PDFObject | undefined) => o instanceof PDFDict && (o.get(PDFName.of('Type')) === PDFName.of('Catalog') || o.has(PDFName.of('Pages')));
  let rootRef: PDFRef | undefined;
  let infoRef: PDFRef | undefined;
  for (const t of [...trailers].reverse()) {
    const r = t.dict.get(PDFName.of('Root'));
    if (!rootRef && r instanceof PDFRef && isCatalog(deref(r))) rootRef = byNum(r);
    const i = t.dict.get(PDFName.of('Info'));
    if (!infoRef && i instanceof PDFRef && deref(i) instanceof PDFDict) infoRef = byNum(i);
  }
  if (!rootRef) {
    problems.add('trailer');
    let best: Found | undefined;
    for (const [num, f] of objects) {
      if (f.obj instanceof PDFDict && f.obj.get(PDFName.of('Type')) === PDFName.of('Catalog') && (!best || f.pos >= best.pos)) {
        best = f;
        rootRef = PDFRef.of(num, f.gen);
      }
    }
  }
  let catalog = rootRef ? (ctx.lookup(rootRef) as PDFDict) : undefined;
  if (!catalog) {
    problems.add('catalog');
    catalog = ctx.obj({ Type: 'Catalog' });
    rootRef = ctx.register(catalog);
  }

  const missing = new Set<number>();
  // Walk the page tree, carrying inherited attributes down to each page.
  const INHERITED = ['Resources', 'MediaBox', 'CropBox', 'Rotate'] as const;
  const pages: { ref: PDFRef; dict: PDFDict; inherited: Map<string, PDFObject> }[] = [];
  const seen = new Set<number>();
  let broken = false;
  let declared: number | undefined;
  const rootPages = catalog.get(PDFName.of('Pages'));
  const walk = (ref: PDFObject | undefined, inherited: Map<string, PDFObject>, depth: number) => {
    if (!(ref instanceof PDFRef)) {
      broken = true;
      return;
    }
    const real = byNum(ref);
    const node = real && ctx.lookup(real);
    if (!real) missing.add(ref.objectNumber);
    if (!real || !(node instanceof PDFDict) || depth > 64) {
      broken = true;
      return;
    }
    if (seen.has(real.objectNumber)) return;
    seen.add(real.objectNumber);
    const here = new Map(inherited);
    for (const key of INHERITED) {
      const v = node.get(PDFName.of(key));
      if (v !== undefined) here.set(key, v);
    }
    const type = node.get(PDFName.of('Type'));
    const kids = node.get(PDFName.of('Kids'));
    if (type === PDFName.of('Page') || (type !== PDFName.of('Pages') && !kids)) {
      pages.push({ ref: real, dict: node, inherited: here });
      return;
    }
    const arr = deref(kids);
    if (!(arr instanceof PDFArray)) {
      broken = true;
      return;
    }
    for (const kid of arr.asArray()) walk(kid, here, depth + 1);
  };
  if (rootPages !== undefined) {
    const root = deref(rootPages);
    if (root instanceof PDFDict) declared = deref(root.get(PDFName.of('Count'))) instanceof PDFNumber ? (deref(root.get(PDFName.of('Count'))) as PDFNumber).asNumber() : undefined;
    walk(rootPages, new Map(), 0);
  } else broken = true;
  if (declared !== undefined && (declared < 0 || declared > 1_000_000)) declared = undefined;

  // Pages in the file but not in its tree go back in, but only when the tree is plainly broken:
  // otherwise they are pages an earlier edit removed on purpose.
  let added = 0;
  if (broken || (declared !== undefined && declared > pages.length)) {
    const orphans = [...objects.entries()]
      .filter(([num, f]) => !seen.has(num) && f.obj instanceof PDFDict && f.obj.get(PDFName.of('Type')) === PDFName.of('Page'))
      .sort((a, b) => a[0] - b[0]);
    for (const [num, f] of orphans) {
      const inherited = new Map<string, PDFObject>();
      // Its own parent may still hold its inherited attributes.
      let parent = deref((f.obj as PDFDict).get(PDFName.of('Parent')));
      for (let d = 0; parent instanceof PDFDict && d < 32; d++) {
        for (const key of INHERITED) if (!inherited.has(key) && parent.get(PDFName.of(key)) !== undefined) inherited.set(key, parent.get(PDFName.of(key))!);
        parent = deref(parent.get(PDFName.of('Parent')));
      }
      pages.push({ ref: PDFRef.of(num, f.gen), dict: f.obj as PDFDict, inherited });
      added++;
    }
    if (broken || added) problems.add('pageTree');
  }
  if (!pages.length) throw new HilvanaError('UNREPAIRABLE', { reason: 'no pages' });

  // A flat, consistent page tree.
  const sizes = new Map<string, number>();
  for (const p of pages) {
    const box = boxOf(p.dict.get(PDFName.of('MediaBox')) ?? p.inherited.get('MediaBox'), ctx);
    if (box) sizes.set(box.join(' '), (sizes.get(box.join(' ')) ?? 0) + 1);
  }
  const usual = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]?.split(' ').map(Number) ?? LETTER;
  const treeRef = ctx.nextRef();
  const kids: PDFRef[] = [];
  const guessedSize: number[] = [];
  const blankPages: number[] = [];
  const partialPages: number[] = [];
  const contentStreams = new Map<PDFRawStream, number[]>();
  pages.forEach((p, i) => {
    const n = i + 1;
    for (const key of INHERITED) if (p.dict.get(PDFName.of(key)) === undefined && p.inherited.has(key)) p.dict.set(PDFName.of(key), p.inherited.get(key)!);
    p.dict.set(PDFName.of('Type'), PDFName.of('Page'));
    p.dict.set(PDFName.of('Parent'), treeRef);
    if (!boxOf(p.dict.get(PDFName.of('MediaBox')), ctx)) {
      p.dict.set(PDFName.of('MediaBox'), ctx.obj(usual));
      guessedSize.push(n);
      problems.add('pageTree');
    }
    const crop = p.dict.get(PDFName.of('CropBox'));
    if (crop !== undefined && !boxOf(crop, ctx)) p.dict.delete(PDFName.of('CropBox'));
    const rotate = deref(p.dict.get(PDFName.of('Rotate')));
    if (rotate !== undefined && !(rotate instanceof PDFNumber && rotate.asNumber() % 90 === 0)) p.dict.delete(PDFName.of('Rotate'));
    if (!(deref(p.dict.get(PDFName.of('Resources'))) instanceof PDFDict)) p.dict.set(PDFName.of('Resources'), ctx.obj({}));
    // Content: drop the parts that are gone; note pages left with nothing.
    const raw = p.dict.get(PDFName.of('Contents'));
    if (raw !== undefined) {
      const list = raw instanceof PDFArray ? raw.asArray() : deref(raw) instanceof PDFArray ? (deref(raw) as PDFArray).asArray() : [raw];
      const kept: PDFRef[] = [];
      let lost = 0;
      for (const c of list) {
        const r = c instanceof PDFRef ? byNum(c) : undefined;
        const s = r && ctx.lookup(r);
        if (r && s instanceof PDFStream) {
          kept.push(r);
          if (s instanceof PDFRawStream) contentStreams.set(s, [...(contentStreams.get(s) ?? []), n]);
        } else {
          lost++;
          if (c instanceof PDFRef) missing.add(c.objectNumber);
        }
      }
      if (!kept.length) {
        p.dict.delete(PDFName.of('Contents'));
        blankPages.push(n);
      } else {
        p.dict.set(PDFName.of('Contents'), kept.length === 1 ? kept[0]! : ctx.obj(kept));
        if (lost) partialPages.push(n);
      }
    }
    kids.push(p.ref);
  });
  ctx.assign(treeRef, ctx.obj({ Type: 'Pages', Kids: kids, Count: pages.length }));
  catalog.set(PDFName.of('Pages'), treeRef);
  catalog.set(PDFName.of('Type'), PDFName.of('Catalog'));

  // Streams that no longer decompress whole: keep what comes out. Page content is cut back to its last
  // whole operator; images and fonts are kept as they are (a reader shows what it can of them).
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const fs = filters(obj.dict);
    const isContent = contentStreams.has(obj);
    const cut = cutStreams.has(obj);
    if (fs.length === 1 && fs[0] === 'FlateDecode') {
      let whole = true;
      let out: Uint8Array;
      try {
        out = unzlibSync(obj.contents);
      } catch {
        const res = inflateAsFarAsPossible(obj.contents);
        out = res.out;
        whole = false;
      }
      if (whole && !cut) continue;
      damagedStreams++;
      if (!isContent) continue;
      for (const n of contentStreams.get(obj)!) if (!partialPages.includes(n)) partialPages.push(n);
      const fixed = PDFRawStream.of(obj.dict, zlibSync(closeContent(out)));
      ctx.assign(ref, fixed);
    } else if (cut) {
      damagedStreams++;
      if (isContent && !fs.length) {
        for (const n of contentStreams.get(obj)!) if (!partialPages.includes(n)) partialPages.push(n);
        ctx.assign(ref, PDFRawStream.of(obj.dict, closeContent(obj.contents)));
      }
    }
  }

  // References to objects that are gone are removed, from dictionaries and arrays alike (a list of
  // annotations or form fields with a hole in it breaks readers).
  // Then keep only what the document still reaches.
  const reached = new Set<string>();
  const fix = (o: PDFObject): PDFObject | undefined => {
    if (o instanceof PDFRef) {
      const r = byNum(o) ?? (ctx.lookup(o) !== undefined ? o : undefined);
      if (!r) {
        missing.add(o.objectNumber);
        return undefined;
      }
      if (!reached.has(r.toString())) {
        reached.add(r.toString());
        const target = ctx.lookup(r);
        if (target) sweep(target);
      }
      return r;
    }
    sweep(o);
    return o;
  };
  const sweep = (o: PDFObject): void => {
    if (o instanceof PDFStream) return sweep(o.dict);
    if (o instanceof PDFDict) {
      for (const [key, value] of o.entries()) {
        const to = fix(value);
        if (to === undefined) o.delete(key);
        else if (to !== value) o.set(key, to);
      }
    } else if (o instanceof PDFArray) {
      for (let i = 0; i < o.size(); i++) {
        const value = o.get(i);
        const to = fix(value);
        if (to === undefined) o.remove(i--);
        else if (to !== value) o.set(i, to);
      }
    }
  };
  fix(rootRef!);
  if (infoRef) fix(infoRef);
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!reached.has(ref.toString())) ctx.delete(ref);
  ctx.trailerInfo.Root = rootRef;
  if (infoRef && reached.has(infoRef.toString())) ctx.trailerInfo.Info = infoRef;
  if (version) ctx.header = PDFHeader.forVersion(Number(version[1]), Number(version[2]));

  if (unreadable) problems.add('objects');
  if (damagedStreams) problems.add('streams');
  if (missing.size) problems.add('missingObjects');

  // Nothing a strict reader would notice: give the file back unchanged (signatures stay valid).
  if (!problems.size) {
    try {
      const info = await inspect(bytes);
      if (!info.missingPages) {
        return {
          bytes: input,
          report: { repaired: false, problems: [], pages: info.pageCount, lostPages: 0, addedPages: 0, blankPages: [], partialPages: [], guessedSize: [], unreadableObjects: 0, damagedStreams: 0, missingObjects: 0, protection },
        };
      }
    } catch {
      /* damaged in a way not named above: repair it all the same */
    }
    problems.add('pageTree');
  }

  // Write it out, then let the normal loader check it and save it compactly.
  const written = await PDFWriter.forContext(ctx, 50).serializeToBuffer();
  let doc: PDFDocument;
  try {
    doc = await load(written);
  } catch (err) {
    throw new HilvanaError('UNREPAIRABLE', { reason: String((err as Error)?.message ?? err).slice(0, 200) });
  }
  const out = await doc.save({ useObjectStreams: true, addDefaultPage: false });
  const count = doc.getPageCount();
  blankPages.sort((a, b) => a - b);
  partialPages.sort((a, b) => a - b);
  return {
    bytes: out,
    report: {
      repaired: true,
      problems: [...problems],
      pages: count,
      ...(declared !== undefined ? { declaredPages: declared } : {}),
      lostPages: declared !== undefined ? Math.max(0, declared - count) : 0,
      addedPages: added,
      blankPages,
      partialPages: partialPages.filter((n) => !blankPages.includes(n)),
      guessedSize,
      unreadableObjects: unreadable,
      damagedStreams,
      missingObjects: missing.size,
      protection,
    },
  };
}
