import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull, PDFNumber, PDFObject, PDFPage, PDFRef, PDFString } from 'pdf-lib';

/**
 * Internal links and bookmarks across page operations.
 *
 * pdf-lib copies a page with its annotations, but a link's destination names a page object: copying
 * the link copied that page too, as a loose object outside the page tree, so the link pointed at
 * nothing a reader can show. Bookmarks (the document outline) were not copied at all. These helpers
 * read where each link and bookmark goes before pages are copied or removed, and write it back
 * pointing at the page in its new position. A link or bookmark whose page is not in the result is
 * removed and counted, never left broken.
 */

/** What was removed because its page is not in the result. */
export interface LinkReport {
  links: number;
  bookmarks: number;
}

export const emptyLinkReport = (): LinkReport => ({ links: 0, bookmarks: 0 });

interface Target {
  page: PDFRef;
  /** The rest of the destination array: fit type and coordinates. */
  view: PDFObject[];
}

const N = (s: string) => PDFName.of(s);

/** Named destinations: the catalog's /Dests dictionary (PDF 1.1) and the /Names /Dests name tree. */
function namedDestinations(doc: PDFDocument): Map<string, PDFObject> {
  const names = new Map<string, PDFObject>();
  const old = doc.catalog.lookupMaybe(N('Dests'), PDFDict);
  if (old) for (const [key, value] of old.entries()) names.set(key.decodeText(), value);
  const tree = doc.catalog.lookupMaybe(N('Names'), PDFDict)?.lookupMaybe(N('Dests'), PDFDict);
  const seen = new Set<PDFDict>();
  const walk = (node: PDFDict | undefined, depth: number) => {
    if (!node || depth > 32 || seen.has(node)) return;
    seen.add(node);
    const list = node.lookupMaybe(N('Names'), PDFArray);
    if (list) {
      for (let i = 0; i + 1 < list.size(); i += 2) {
        const key = list.lookup(i);
        if (key instanceof PDFString || key instanceof PDFHexString) names.set(key.decodeText(), list.get(i + 1));
      }
    }
    const kids = node.lookupMaybe(N('Kids'), PDFArray);
    if (kids) for (let i = 0; i < kids.size(); i++) walk(kids.lookupMaybe(i, PDFDict), depth + 1);
  };
  walk(tree, 0);
  return names;
}

export class Resolver {
  private named?: Map<string, PDFObject>;
  private readonly pages: PDFRef[];

  constructor(private readonly doc: PDFDocument) {
    this.pages = doc.getPages().map((p) => p.ref);
  }

  /** A destination value (array, name or string) to its page and view; undefined if it goes nowhere known. */
  destination(value: PDFObject | undefined, depth = 0): Target | undefined {
    if (value === undefined || depth > 4) return undefined;
    const ctx = this.doc.context;
    if (value instanceof PDFRef) return this.destination(ctx.lookup(value), depth + 1);
    if (value instanceof PDFName || value instanceof PDFString || value instanceof PDFHexString) {
      this.named ??= namedDestinations(this.doc);
      const key = value instanceof PDFName ? value.decodeText() : value.decodeText();
      return this.destination(this.named.get(key), depth + 1);
    }
    // A named destination may be a dictionary holding the array under /D.
    if (value instanceof PDFDict) return this.destination(value.get(N('D')), depth + 1);
    if (!(value instanceof PDFArray) || value.size() === 0) return undefined;
    const first = value.get(0);
    let page: PDFRef | undefined;
    if (first instanceof PDFRef) page = first;
    // Some producers write a page index instead of a reference.
    else if (first instanceof PDFNumber) page = this.pages[first.asNumber()];
    if (!page) return undefined;
    const view: PDFObject[] = [];
    for (let i = 1; i < value.size(); i++) {
      const v = value.get(i);
      // Fit types and coordinates are direct; anything else is not a valid view parameter.
      view.push(v instanceof PDFName || v instanceof PDFNumber || v === PDFNull ? v : PDFNull);
    }
    return { page, view };
  }

  /** Where a link annotation or bookmark goes: its /Dest, or a GoTo action's /D. */
  of(dict: PDFDict): Target | undefined {
    const dest = dict.get(N('Dest'));
    if (dest !== undefined) return this.destination(dest);
    const action = dict.lookupMaybe(N('A'), PDFDict);
    if (action?.get(N('S')) === N('GoTo')) return this.destination(action.get(N('D')));
    return undefined;
  }

  /** Whether the dict goes somewhere inside the document (as opposed to a URL or nowhere). */
  isInternal(dict: PDFDict): boolean {
    if (dict.get(N('Dest')) !== undefined) return true;
    return dict.lookupMaybe(N('A'), PDFDict)?.get(N('S')) === N('GoTo');
  }
}

const key = (ref: PDFRef) => ref.toString();

function annotDicts(doc: PDFDocument, page: PDFPage): (PDFDict | undefined)[] {
  const annots = page.node.lookupMaybe(N('Annots'), PDFArray);
  if (!annots) return [];
  return annots.asArray().map((a) => {
    const d = a instanceof PDFRef ? doc.context.lookup(a) : a;
    return d instanceof PDFDict ? d : undefined;
  });
}

