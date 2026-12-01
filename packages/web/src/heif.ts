/**
 * Reads the HEIF container (ISO/IEC 23008-12) that iPhones and many Android phones use for photos.
 *
 * This file only reads the boxes: which item is the photo, how its tiles are laid out, how it is
 * rotated, mirrored or cropped, and where each tile's HEVC data sits. It decodes nothing. The HEVC
 * data is handed to the decoder the browser already has (heic.ts), so Hilvana ships no HEVC code and
 * no LGPL library.
 */

export type HeifErrorCode = 'NOT_HEIF' | 'HEIF_DAMAGED' | 'HEIF_UNSUPPORTED';

export class HeifError extends Error {
  readonly code: HeifErrorCode;
  constructor(code: HeifErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = 'HeifError';
  }
}

/** One step applied after the tiles are put together, in the order the file lists them. */
export type Transform =
  | { type: 'crop'; x: number; y: number; width: number; height: number }
  /** Counter-clockwise quarter turns, as the file stores them. */
  | { type: 'rotate'; turns: 1 | 2 | 3 }
  /** 'horizontal' flips left and right; 'vertical' flips top and bottom. */
  | { type: 'mirror'; direction: 'horizontal' | 'vertical' };

export interface HevcConfig {
  /** The hvcC record itself, which WebCodecs takes as `description`. */
  record: Uint8Array;
  /** RFC 6381 codec string, e.g. "hvc1.1.6.L93.B0". */
  codec: string;
  /** Bytes before each NAL unit in a sample (1, 2 or 4). */
  lengthSize: number;
}

export interface HeifTile {
  /** Coded data for this tile: NAL units, each preceded by its length. */
  data: Uint8Array;
  config: HevcConfig;
  width: number;
  height: number;
}

export interface HeifImage {
  /** "hvc1" for HEIC; "av01" for AVIF, which the browser decodes natively. */
  codec: 'hvc1' | 'av01';
  /** Size of the assembled image before any transform. */
  width: number;
  height: number;
  /** Grid layout. A plain image is a 1×1 grid. */
  rows: number;
  columns: number;
  /** Tiles in reading order, rows first. Empty for AVIF. */
  tiles: HeifTile[];
  transforms: Transform[];
}

const HEIF_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1', 'mif2', 'avif', 'avis']);

/**
 * True when the bytes start like a HEIF or AVIF file. Cheap: only the ftyp box is read.
 * Same check as `isHeif` in @hilvana/core, copied so the page doesn't load the engine to run it.
 */
export function isHeif(bytes: Uint8Array): boolean {
  if (bytes.length < 16 || fourcc(bytes, 4) !== 'ftyp') return false;
  const size = Math.min(u32(bytes, 0), bytes.length);
  if (size < 16) return false;
  if (HEIF_BRANDS.has(fourcc(bytes, 8))) return true;
  for (let p = 16; p + 4 <= size; p += 4) if (HEIF_BRANDS.has(fourcc(bytes, p))) return true;
  return false;
}

interface Box { type: string; start: number; end: number; body: number }

function u8(b: Uint8Array, p: number): number { return b[p]!; }
function u16(b: Uint8Array, p: number): number { return (b[p]! << 8) | b[p + 1]!; }
function u32(b: Uint8Array, p: number): number { return ((b[p]! << 24) >>> 0) + ((b[p + 1]! << 16) | (b[p + 2]! << 8) | b[p + 3]!); }
function i32(b: Uint8Array, p: number): number { return u32(b, p) | 0; }
function fourcc(b: Uint8Array, p: number): string { return String.fromCharCode(b[p]!, b[p + 1]!, b[p + 2]!, b[p + 3]!); }
function uint(b: Uint8Array, p: number, size: number): number {
  let v = 0;
  for (let i = 0; i < size; i++) v = v * 256 + b[p + i]!;
  return v;
}

function damaged(what: string): never {
  throw new HeifError('HEIF_DAMAGED', `HEIF file is damaged: ${what}`);
}

