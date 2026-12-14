/**
 * Page-level cleanup: crop pages, flatten forms and annotations into the page, and sanitize a file
 * (scripts, attachments, external links). Everything runs on the device with pdf-lib; crop's automatic
 * mode reads where pages draw with pdf.js (see contentBoxes in kdp.ts).
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFStream,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib';
import { HilvanaError } from './errors.js';
import { contentBoxes } from './kdp.js';
import { dropSignatures, load } from './operations.js';
import { parsePageRange } from './pages.js';

type Rect = [number, number, number, number]; // x0, y0, x1, y1

/** Annotation flags (PDF 32000 §12.5.3). */
const HIDDEN = 2;
const NO_VIEW = 32;

async function saveDoc(doc: PDFDocument): Promise<Uint8Array> {
  dropSignatures(doc);
  return doc.save({ useObjectStreams: true });
}

// ---------------------------------------------------------------- crop

/** Smallest page side crop leaves, in points (half an inch). */
export const MIN_CROPPED_SIDE = 36;

export interface CropOptions {
  /** Margins to cut, in points, measured on the page as it is shown (after its rotation). */
  margins?: { top?: number; right?: number; bottom?: number; left?: number };
  /** Cut each page to what it draws, plus `padding` points. Blank pages are left as they are. */
  auto?: boolean;
  /** Space kept around the content in automatic mode, in points. Default 9 (about 3 mm). */
  padding?: number;
  /** Page range; defaults to every page. */
  pages?: string;
}

export interface CropReport {
  /** Pages whose visible area changed (1-based). */
  cropped: number[];
  /** Pages left as they were because they draw nothing (automatic mode). */
  blank: number[];
  /** Pages left as they were because their content could not be measured (automatic mode, damaged pages). */
  unmeasured: number[];
}

/**
 * Crops pages: the page size becomes the new area (MediaBox and CropBox), as Smallpdf and iLovePDF do.
 * What falls outside is hidden, not deleted: it stays in the file. Redaction is what deletes content.
 */
export async function crop(bytes: Uint8Array, opts: CropOptions): Promise<{ bytes: Uint8Array; report: CropReport }> {
  const m = opts.margins;
  if (!!opts.auto === !!m) throw new HilvanaError('INVALID_ARGUMENT', { crop: 'margins or auto, one of them' });
  if (m && Object.values(m).some((v) => v !== undefined && (!Number.isFinite(v) || v < 0))) throw new HilvanaError('INVALID_ARGUMENT', { margins: JSON.stringify(m) });
  const doc = await load(bytes);
  const targets = parsePageRange(opts.pages ?? 'all', doc.getPageCount());
  const boxes = opts.auto ? await contentBoxes(bytes, doc.getPageCount()) : [];
  const pad = opts.padding ?? 9;
  const report: CropReport = { cropped: [], blank: [], unmeasured: [] };
  for (const i of targets) {
    const page = doc.getPage(i);
    const b = page.getCropBox();
    const base: Rect = [b.x, b.y, b.x + b.width, b.y + b.height];
    let next: Rect;
    if (opts.auto) {
      // Form fields and comments are drawn by the viewer, not by the page: they count as content too.
      if (boxes[i] === null) { report.unmeasured.push(i + 1); continue; }
      const c = unite(boxes[i] ?? undefined, ...annotationRects(doc, page));
      if (!c) { report.blank.push(i + 1); continue; }
      next = [Math.max(base[0], c[0] - pad), Math.max(base[1], c[1] - pad), Math.min(base[2], c[2] + pad), Math.min(base[3], c[3] + pad)];
      next = atLeast(next, base, MIN_CROPPED_SIDE);
    } else {
      const side = boxSides(page.getRotation().angle, m!);
      next = [base[0] + side.left, base[1] + side.bottom, base[2] - side.right, base[3] - side.top];
    }
    // Margins that eat the page are a mistake; a page already smaller than the minimum (a label, a strip) is not.
    if (!opts.auto && (next[2] - next[0] < MIN_CROPPED_SIDE || next[3] - next[1] < MIN_CROPPED_SIDE)) throw new HilvanaError('CROP_TOO_SMALL', { page: i + 1 });
    if (next.every((v, k) => Math.abs(v - base[k]!) < 0.01)) continue;
    const [x0, y0, x1, y1] = next;
    page.setMediaBox(x0, y0, x1 - x0, y1 - y0);
    page.setCropBox(x0, y0, x1 - x0, y1 - y0);
    // Print boxes describe the old page; they follow the new one.
    for (const key of ['TrimBox', 'BleedBox', 'ArtBox']) {
      if (page.node.has(PDFName.of(key))) page.node.set(PDFName.of(key), doc.context.obj([x0, y0, x1, y1]));
    }
    report.cropped.push(i + 1);
  }
  return { bytes: await saveDoc(doc), report };
}