/** Points a link at an explicit destination, replacing a named one or a GoTo action. */
function setDestination(dict: PDFDict, page: PDFRef, view: PDFObject[], doc: PDFDocument) {
  dict.delete(N('A'));
  dict.set(N('Dest'), doc.context.obj([page, ...view]) as PDFArray);
}

interface Bookmark {
  title: PDFObject;
  target?: Target;
  open: boolean;
  color?: number[];
  flags?: number;
  children: Bookmark[];
}

function readOutline(doc: PDFDocument, resolver: Resolver): Bookmark[] {
  const root = doc.catalog.lookupMaybe(N('Outlines'), PDFDict);
  const seen = new Set<PDFDict>();
  const read = (first: PDFDict | undefined, depth: number): Bookmark[] => {
    const out: Bookmark[] = [];
    for (let item = first, n = 0; item && n < 10_000 && !seen.has(item) && depth < 64; item = item.lookupMaybe(N('Next'), PDFDict), n++) {
      seen.add(item);
      const title = item.lookup(N('Title'));
      const count = item.lookupMaybe(N('Count'), PDFNumber)?.asNumber() ?? 0;
      const color = item.lookupMaybe(N('C'), PDFArray)?.asArray().map((v) => (v instanceof PDFNumber ? v.asNumber() : 0));
      const flags = item.lookupMaybe(N('F'), PDFNumber)?.asNumber();
      out.push({
        title: title instanceof PDFString || title instanceof PDFHexString ? title : PDFString.of(''),
        target: resolver.of(item),
        open: count > 0,
        ...(color?.length === 3 ? { color } : {}),
        ...(flags ? { flags } : {}),
        children: read(item.lookupMaybe(N('First'), PDFDict), depth + 1),
      });
    }
    return out;
  };
  return root ? read(root.lookupMaybe(N('First'), PDFDict), 0) : [];
}

/**
 * Writes bookmarks whose pages are in `pageOf`, re-pointed, under a new /Outlines. A bookmark whose page
 * is gone is dropped unless it has children that stay (then it stays as a heading). Returns how many
 * bookmarks were dropped.
 */
function writeOutline(doc: PDFDocument, items: Bookmark[], pageOf: (item: Bookmark) => PDFRef | undefined): number {
  let dropped = 0;
  type Kept = { item: Bookmark; page?: PDFRef; children: Kept[] };
  const filter = (list: Bookmark[]): Kept[] => {
    const kept: Kept[] = [];
    for (const item of list) {
      const children = filter(item.children);
      const page = item.target ? pageOf(item) : undefined;
      if (item.target && !page && !children.length) {
        dropped++;
        continue;
      }
      // A bookmark that pointed inside the document but could not be resolved has nothing to point at.
      kept.push({ item, page, children });
    }
    return kept;
  };
  const tree = filter(items);
  doc.catalog.delete(N('Outlines'));
  if (!tree.length) return dropped;
  const ctx = doc.context;
  const visible = (list: Kept[]): number => list.reduce((n, k) => n + 1 + (k.item.open ? visible(k.children) : 0), 0);
  const rootRef = ctx.nextRef();
  const write = (list: Kept[], parent: PDFRef): { first: PDFRef; last: PDFRef } => {
    const refs = list.map(() => ctx.nextRef());
    list.forEach((k, i) => {
      const dict = ctx.obj({}) as PDFDict;
      dict.set(N('Title'), k.item.title);
      dict.set(N('Parent'), parent);
      if (i > 0) dict.set(N('Prev'), refs[i - 1]!);
      if (i < list.length - 1) dict.set(N('Next'), refs[i + 1]!);
      if (k.page) dict.set(N('Dest'), ctx.obj([k.page, ...k.item.target!.view]) as PDFArray);
      if (k.item.color) dict.set(N('C'), ctx.obj(k.item.color));
      if (k.item.flags) dict.set(N('F'), PDFNumber.of(k.item.flags));
      if (k.children.length) {
        const { first, last } = write(k.children, refs[i]!);
        dict.set(N('First'), first);
        dict.set(N('Last'), last);
        dict.set(N('Count'), PDFNumber.of(k.item.open ? visible(k.children) : -k.children.length));
      }
      ctx.assign(refs[i]!, dict);
    });
    return { first: refs[0]!, last: refs[refs.length - 1]! };
  };
  const { first, last } = write(tree, rootRef);
  ctx.assign(rootRef, ctx.obj({ Type: 'Outlines', First: first, Last: last, Count: visible(tree) }));
  doc.catalog.set(N('Outlines'), rootRef);
  return dropped;
}

/** What `prepareCopy` read from a source document, to apply after its pages are copied. */
export interface LinkPlan {
  resolver: Resolver;
  /** Per source page index, the links found on it: annotation position and target. */
  links: Map<number, { index: number; target?: Target }[]>;
  /** Per source page index, the positions of annotations that pointed back at their page with /P. */
  owners: Map<number, number[]>;
  bookmarks: Bookmark[];
  pageMode?: PDFName;
}