/** The boxes between `start` and `end`. Throws if one runs past its parent. */
function boxes(b: Uint8Array, start: number, end: number): Box[] {
  const out: Box[] = [];
  let p = start;
  while (p + 8 <= end) {
    let size = u32(b, p);
    const type = fourcc(b, p + 4);
    let body = p + 8;
    if (size === 1) {
      if (p + 16 > end) damaged(`box ${type}`);
      size = uint(b, p + 8, 8);
      body = p + 16;
    } else if (size === 0) {
      size = end - p;
    }
    if (size < body - p || p + size > end) damaged(`box ${type}`);
    out.push({ type, start: p, end: p + size, body });
    p += size;
  }
  return out;
}

function child(b: Uint8Array, parent: Box, type: string, full = false): Box | undefined {
  return boxes(b, parent.body + (full ? 4 : 0), parent.end).find((x) => x.type === type);
}

interface Item { id: number; type: string; hidden: boolean }
interface Location { method: number; base: number; extents: [offset: number, length: number][] }

/**
 * Reads the primary image of a HEIF or AVIF file. Throws HeifError when the file isn't HEIF, is
 * damaged, or uses a layout this reader doesn't handle (overlays, layered images, a sequence with
 * no still image).
 */
export function readHeif(bytes: Uint8Array): HeifImage {
  if (!isHeif(bytes)) throw new HeifError('NOT_HEIF', 'Not a HEIF file');
  const top = boxes(bytes, 0, bytes.length);
  const meta = top.find((x) => x.type === 'meta');
  if (!meta) throw new HeifError('HEIF_UNSUPPORTED', 'This HEIF file has no still image (only a sequence)');
  const inMeta = boxes(bytes, meta.body + 4, meta.end);
  const get = (type: string) => inMeta.find((x) => x.type === type);

  const hdlr = get('hdlr');
  if (!hdlr || fourcc(bytes, hdlr.body + 8) !== 'pict') throw new HeifError('HEIF_UNSUPPORTED', 'This HEIF file has no picture');

  const pitm = get('pitm');
  if (!pitm) damaged('no primary item');
  const primary = u8(bytes, pitm.body) === 0 ? u16(bytes, pitm.body + 4) : u32(bytes, pitm.body + 4);

  const items = readItems(bytes, get('iinf'));
  const locations = readLocations(bytes, get('iloc'));
  const idat = get('idat');
  const { properties, associations } = readProperties(bytes, get('iprp'));
  const refs = readReferences(bytes, get('iref'));

  const itemData = (id: number): Uint8Array => {
    const loc = locations.get(id);
    if (!loc) damaged(`no data for item ${id}`);
    if (loc.method === 2) throw new HeifError('HEIF_UNSUPPORTED', 'Item data built from other items is not supported');
    const origin = loc.method === 1 ? (idat ? idat.body : damaged('no idat')) : 0;
    const limit = loc.method === 1 ? idat!.end : bytes.length;
    const parts = loc.extents.map(([offset, length]) => {
      const from = origin + loc.base + offset;
      const to = length === 0 ? limit : from + length;
      if (from < origin || to > limit || to < from) damaged(`item ${id} points outside the file`);
      return bytes.subarray(from, to);
    });
    if (parts.length === 1) return parts[0]!;
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  };

  const propsOf = (id: number) => (associations.get(id) ?? []).map((i) => properties[i - 1]).filter((p): p is Box => !!p);
  const prop = (id: number, type: string) => propsOf(id).find((p) => p.type === type);
  const size = (id: number): [number, number] => {
    const ispe = prop(id, 'ispe');
    if (!ispe) damaged(`item ${id} has no size`);
    return [u32(bytes, ispe.body + 4), u32(bytes, ispe.body + 8)];
  };

  // An identity item ('iden') only adds transforms to the item it points at; follow the chain.
  // Transforms are listed outermost first, so the base item's own come first when applied.
  const chain: Box[][] = [];
  // A few files mark a thumbnail as the primary item; show the full image it belongs to.
  let id = refs.get(`thmb:${primary}`)?.[0] ?? primary;
  for (let hops = 0; ; hops++) {
    const item = items.get(id);
    if (!item) damaged(`item ${id} is not listed`);
    chain.unshift(propsOf(id));
    if (item.type !== 'iden') break;
    const next = refs.get(`dimg:${id}`)?.[0];
    if (next === undefined || hops > 8) damaged('identity item has no source');
    id = next;
  }
  const item = items.get(id)!;
  const finish = (image: Omit<HeifImage, 'transforms'>): HeifImage => {
    let size: [number, number] = [image.width, image.height];
    const transforms: Transform[] = [];
    for (const props of chain) {
      const step = readTransforms(bytes, props, size);
      transforms.push(...step.transforms);
      size = step.size;
    }
    return { ...image, transforms };
  };

  if (item.type === 'av01') {
    const [width, height] = size(id);
    return finish({ codec: 'av01', width, height, rows: 1, columns: 1, tiles: [] });
  }

  const tileOf = (tileId: number): HeifTile => {
    const t = items.get(tileId);
    if (!t) damaged(`tile ${tileId} is not listed`);
    if (t.type !== 'hvc1') throw new HeifError('HEIF_UNSUPPORTED', `Images coded as "${t.type}" are not supported`);
    const hvcC = prop(tileId, 'hvcC');
    if (!hvcC) damaged(`tile ${tileId} has no decoder configuration`);
    const [width, height] = size(tileId);
    return { data: itemData(tileId), config: hevcConfig(bytes.subarray(hvcC.body, hvcC.end)), width, height };
  };

  if (item.type === 'hvc1') {
    const tile = tileOf(id);
    const [width, height] = size(id);
    return finish({ codec: 'hvc1', width, height, rows: 1, columns: 1, tiles: [tile] });
  }

  if (item.type === 'grid') {
    const data = itemData(id);
    if (data.length < 8) damaged('grid description is too short');
    const flags = u8(data, 1);
    const rows = u8(data, 2) + 1;
    const columns = u8(data, 3) + 1;
    const wide = (flags & 1) === 1;
    if (wide && data.length < 12) damaged('grid description is too short');
    const width = wide ? u32(data, 4) : u16(data, 4);
    const height = wide ? u32(data, 8) : u16(data, 6);
    const ids = refs.get(`dimg:${id}`) ?? [];
    if (ids.length !== rows * columns) damaged(`grid needs ${rows * columns} tiles and lists ${ids.length}`);
    const tiles = ids.map(tileOf);
    const tw = tiles[0]!.width, th = tiles[0]!.height;
    if (tiles.some((t) => t.width !== tw || t.height !== th)) damaged('grid tiles differ in size');
    if (tw * columns < width || th * rows < height) damaged('grid tiles do not cover the image');
    return finish({ codec: 'hvc1', width, height, rows, columns, tiles });
  }

  throw new HeifError('HEIF_UNSUPPORTED', `HEIF images of type "${item.type}" are not supported`);
}

