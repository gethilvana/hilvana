import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { HeifError, annexB, hevcConfig, isHeif, readHeif } from '../src/heif';
import { writeHeif, type WriteOptions } from './heif-writer';

// One 128×96 HEVC tile cut from Hilvana's own test picture (scripts/heic-tiles.py).
const fixture = JSON.parse(readFileSync(new URL('./fixtures/heic-tile.json', import.meta.url), 'utf8')) as { hvcC: string; tile: string };
const hvcC = new Uint8Array(Buffer.from(fixture.hvcC, 'base64'));
const tile = new Uint8Array(Buffer.from(fixture.tile, 'base64'));
const photo = new Uint8Array(readFileSync(new URL('../e2e/fixtures/foto.heic', import.meta.url)));

const base: WriteOptions = { hvcC, tiles: [tile], tileWidth: 128, tileHeight: 96 };
const grid = (o: Partial<WriteOptions> = {}): WriteOptions => ({
  ...base,
  tiles: [tile, tile, tile, tile],
  grid: { rows: 2, columns: 2, width: 240, height: 180 },
  ...o,
});

function code(bytes: Uint8Array): string | undefined {
  try { readHeif(bytes); return undefined; } catch (err) { return (err as HeifError).code; }
}

describe('isHeif', () => {
  it('recognizes HEIC and AVIF by their ftyp box', () => {
    expect(isHeif(photo)).toBe(true);
    const avif = Uint8Array.from([0, 0, 0, 20, ...'ftypavif'].map((c) => (typeof c === 'string' ? c.charCodeAt(0) : c)).concat([0, 0, 0, 0, ...'mif1'].map((c) => (typeof c === 'string' ? c.charCodeAt(0) : c))));
    expect(isHeif(avif)).toBe(true);
  });
  it('rejects other files', () => {
    expect(isHeif(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(false);
    expect(isHeif(new TextEncoder().encode('%PDF-1.7\n'))).toBe(false);
    const mp4 = new Uint8Array(24);
    mp4.set([0, 0, 0, 24], 0);
    mp4.set(new TextEncoder().encode('ftypisom'), 4);
    expect(isHeif(mp4)).toBe(false);
  });
});

describe('readHeif', () => {
  it('reads the committed photo: a 2×2 grid turned like a portrait', () => {
    const img = readHeif(photo);
    expect(img).toMatchObject({ codec: 'hvc1', width: 240, height: 180, rows: 2, columns: 2 });
    expect(img.tiles).toHaveLength(4);
    expect(img.tiles[0]).toMatchObject({ width: 128, height: 96 });
    expect(img.transforms).toEqual([{ type: 'rotate', turns: 3 }]);
  });

  it('reads a single image with no grid', () => {
    const img = readHeif(writeHeif(base));
    expect(img).toMatchObject({ width: 128, height: 96, rows: 1, columns: 1, transforms: [] });
    expect([...img.tiles[0]!.data]).toEqual([...tile]);
  });

  it('keeps transforms in file order, measuring each crop on the image as it stands', () => {
    const img = readHeif(writeHeif(grid({ transforms: [{ clap: [100, 80, 0, 0] }, { irot: 1 }, { imir: 1 }, { clap: [40, 20, 0, 0] }] })));
    expect(img.transforms).toEqual([
      { type: 'crop', x: 70, y: 50, width: 100, height: 80 },
      { type: 'rotate', turns: 1 },
      { type: 'mirror', direction: 'horizontal' },
      // After the turn the image is 80×100; the centred 40×20 crop starts at (20, 40).
      { type: 'crop', x: 20, y: 40, width: 40, height: 20 },
    ]);
  });

  it('reads mirror axis 0 as top-to-bottom, like libheif and the HEIF conformance files', () => {
    expect(readHeif(writeHeif({ ...base, transforms: [{ imir: 0 }] })).transforms).toEqual([{ type: 'mirror', direction: 'vertical' }]);
  });

  it('builds the codec string WebCodecs needs', () => {
    expect(readHeif(photo).tiles[0]!.config.codec).toMatch(/^hvc1\.\d+\.[0-9A-F]+\.[LH]\d+(\.[0-9A-F]+)*$/);
    // iPhone photos: Main profile, level 3.1 (example from ISO/IEC 14496-15 Annex E).
    const iphone = new Uint8Array(23);
    iphone.set([1, 0x01, 0x60, 0, 0, 0, 0xb0, 0, 0, 0, 0, 0, 93], 0);
    iphone[21] = 0x0f;
    expect(hevcConfig(iphone)).toMatchObject({ codec: 'hvc1.1.6.L93.B0', lengthSize: 4 });
  });

  it('turns a tile into an Annex B stream with the parameter sets first', () => {
    const stream = annexB(readHeif(photo).tiles[0]!);
    expect([...stream.subarray(0, 4)]).toEqual([0, 0, 0, 1]);
    expect((stream[4]! >> 1) & 63).toBe(32); // VPS
  });

  it('refuses what it cannot read, with a stable code', () => {
    expect(code(new Uint8Array(10))).toBe('NOT_HEIF');
    expect(code(writeHeif({ ...base, drop: 'iloc' }))).toBe('HEIF_DAMAGED');
    expect(code(writeHeif({ ...base, drop: 'pitm' }))).toBe('HEIF_DAMAGED');
    expect(code(writeHeif(grid({ tiles: [tile, tile, tile] })))).toBe('HEIF_DAMAGED');
    expect(code(writeHeif(grid({ grid: { rows: 2, columns: 2, width: 400, height: 180 } })))).toBe('HEIF_DAMAGED');
    // A file cut short in the middle of its boxes.
    expect(code(photo.slice(0, 32))).toBe('HEIF_DAMAGED');
  });

  it('only ever throws HeifError, whatever the bytes', () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: photo.length }),
      fc.array(fc.tuple(fc.nat(photo.length - 1), fc.nat(255)), { maxLength: 6 }),
      (cut, flips) => {
        const bytes = photo.slice(0, cut);
        for (const [at, value] of flips) if (at < bytes.length) bytes[at] = value;
        try {
          const img = readHeif(bytes);
          for (const t of img.tiles) annexB(t);
        } catch (err) {
          expect(err).toBeInstanceOf(HeifError);
        }
      },
    ), { numRuns: 400 });
  });
});