/**
 * Reads the links on the pages about to be copied and the source's bookmarks, then removes from those
 * links (in the loaded source, which is a throwaway copy) everything that names another page, so copying
 * does not drag pages along. Call before `copyPages`, then `finishCopy` with the copied pages.
 */
export function prepareCopy(src: PDFDocument, indices: number[]): LinkPlan {
  const resolver = new Resolver(src);
  const links = new Map<number, { index: number; target?: Target }[]>();
  const owners = new Map<number, number[]>();
  const bookmarks = readOutline(src, resolver);
  const pages = src.getPages();
  for (const i of new Set(indices)) {
    const found: { index: number; target?: Target }[] = [];
    const own: number[] = [];
    annotDicts(src, pages[i]!).forEach((dict, index) => {
      if (!dict) return;
      if (dict.get(N('P')) !== undefined) {
        own.push(index);
        dict.delete(N('P'));
      }
      if (!resolver.isInternal(dict)) return;
      found.push({ index, target: resolver.of(dict) });
      dict.delete(N('Dest'));
      dict.delete(N('A'));
    });
    if (found.length) links.set(i, found);
    if (own.length) owners.set(i, own);
  }
  const pageMode = src.catalog.lookupMaybe(N('PageMode'), PDFName);
  return { resolver, links, owners, bookmarks, ...(pageMode ? { pageMode } : {}) };
}

/**
 * Points the copied links at the copied pages. `copies[k]` is the copy of source page `indices[k]`. A link
 * whose page was not copied is removed and counted. Returns the map from source page to its first copy,
 * for the bookmarks.
 */
export function finishCopy(src: PDFDocument, out: PDFDocument, plan: LinkPlan, indices: number[], copies: PDFPage[], report: LinkReport): (ref: PDFRef) => PDFRef | undefined {
  const srcPages = src.getPages();
  const map = new Map<string, PDFRef>();
  indices.forEach((i, k) => {
    const from = key(srcPages[i]!.ref);
    if (!map.has(from)) map.set(from, copies[k]!.ref);
  });
  const pageOf = (ref: PDFRef) => map.get(key(ref));
  indices.forEach((i, k) => {
    const copy = copies[k]!;
    const annots = copy.node.lookupMaybe(N('Annots'), PDFArray);
    if (!annots) return;
    const dicts = annotDicts(out, copy);
    for (const index of plan.owners.get(i) ?? []) dicts[index]?.set(N('P'), copy.ref);
    const remove: number[] = [];
    for (const { index, target } of plan.links.get(i) ?? []) {
      const dict = dicts[index];
      const page = target ? pageOf(target.page) : undefined;
      if (dict && page) setDestination(dict, page, target!.view, out);
      else remove.push(index);
    }
    for (const index of remove.sort((a, b) => b - a)) annots.remove(index);
    report.links += remove.length;
  });
  return pageOf;
}

/** Writes the bookmarks of one or more sources (merged in order) into `out`. */
export function finishBookmarks(out: PDFDocument, sources: { plan: LinkPlan; pageOf: (ref: PDFRef) => PDFRef | undefined }[], report: LinkReport) {
  const items: Bookmark[] = [];
  // Every source's page refs live in its own document; rewrite each tree's targets to the output pages first.
  const lookup = new Map<Bookmark, PDFRef | undefined>();
  const tag = (list: Bookmark[], pageOf: (ref: PDFRef) => PDFRef | undefined) => {
    for (const b of list) {
      lookup.set(b, b.target ? pageOf(b.target.page) : undefined);
      tag(b.children, pageOf);
    }
  };
  for (const { plan, pageOf } of sources) {
    tag(plan.bookmarks, pageOf);
    items.push(...plan.bookmarks);
  }
  if (!items.length) return;
  report.bookmarks += writeOutline(out, items, (b) => lookup.get(b));
  const mode = sources.find((s) => s.plan.pageMode)?.plan.pageMode;
  if (mode && out.catalog.has(N('Outlines'))) out.catalog.set(N('PageMode'), mode);
}

/**
 * After pages were removed from a document in place: removes links that went to a removed page and
 * rewrites the bookmarks without the ones whose page is gone. `removed` holds the removed pages' refs.
 */
export function pruneAfterRemoval(doc: PDFDocument, resolver: Resolver, removed: Set<string>, report: LinkReport) {
  for (const page of doc.getPages()) {
    const annots = page.node.lookupMaybe(N('Annots'), PDFArray);
    if (!annots) continue;
    const dicts = annotDicts(doc, page);
    for (let i = dicts.length - 1; i >= 0; i--) {
      const dict = dicts[i];
      if (!dict || !resolver.isInternal(dict)) continue;
      const target = resolver.of(dict);
      if (target && removed.has(key(target.page))) {
        annots.remove(i);
        report.links++;
      }
    }
  }
  if (!doc.catalog.has(N('Outlines'))) return;
  const bookmarks = readOutline(doc, resolver);
  report.bookmarks += writeOutline(doc, bookmarks, (b) => (b.target && !removed.has(key(b.target.page)) ? b.target.page : undefined));
}

export function resolverFor(doc: PDFDocument): Resolver {
  return new Resolver(doc);
}
