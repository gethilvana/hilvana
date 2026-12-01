/**
 * Writes small HEIF files for tests: a grid of HEVC tiles with optional crop, rotation and mirror.
 * Test-only; the app never writes HEIF.
 */

export interface WriteOptions {
  /** hvcC record shared by every tile. */
  hvcC: Uint8Array;
  /** Coded tiles (length-prefixed NAL units), rows first. */
  tiles: Uint8Array[];
  tileWidth: number;
  tileHeight: number;
  /** Omit for a single image with no grid. */
  grid?: { rows: number; columns: number; width: number; height: number };
  /** Applied to the primary item, in this order. */
  transforms?: ({ clap: [w: number, h: number, x: number, y: number] } | { irot: number } | { imir: 0 | 1 })[];
  /** Leaves out the box with this type, to make a broken file. */
  drop?: string;
}

const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const u16 = (n: number) => Uint8Array.of(n >> 8, n & 255);
const u32 = (n: number) => Uint8Array.of(n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255);
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const box = (type: string, ...body: Uint8Array[]) => { const b = cat(...body); return cat(u32(b.length + 8), text(type), b); };
const full = (type: string, version: number, flags: number, ...body: Uint8Array[]) =>
  box(type, Uint8Array.of(version, flags >> 16, (flags >> 8) & 255, flags & 255), ...body);

export function writeHeif(o: WriteOptions): Uint8Array {
  const tileIds = o.tiles.map((_, i) => i + 1);
  const gridId = o.grid ? o.tiles.length + 1 : 0;
  const primary = o.grid ? gridId : 1;
  const gridData = o.grid ? cat(Uint8Array.of(0, 0, o.grid.rows - 1, o.grid.columns - 1), u16(o.grid.width), u16(o.grid.height)) : new Uint8Array();
  const payloads = [...o.tiles, ...(o.grid ? [gridData] : [])];

  const props: Uint8Array[] = [
    box('hvcC', o.hvcC),
    full('ispe', 0, 0, u32(o.tileWidth), u32(o.tileHeight)),
  ];
  if (o.grid) props.push(full('ispe', 0, 0, u32(o.grid.width), u32(o.grid.height)));
  const primaryProps: number[] = o.grid ? [3] : [1, 2];
  for (const t of o.transforms ?? []) {
    if ('clap' in t) {
      const [w, h, x, y] = t.clap;
      props.push(box('clap', u32(w), u32(1), u32(h), u32(1), u32(x >>> 0), u32(1), u32(y >>> 0), u32(1)));
    } else if ('irot' in t) props.push(box('irot', Uint8Array.of(t.irot & 3)));
    else props.push(box('imir', Uint8Array.of(t.imir)));
    primaryProps.push(props.length);
  }
  const assoc = (id: number, list: number[]) => cat(u16(id), Uint8Array.of(list.length), Uint8Array.from(list.map((i) => 0x80 | i)));
  const entries = o.grid ? [...tileIds.map((id) => assoc(id, [1, 2])), assoc(gridId, primaryProps)] : [assoc(1, primaryProps)];
  const iprp = box('iprp', box('ipco', ...props), full('ipma', 0, 0, u32(entries.length), ...entries));

  const infe = (id: number, type: string, hidden: boolean) => full('infe', 2, hidden ? 1 : 0, u16(id), u16(0), text(type), Uint8Array.of(0));
  const infes = [...tileIds.map((id) => infe(id, 'hvc1', !!o.grid)), ...(o.grid ? [infe(gridId, 'grid', false)] : [])];
  const iinf = full('iinf', 0, 0, u16(infes.length), ...infes);
  const iref = o.grid ? full('iref', 0, 0, box('dimg', u16(gridId), u16(tileIds.length), ...tileIds.map(u16))) : new Uint8Array();

  const metaWith = (mdatStart: number) => {
    let at = mdatStart + 8;
    const locs = payloads.map((p, i) => {
      const id = i < o.tiles.length ? tileIds[i]! : gridId;
      const entry = cat(u16(id), u16(0), u16(1), u32(at), u32(p.length));
      at += p.length;
      return entry;
    });
    const iloc = full('iloc', 0, 0, Uint8Array.of(0x44, 0x00), u16(locs.length), ...locs);
    const children: [string, Uint8Array][] = [
      ['hdlr', full('hdlr', 0, 0, u32(0), text('pict'), new Uint8Array(12), Uint8Array.of(0))],
      ['pitm', full('pitm', 0, 0, u16(primary))],
      ['iinf', iinf], ['iref', iref], ['iprp', iprp], ['iloc', iloc],
    ];
    return full('meta', 0, 0, ...children.filter(([type]) => type !== o.drop).map(([, b]) => b));
  };
  const ftyp = box('ftyp', text('heic'), u32(0), text('mif1'), text('heic'));
  const mdatStart = ftyp.length + metaWith(0).length;
  return cat(ftyp, metaWith(mdatStart), box('mdat', ...payloads));
}