function unite(...rects: (Rect | undefined)[]): Rect | undefined {
  const rs = rects.filter((r): r is Rect => !!r && r[2] > r[0] && r[3] > r[1]);
  if (!rs.length) return undefined;
  return [Math.min(...rs.map((r) => r[0])), Math.min(...rs.map((r) => r[1])), Math.max(...rs.map((r) => r[2])), Math.max(...rs.map((r) => r[3]))];
}

/** Grows a box around its center to at least `min` points a side, without leaving `bounds`. */
function atLeast(r: Rect, bounds: Rect, min: number): Rect {
  const grow = (lo: number, hi: number, blo: number, bhi: number): [number, number] => {
    if (hi - lo >= min || bhi - blo <= min) return hi - lo >= min ? [lo, hi] : [blo, bhi];
    const mid = (lo + hi) / 2;
    let a = mid - min / 2, b = mid + min / 2;
    if (a < blo) { b += blo - a; a = blo; }
    if (b > bhi) { a -= b - bhi; b = bhi; }
    return [a, b];
  };
  const [x0, x1] = grow(r[0], r[2], bounds[0], bounds[2]);
  const [y0, y1] = grow(r[1], r[3], bounds[1], bounds[3]);
  return [x0, y0, x1, y1];
}

/** Rectangles of a page's visible annotations (fields, comments, stamps), pop-ups and hidden ones aside. */
export function annotationRects(doc: PDFDocument, page: PDFPage): Rect[] {
  const annots = page.node.Annots();
  const out: Rect[] = [];
  for (let k = 0; k < (annots?.size() ?? 0); k++) {
    const a = doc.context.lookup(annots!.get(k));
    if (!(a instanceof PDFDict) || a.lookup(PDFName.of('Subtype'))?.toString() === '/Popup') continue;
    if (((a.lookup(PDFName.of('F')) as PDFNumber | undefined)?.asNumber() ?? 0) & (HIDDEN | NO_VIEW)) continue;
    const r = a.lookup(PDFName.of('Rect'));
    if (!(r instanceof PDFArray) || r.size() < 4) continue;
    const v = r.asArray().map((x) => (doc.context.lookup(x) as PDFNumber).asNumber?.() ?? 0);
    out.push([Math.min(v[0]!, v[2]!), Math.min(v[1]!, v[3]!), Math.max(v[0]!, v[2]!), Math.max(v[1]!, v[3]!)]);
  }
  return out;
}

/** Margins given on the page as shown, mapped to the sides of the page as stored (before /Rotate). */
function boxSides(angle: number, m: NonNullable<CropOptions['margins']>) {
  const t = m.top ?? 0, r = m.right ?? 0, b = m.bottom ?? 0, l = m.left ?? 0;
  switch (((Math.round(angle / 90) * 90) % 360 + 360) % 360) {
    case 90: return { left: t, top: r, right: b, bottom: l };
    case 180: return { left: r, top: b, right: l, bottom: t };
    case 270: return { right: t, bottom: r, left: b, top: l };
    default: return { left: l, top: t, right: r, bottom: b };
  }
}

// ---------------------------------------------------------------- flatten

export interface FlattenOptions {
  /** Form fields become part of the page. Default true. */
  forms?: boolean;
  /** Comments, highlights, stamps and drawings become part of the page. Default true. */
  annotations?: boolean;
}

export interface FlattenReport {
  /** Form field widgets drawn into the page. */
  fields: number;
  /** Annotations drawn into the page. */
  annotations: number;
  /** Annotations removed without drawing: hidden ones, or pop-up windows of comments that were drawn. */
  removed: number;
  /** Annotations left as they were, because flattening would change what the person sees:
   *  `noAppearance`: no appearance stream to draw (a reader draws its own, and Hilvana cannot copy it);
   *  `notes`: sticky notes, attachments and sounds, whose content only shows when opened. */
  kept: { noAppearance: number; notes: number };
}