function readItems(b: Uint8Array, iinf: Box | undefined): Map<number, Item> {
  if (!iinf) damaged('no item list');
  const version = u8(b, iinf.body);
  const first = iinf.body + 4 + (version === 0 ? 2 : 4);
  const items = new Map<number, Item>();
  for (const infe of boxes(b, first, iinf.end)) {
    if (infe.type !== 'infe') continue;
    const v = u8(b, infe.body);
    if (v < 2) continue; // versions 0 and 1 describe files, not images
    const flags = uint(b, infe.body + 1, 3);
    const id = v === 2 ? u16(b, infe.body + 4) : u32(b, infe.body + 4);
    const at = infe.body + 4 + (v === 2 ? 2 : 4) + 2;
    if (at + 4 > infe.end) damaged('item entry is too short');
    items.set(id, { id, type: fourcc(b, at), hidden: (flags & 1) === 1 });
  }
  return items;
}

function readLocations(b: Uint8Array, iloc: Box | undefined): Map<number, Location> {
  if (!iloc) damaged('no item locations');
  const version = u8(b, iloc.body);
  let p = iloc.body + 4;
  const sizes = u16(b, p); p += 2;
  const offsetSize = sizes >> 12, lengthSize = (sizes >> 8) & 15, baseSize = (sizes >> 4) & 15;
  const indexSize = version === 1 || version === 2 ? sizes & 15 : 0;
  const count = version < 2 ? u16(b, p) : u32(b, p); p += version < 2 ? 2 : 4;
  const out = new Map<number, Location>();
  for (let i = 0; i < count; i++) {
    if (p > iloc.end) damaged('item locations run past their box');
    const id = version < 2 ? u16(b, p) : u32(b, p); p += version < 2 ? 2 : 4;
    let method = 0;
    if (version === 1 || version === 2) { method = u16(b, p) & 15; p += 2; }
    p += 2; // data_reference_index: always this file
    const base = uint(b, p, baseSize); p += baseSize;
    const extentCount = u16(b, p); p += 2;
    const extents: [number, number][] = [];
    for (let e = 0; e < extentCount; e++) {
      p += indexSize;
      const offset = uint(b, p, offsetSize); p += offsetSize;
      const length = uint(b, p, lengthSize); p += lengthSize;
      extents.push([offset, length]);
    }
    if (p > iloc.end) damaged('item locations run past their box');
    out.set(id, { method, base, extents });
  }
  return out;
}

