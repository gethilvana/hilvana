/**
 * Pixel measurements for scanned pages: how much ink a page carries (to tell a blank page from one
 * with content) and how far its lines of text lean (to straighten it). Plain arithmetic on gray
 * pixels, with no dependencies, so it runs the same in the browser, in Node and in a Worker.
 */

/** Gray pixels, one byte each (0 black, 255 white), row by row from the top-left corner. */
export interface GrayImage {
  data: Uint8Array;
  width: number;
  height: number;
}

/**
 * Converts decoded pixels (1 gray channel, RGB or RGBA) to gray, averaging blocks of pixels so the
 * longer side is at most `maxSide`. Transparent pixels count as white paper.
 */
export function toGray(data: ArrayLike<number>, width: number, height: number, channels: 1 | 3 | 4, maxSide: number): GrayImage {
  const f = Math.max(1, Math.ceil(Math.max(width, height) / Math.max(1, maxSide)));
  const w = Math.max(1, Math.floor(width / f)), h = Math.max(1, Math.floor(height / f));
  const out = new Uint8Array(w * h);
  const n = f * f;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dy = 0; dy < f; dy++) {
        let i = ((y * f + dy) * width + x * f) * channels;
        for (let dx = 0; dx < f; dx++, i += channels) {
          if (channels === 1) sum += data[i]!;
          else {
            const v = (data[i]! * 299 + data[i + 1]! * 587 + data[i + 2]! * 114) / 1000;
            sum += channels === 4 ? 255 - ((255 - v) * data[i + 3]!) / 255 : v;
          }
        }
      }
      out[y * w + x] = Math.round(sum / n);
    }
  }
  return { data: out, width: w, height: h };
}

/** The gray value below which a fraction `p` of the pixels inside the box fall. */
function percentile(g: GrayImage, box: Box, p: number): number {
  const hist = new Uint32Array(256);
  let total = 0;
  for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) { hist[g.data[y * g.width + x]!]!++; total++; }
  let seen = 0;
  for (let v = 0; v < 256; v++) { seen += hist[v]!; if (seen >= total * p) return v; }
  return 255;
}

interface Box { x0: number; y0: number; x1: number; y1: number }

const inner = (g: GrayImage, margin: number): Box => {
  const mx = Math.round(g.width * margin), my = Math.round(g.height * margin);
  return { x0: mx, y0: my, x1: Math.max(mx + 1, g.width - mx), y1: Math.max(my + 1, g.height - my) };
};

/**
 * The darkness that counts as ink: well below the paper (its 90th percentile, so specks and text do not
 * shift it), and at most halfway to the darkest pixels. Faint show-through from the back of the sheet and
 * scanner noise stay above it. Undefined for dark paper, where ink cannot be told apart.
 */
function inkLevel(g: GrayImage, box: Box): number | undefined {
  const paper = percentile(g, box, 0.9);
  if (paper < 140) return undefined;
  const dark = percentile(g, box, 0.02);
  return Math.min(paper - 80, Math.round((paper + dark) / 2));
}

export interface InkOptions {
  /** Share of each side left out: page edges, scanner shadows and punch holes. Default 0.06. */
  margin?: number;
  /** Marks smaller than this many pixels are dust, not ink. Default 4. */
  minSpeck?: number;
}

/**
 * Share of the page (inside its margins) covered by ink, from 0 to 1. Dust (marks smaller than
 * `minSpeck` pixels) does not count. A page on dark paper, or a dark photograph, counts as full (1):
 * its ink cannot be measured against the paper, and it is certainly not blank.
 */