/** Annotations whose content is not on the page but opens from an icon: drawing the icon would lose it. */
const OPENS_ON_CLICK = new Set(['/Text', '/FileAttachment', '/Sound', '/Movie', '/Screen', '/RichMedia', '/3D']);

/**
 * Draws form fields and annotations into the page with their own appearance, then removes them, so
 * the result looks the same but can no longer be edited. Links stay, since they draw nothing. Annotations
 * without an appearance cannot be drawn faithfully: they are removed only when hidden or a pop-up.
 */
export async function flatten(bytes: Uint8Array, opts: FlattenOptions = {}): Promise<{ bytes: Uint8Array; report: FlattenReport }> {
  const forms = opts.forms ?? true;
  const annotations = opts.annotations ?? true;
  const doc = await load(bytes);
  const report: FlattenReport = { fields: 0, annotations: 0, removed: 0, kept: { noAppearance: 0, notes: 0 } };
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    const keep: PDFObject[] = [];
    const kept = new Set<PDFDict>();
    const popups: { raw: PDFObject; a: PDFDict }[] = [];
    for (let k = 0; k < annots.size(); k++) {
      const raw = annots.get(k);
      const a = doc.context.lookup(raw);
      if (!(a instanceof PDFDict)) continue;
      const subtype = a.lookup(PDFName.of('Subtype'))?.toString();
      const isWidget = subtype === '/Widget';
      if (subtype === '/Link' || (isWidget ? !forms : !annotations)) { keep.push(raw); kept.add(a); continue; }
      const flags = (a.lookup(PDFName.of('F')) as PDFNumber | undefined)?.asNumber() ?? 0;
      if (subtype === '/Popup') { popups.push({ raw, a }); continue; }
      if (flags & (HIDDEN | NO_VIEW)) { report.removed++; continue; }
      if (!isWidget && OPENS_ON_CLICK.has(subtype ?? '')) { keep.push(raw); kept.add(a); report.kept.notes++; continue; }
      const appearance = appearanceOf(doc, a);
      if (!appearance) {
        if (isWidget) report.removed++;
        else { keep.push(raw); kept.add(a); report.kept.noAppearance++; }
        continue;
      }
      drawAppearance(doc, page, a, appearance);
      if (isWidget) report.fields++; else report.annotations++;
    }
    // A pop-up window stays with the comment it belongs to; it goes when its comment was drawn or removed.
    for (const { raw, a } of popups) {
      const parent = a.lookup(PDFName.of('Parent'));
      if (parent instanceof PDFDict && kept.has(parent)) keep.push(raw);
      else report.removed++;
    }
    if (keep.length) page.node.set(PDFName.of('Annots'), doc.context.obj(keep));
    else page.node.delete(PDFName.of('Annots'));
  }
  if (forms) {
    // The fields are now drawn on the page; the form (and any XFA version of it) goes.
    doc.catalog.delete(PDFName.of('AcroForm'));
  }
  return { bytes: await saveDoc(doc), report };
}

/** The normal appearance stream of an annotation, picking the current state (/AS) when it has several. */
function appearanceOf(doc: PDFDocument, a: PDFDict): PDFRef | PDFStream | undefined {
  const ap = a.lookup(PDFName.of('AP'));
  if (!(ap instanceof PDFDict)) return undefined;
  const nRaw = ap.get(PDFName.of('N'));
  const n = doc.context.lookup(nRaw);
  if (n instanceof PDFStream) return nRaw instanceof PDFRef ? nRaw : n;
  if (n instanceof PDFDict) {
    const as = a.lookup(PDFName.of('AS'));
    if (!(as instanceof PDFName)) return undefined;
    const sRaw = n.get(as);
    const s = doc.context.lookup(sRaw);
    if (s instanceof PDFStream) return sRaw instanceof PDFRef ? sRaw : s;
  }
  return undefined;
}

