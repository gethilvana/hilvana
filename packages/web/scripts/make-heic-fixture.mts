// Puts the tiles from heic-tiles.py in one HEIF grid, the way iPhones store photos, with a quarter
// turn like a portrait photo. Writes e2e/fixtures/foto.heic and test/fixtures/heic-tile.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { readHeif } from '../src/heif.ts';
import { writeHeif } from '../test/heif-writer.ts';

const dir = process.argv[2]!;
const tiles = [0, 1, 2, 3].map((i) => readHeif(new Uint8Array(readFileSync(`${dir}/tile${i}.heic`))).tiles[0]!);
const hvcC = tiles[0]!.config.record;
for (const t of tiles) if (Buffer.compare(Buffer.from(t.config.record), Buffer.from(hvcC)) !== 0) throw new Error('tiles use different parameter sets');
const heic = writeHeif({
  hvcC, tiles: tiles.map((t) => t.data), tileWidth: 128, tileHeight: 96,
  grid: { rows: 2, columns: 2, width: 240, height: 180 },
  transforms: [{ irot: 3 }],
});
writeFileSync('e2e/fixtures/foto.heic', heic);
mkdirSync('test/fixtures', { recursive: true });
writeFileSync('test/fixtures/heic-tile.json', JSON.stringify({ hvcC: Buffer.from(hvcC).toString('base64'), tile: Buffer.from(tiles[0]!.data).toString('base64') }) + '\n');
console.log('foto.heic', heic.length, 'bytes; codec', tiles[0]!.config.codec);