function readProperties(b: Uint8Array, iprp: Box | undefined): { properties: Box[]; associations: Map<number, number[]> } {
  if (!iprp) damaged('no item properties');
  const inner = boxes(b, iprp.body, iprp.end);
  const ipco = inner.find((x) => x.type === 'ipco');
  if (!ipco) damaged('no property container');
  const properties = boxes(b, ipco.body, ipco.end);
  const associations = new Map<number, number[]>();
  for (const ipma of inner.filter((x) => x.type === 'ipma')) {
    const version = u8(b, ipma.body);
    const flags = uint(b, ipma.body + 1, 3);
    let p = ipma.body + 4;
    const count = u32(b, p); p += 4;
    for (let i = 0; i < count; i++) {
      if (p > ipma.end) damaged('property links run past their box');
      const id = version < 1 ? u16(b, p) : u32(b, p); p += version < 1 ? 2 : 4;
      const n = u8(b, p); p += 1;
      const list = associations.get(id) ?? [];
      for (let k = 0; k < n; k++) {
        const index = flags & 1 ? u16(b, p) & 0x7fff : u8(b, p) & 0x7f;
        p += flags & 1 ? 2 : 1;
        if (index > 0) list.push(index);
      }
      associations.set(id, list);
    }
  }
  return { properties, associations };
}

function readReferences(b: Uint8Array, iref: Box | undefined): Map<string, number[]> {
  const out = new Map<string, number[]>();
  if (!iref) return out;
  const wide = u8(b, iref.body) !== 0;
  for (const ref of boxes(b, iref.body + 4, iref.end)) {
    let p = ref.body;
    const from = wide ? u32(b, p) : u16(b, p); p += wide ? 4 : 2;
    const n = u16(b, p); p += 2;
    const to: number[] = [];
    for (let i = 0; i < n; i++) { to.push(wide ? u32(b, p) : u16(b, p)); p += wide ? 4 : 2; }
    if (p > ref.end) damaged('item reference runs past its box');
    out.set(`${ref.type}:${from}`, [...(out.get(`${ref.type}:${from}`) ?? []), ...to]);
  }
  return out;
}