/** Paints an appearance stream at the annotation's rectangle, as PDF 32000 §12.5.5 places it. */
function drawAppearance(doc: PDFDocument, page: PDFPage, a: PDFDict, appearance: PDFRef | PDFStream) {
  const stream = (appearance instanceof PDFRef ? doc.context.lookup(appearance) : appearance) as PDFStream;
  const nums = (key: string, dict: PDFDict) => {
    const v = dict.lookup(PDFName.of(key));
    return v instanceof PDFArray ? v.asArray().map((x) => (doc.context.lookup(x) as PDFNumber | undefined)?.asNumber?.() ?? 0) : undefined;
  };
  const rect = nums('Rect', a);
  const bbox = nums('BBox', stream.dict);
  if (!rect || rect.length < 4 || !bbox || bbox.length < 4) return;
  const mtx = nums('Matrix', stream.dict) ?? [1, 0, 0, 1, 0, 0];
  const corners = [[bbox[0]!, bbox[1]!], [bbox[2]!, bbox[1]!], [bbox[0]!, bbox[3]!], [bbox[2]!, bbox[3]!]].map(([x, y]) => [mtx[0]! * x! + mtx[2]! * y! + mtx[4]!, mtx[1]! * x! + mtx[3]! * y! + mtx[5]!]);
  const bx0 = Math.min(...corners.map((c) => c[0]!)), bx1 = Math.max(...corners.map((c) => c[0]!));
  const by0 = Math.min(...corners.map((c) => c[1]!)), by1 = Math.max(...corners.map((c) => c[1]!));
  const [rx0, ry0, rx1, ry1] = [Math.min(rect[0]!, rect[2]!), Math.min(rect[1]!, rect[3]!), Math.max(rect[0]!, rect[2]!), Math.max(rect[1]!, rect[3]!)];
  if (bx1 - bx0 <= 0 || by1 - by0 <= 0) return;
  const sx = (rx1 - rx0) / (bx1 - bx0);
  const sy = (ry1 - ry0) / (by1 - by0);
  // Appearance streams are form XObjects; some writers leave out the keys that say so.
  stream.dict.set(PDFName.of('Type'), PDFName.of('XObject'));
  stream.dict.set(PDFName.of('Subtype'), PDFName.of('Form'));
  const ref = appearance instanceof PDFRef ? appearance : doc.context.register(appearance);
  const name = page.node.newXObject('Flat', ref);
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(sx, 0, 0, sy, rx0 - bx0 * sx, ry0 - by0 * sy), drawObject(name), popGraphicsState());
}

// ---------------------------------------------------------------- sanitize

export interface SanitizeOptions {
  /** Scripts and actions that run on their own (open, close, print, page or field events). Default true. */
  javascript?: boolean;
  /** Files embedded in the PDF, and attachment annotations. Default true. */
  attachments?: boolean;
  /** Links and actions that leave the document: web addresses, other files, programs, form submission. Default true. */
  links?: boolean;
}

export interface SanitizeReport {
  javascript: number;
  attachments: number;
  links: number;
}

const SCRIPT_ACTIONS = new Set(['/JavaScript', '/Rendition', '/RichMediaExecute']);
const OUTSIDE_ACTIONS = new Set(['/URI', '/Launch', '/GoToR', '/GoToE', '/SubmitForm', '/ImportData']);

/**
 * Removes what can act on its own or reach outside the document: scripts and automatic actions,
 * embedded files, and links or actions that open web addresses, other files or programs. Removed
 * objects are deleted from the file, not only unlinked. What the page shows does not change.
 */
