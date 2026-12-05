import { PDFArray, PDFDict, PDFDocument, PDFName, PDFObject, PDFRef, PDFStream } from 'pdf-lib';

/**
 * Gives every object generation 0. A file edited in place by another tool can hold objects of
 * generation 1 or more (its catalog, say). Saved with object streams, those objects are packed into a
 * stream, where the format allows only generation 0, so the references to them pointed at nothing and
 * readers could not even find the catalog. Each such object gets a new number, and every reference to it
 * is rewritten. Returns how many objects were renumbered.
 */
export function normalizeGenerations(doc: PDFDocument): number {
  const ctx = doc.context;
  if (ctx.trailerInfo.Encrypt) return 0; // encrypted objects are keyed by number and generation
  const moved = new Map<string, PDFRef>();
  for (const [ref] of ctx.enumerateIndirectObjects()) if (ref.generationNumber !== 0) moved.set(ref.toString(), ctx.nextRef());
  if (!moved.size) return 0;
  const swap = (o: unknown) => (o instanceof PDFRef ? moved.get(o.toString()) : undefined);
  const walk = (o: PDFObject | undefined): void => {
    if (o instanceof PDFStream) return walk(o.dict);
    if (o instanceof PDFDict) {
      for (const [key, value] of o.entries()) {
        const to = swap(value);
        if (to) o.set(key, to);
        else walk(value);
      }
    } else if (o instanceof PDFArray) {
      for (let i = 0; i < o.size(); i++) {
        const value = o.get(i);
        const to = swap(value);
        if (to) o.set(i, to);
        else walk(value);
      }
    }
  };
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    walk(obj);
    const to = moved.get(ref.toString());
    if (to) {
      ctx.assign(to, obj);
      ctx.delete(ref);
    }
  }
  const info = ctx.trailerInfo as Record<string, PDFObject | undefined>;
  for (const key of ['Root', 'Info'] as const) {
    const to = swap(info[key]);
    if (to) info[key] = to;
  }
  return moved.size;
}

/**
 * Removes references to objects that no longer exist from page /Annots and the form's /Fields.
 * pdf-lib's form.flatten() deletes the widgets of radio buttons whose kids repeat the field type
 * (/FT, as ReportLab writes them) but leaves them listed on the page: readers then report missing
 * objects. Returns how many references were removed.
 */
export function dropDanglingRefs(doc: PDFDocument): number {
  const ctx = doc.context;
  let removed = 0;
  const prune = (arr: PDFArray | undefined) => {
    if (!arr) return;
    for (let i = arr.size() - 1; i >= 0; i--) {
      const value = arr.get(i);
      if (value instanceof PDFRef && !ctx.lookup(value)) {
        arr.remove(i);
        removed++;
      }
    }
  };
  for (const page of doc.getPages()) {
    const annots = page.node.lookup(PDFName.of('Annots'));
    prune(annots instanceof PDFArray ? annots : undefined);
  }
  const acro = doc.catalog.lookup(PDFName.of('AcroForm'));
  if (acro instanceof PDFDict) {
    const fields = acro.lookup(PDFName.of('Fields'));
    prune(fields instanceof PDFArray ? fields : undefined);
  }
  return removed;
}