/** Crop, rotate and mirror, in the order they are listed. Each crop is measured on the image as it stands at that point. */
function readTransforms(b: Uint8Array, props: Box[], start: [number, number]): { transforms: Transform[]; size: [number, number] } {
  const out: Transform[] = [];
  let [w, h] = start;
  for (const p of props) {
    if (p.type === 'clap') {
      const W = w, H = h;
      const frac = (at: number, signed: boolean) => {
        const n = signed ? i32(b, at) : u32(b, at);
        const d = u32(b, at + 4);
        if (!d) damaged('crop has a zero denominator');
        return n / d;
      };
      const cw = frac(p.body, false), ch = frac(p.body + 8, false);
      const ox = frac(p.body + 16, true), oy = frac(p.body + 24, true);
      // Same rounding as libheif and the spec's example: centre plus offset, then half the size.
      const left = Math.max(0, Math.round(ox + (W - 1) / 2 - (cw - 1) / 2));
      const top = Math.max(0, Math.round(oy + (H - 1) / 2 - (ch - 1) / 2));
      const width = Math.min(W - left, Math.round(cw));
      const height = Math.min(H - top, Math.round(ch));
      if (width <= 0 || height <= 0) damaged('crop is empty');
      out.push({ type: 'crop', x: left, y: top, width, height });
      w = width; h = height;
    } else if (p.type === 'irot') {
      const turns = (u8(b, p.body) & 3) as 0 | 1 | 2 | 3;
      if (turns) {
        out.push({ type: 'rotate', turns });
        if (turns !== 2) [w, h] = [h, w];
      }
    } else if (p.type === 'imir') {
      // Axis 0 flips top and bottom, 1 flips left and right: what libheif, Apple and the HEIF
      // conformance files (C042: "vertically mirrored", axis 0) do.
      out.push({ type: 'mirror', direction: (u8(b, p.body) & 1) === 0 ? 'vertical' : 'horizontal' });
    }
  }
  return { transforms: out, size: [w, h] };
}

/** Reads an hvcC record and builds the codec string WebCodecs needs (ISO/IEC 14496-15 Annex E). */
export function hevcConfig(record: Uint8Array): HevcConfig {
  if (record.length < 23) damaged('decoder configuration is too short');
  const b1 = record[1]!;
  const space = b1 >> 6;
  const tier = (b1 >> 5) & 1;
  const profile = b1 & 31;
  // Profile compatibility flags are written in reverse bit order.
  let compat = u32(record, 2), reversed = 0;
  for (let i = 0; i < 32; i++) { reversed = (reversed << 1) | (compat & 1); compat >>>= 1; }
  const constraints = [...record.subarray(6, 12)];
  while (constraints.length && constraints[constraints.length - 1] === 0) constraints.pop();
  const level = record[12]!;
  const parts = [
    'hvc1',
    `${['', 'A', 'B', 'C'][space]}${profile}`,
    (reversed >>> 0).toString(16).toUpperCase(),
    `${tier ? 'H' : 'L'}${level}`,
    ...constraints.map((c) => c.toString(16).toUpperCase()),
  ];
  return { record, codec: parts.join('.'), lengthSize: (record[21]! & 3) + 1 };
}

/**
 * The tile as an Annex B stream (start codes, parameter sets first), which ffmpeg and most
 * decoders outside WebCodecs read. Used by the tests to check the bytes this reader extracts.
 */
export function annexB(tile: HeifTile): Uint8Array {
  const parts: Uint8Array[] = [];
  const start = Uint8Array.of(0, 0, 0, 1);
  const r = tile.config.record;
  let p = 22;
  const arrays = r[p++]!;
  for (let a = 0; a < arrays; a++) {
    p += 1;
    const n = u16(r, p); p += 2;
    for (let i = 0; i < n; i++) {
      const len = u16(r, p); p += 2;
      parts.push(start, r.subarray(p, p + len));
      p += len;
    }
  }
  const d = tile.data, size = tile.config.lengthSize;
  for (let q = 0; q + size <= d.length;) {
    const len = uint(d, q, size); q += size;
    if (q + len > d.length) damaged('tile data is cut short');
    parts.push(start, d.subarray(q, q + len));
    q += len;
  }
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of parts) { out.set(x, at); at += x.length; }
  return out;
}