export async function sanitize(bytes: Uint8Array, opts: SanitizeOptions = {}): Promise<{ bytes: Uint8Array; report: SanitizeReport }> {
  const js = opts.javascript ?? true;
  const files = opts.attachments ?? true;
  const links = opts.links ?? true;
  const doc = await load(bytes);
  const ctx = doc.context;
  const report: SanitizeReport = { javascript: 0, attachments: 0, links: 0 };
  const actionKind = (o: unknown) => {
    const d = ctx.lookup(o as PDFObject);
    return d instanceof PDFDict ? d.lookup(PDFName.of('S'))?.toString() : undefined;
  };
  const dangerous = (o: unknown) => {
    const s = actionKind(o);
    return !!s && ((js && SCRIPT_ACTIONS.has(s)) || (links && OUTSIDE_ACTIONS.has(s)));
  };

  // 1. Annotations: attachment annotations and outside links go, as objects too.
  const removed: PDFRef[] = [];
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    const keep: PDFObject[] = [];
    for (let k = 0; k < annots.size(); k++) {
      const raw = annots.get(k);
      const a = ctx.lookup(raw);
      if (!(a instanceof PDFDict)) { keep.push(raw); continue; }
      const subtype = a.lookup(PDFName.of('Subtype'))?.toString();
      const gone = (files && subtype === '/FileAttachment') || (links && subtype === '/Link' && OUTSIDE_ACTIONS.has(actionKind(a.get(PDFName.of('A'))) ?? ''));
      if (gone) {
        if (subtype === '/Link') report.links++; else report.attachments++;
        if (raw instanceof PDFRef) removed.push(raw);
        continue;
      }
      keep.push(raw);
    }
    if (keep.length) page.node.set(PDFName.of('Annots'), ctx.obj(keep));
    else page.node.delete(PDFName.of('Annots'));
  }
  for (const ref of removed) ctx.delete(ref);

  // 2. Every dictionary in the file: automatic actions (/AA), dangerous /A and /OpenAction.
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    const dicts: PDFDict[] = obj instanceof PDFDict ? [obj] : obj instanceof PDFStream ? [obj.dict] : [];
    // Direct dictionaries in arrays (annotation lists, kids) are visited through their holders below.
    for (const d of dicts) scrubDict(d);
  }
  function scrubDict(d: PDFDict, depth = 0) {
    if (depth > 4) return;
    if (js && d.has(PDFName.of('AA'))) { d.delete(PDFName.of('AA')); report.javascript++; }
    for (const key of ['A', 'OpenAction']) {
      const v = d.get(PDFName.of(key));
      if (v && dangerous(v)) {
        const s = actionKind(v)!;
        d.delete(PDFName.of(key));
        if (SCRIPT_ACTIONS.has(s)) report.javascript++; else report.links++;
      }
    }
    for (const [, v] of d.entries()) if (v instanceof PDFDict) scrubDict(v, depth + 1);
  }

  // 3. Document-level name trees: scripts that run when the file opens, and embedded files.
  const names = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  if (js && names?.has(PDFName.of('JavaScript'))) { names.delete(PDFName.of('JavaScript')); report.javascript++; }
  if (files && names?.has(PDFName.of('EmbeddedFiles'))) names.delete(PDFName.of('EmbeddedFiles'));
  if (files) doc.catalog.delete(PDFName.of('AF'));

  // 4. Delete the objects themselves, so their code or bytes are not left behind in the file.
  const drop: PDFRef[] = [];
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFDict ? obj : obj instanceof PDFStream ? obj.dict : undefined;
    if (!dict) continue;
    const type = dict.lookup(PDFName.of('Type'))?.toString();
    const s = dict.lookup(PDFName.of('S'))?.toString();
    if (files && (type === '/EmbeddedFile' || (type === '/Filespec' && dict.has(PDFName.of('EF'))))) {
      if (type === '/EmbeddedFile') report.attachments++;
      drop.push(ref);
    } else if (js && s && SCRIPT_ACTIONS.has(s)) {
      const code = dict.get(PDFName.of('JS'));
      if (code instanceof PDFRef) drop.push(code);
      drop.push(ref);
    }
  }
  for (const ref of drop) ctx.delete(ref);
  return { bytes: await saveDoc(doc), report };
}

/**
 * What a file carries that sanitize() removes, without changing it: for inspect(). Counts only;
 * no script code, file name or address is returned.
 */
export function activeContent(doc: PDFDocument): { javascript: boolean; attachments: number; externalLinks: number } {
  const ctx = doc.context;
  let javascript = !!doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)?.has(PDFName.of('JavaScript'));
  let attachments = 0;
  let externalLinks = 0;
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFDict ? obj : obj instanceof PDFStream ? obj.dict : undefined;
    if (!dict) continue;
    const type = dict.lookup(PDFName.of('Type'))?.toString();
    const s = dict.lookup(PDFName.of('S'))?.toString();
    if (type === '/EmbeddedFile') attachments++;
    if (s && SCRIPT_ACTIONS.has(s)) javascript = true;
    if (dict.has(PDFName.of('AA'))) javascript = true;
  }
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    for (let k = 0; k < (annots?.size() ?? 0); k++) {
      const a = ctx.lookup(annots!.get(k));
      if (!(a instanceof PDFDict) || a.lookup(PDFName.of('Subtype'))?.toString() !== '/Link') continue;
      const act = ctx.lookup(a.get(PDFName.of('A')) as PDFObject);
      const s = act instanceof PDFDict ? act.lookup(PDFName.of('S'))?.toString() : undefined;
      if (s && OUTSIDE_ACTIONS.has(s)) externalLinks++;
    }
  }
  return { javascript, attachments, externalLinks };
}