export function inkRatio(g: GrayImage, opts: InkOptions = {}): number {
  const box = inner(g, opts.margin ?? 0.06);
  const level = inkLevel(g, box);
  if (level === undefined) return 1;
  const bw = box.x1 - box.x0, bh = box.y1 - box.y0;
  const ink = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) ink[y * bw + x] = g.data[(y + box.y0) * g.width + x + box.x0]! <= level ? 1 : 0;
  // Connected marks (4-neighbours); each pixel is visited once.
  const min = opts.minSpeck ?? 4;
  const stack: number[] = [];
  let kept = 0;
  for (let start = 0; start < ink.length; start++) {
    if (ink[start] !== 1) continue;
    ink[start] = 2;
    stack.push(start);
    let size = 0;
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const x = i % bw;
      if (x > 0 && ink[i - 1] === 1) { ink[i - 1] = 2; stack.push(i - 1); }
      if (x < bw - 1 && ink[i + 1] === 1) { ink[i + 1] = 2; stack.push(i + 1); }
      if (i >= bw && ink[i - bw] === 1) { ink[i - bw] = 2; stack.push(i - bw); }
      if (i + bw < ink.length && ink[i + bw] === 1) { ink[i + bw] = 2; stack.push(i + bw); }
    }
    if (size >= min) kept += size;
  }
  return kept / (bw * bh);
}

export interface Skew {
  /** Direction of the lines of text, in pixels (x right, y down): a unit vector. */
  dx: number;
  dy: number;
  /** How far the lines lean from the image's rows or columns, in degrees. */
  degrees: number;
  /** How much sharper the lines show at that angle than on average: 1 means no lines at all. */
  confidence: number;
}

/** Below this, the lines found are too weak to trust (a photograph, a drawing, a near-empty page). */
export const MIN_SKEW_CONFIDENCE = 1.5;

/**
 * How far the lines of text (or table rules) of a scanned page lean, by projection profiles: at the
 * right angle, ink piles up into narrow bands. Looks within ±`maxDegrees` of the image's rows and of its
 * columns (a page scanned sideways). Undefined when there is too little ink, the lines are too weak, or
 * the best angle is at the edge of the search (the page leans more than that, or is not text).
 */
export function estimateSkew(g: GrayImage, maxDegrees = 10): Skew | undefined {
  const box = inner(g, 0.03);
  const level = inkLevel(g, box);
  if (level === undefined) return undefined;
  const xs: number[] = [], ys: number[] = [];
  for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) if (g.data[y * g.width + x]! <= level) { xs.push(x); ys.push(y); }
  if (xs.length < 300) return undefined;
  // A sample is enough: the bands stand out just as clearly.
  const step = Math.max(1, Math.floor(xs.length / 80_000));
  const px: number[] = [], py: number[] = [];
  for (let i = 0; i < xs.length; i += step) { px.push(xs[i]!); py.push(ys[i]!); }
  const span = Math.ceil(Math.hypot(g.width, g.height)) * 2 + 2;
  const bins = new Float64Array(span);
  const score = (u: number[], v: number[], deg: number) => {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    bins.fill(0);
    for (let i = 0; i < u.length; i++) bins[Math.round(v[i]! * c - u[i]! * s) + (span >> 1)]!++;
    let sum = 0;
    for (let i = 0; i < span; i++) sum += bins[i]! * bins[i]!;
    return sum;
  };
  const search = (u: number[], v: number[]) => {
    const coarse: { deg: number; s: number }[] = [];
    for (let deg = -maxDegrees; deg <= maxDegrees + 1e-9; deg += 0.5) coarse.push({ deg, s: score(u, v, deg) });
    const best = coarse.reduce((a, b) => (b.s > a.s ? b : a));
    const mean = coarse.reduce((a, b) => a + b.s, 0) / coarse.length;
    let fine = best;
    for (let deg = best.deg - 0.5; deg <= best.deg + 0.5 + 1e-9; deg += 0.05) {
      const s = score(u, v, deg);
      if (s > fine.s) fine = { deg, s };
    }
    return { deg: fine.deg, confidence: fine.s / mean, edge: Math.abs(best.deg) > maxDegrees - 0.25 };
  };
  const rows = search(px, py);
  const cols = search(py, px); // the same search with x and y swapped: lines that run down the image
  const pick = rows.confidence >= cols.confidence ? rows : cols;
  if (pick.edge || pick.confidence < MIN_SKEW_CONFIDENCE) return undefined;
  const a = (pick.deg * Math.PI) / 180;
  // Rows: lines run along (cos a, sin a). Columns: the same with the axes swapped.
  const [dx, dy] = pick === rows ? [Math.cos(a), Math.sin(a)] : [Math.sin(a), Math.cos(a)];
  return { dx, dy, degrees: Math.round(pick.deg * 100) / 100, confidence: pick.confidence };
}
