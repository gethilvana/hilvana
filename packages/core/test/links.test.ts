/**
 * Internal links and bookmarks through page operations (QA report of 6 December 2026, HIL-01): after
 * reordering, merging or splitting, a link pointed at a copy of its page outside the page tree, and the
 * bookmarks were gone.
 */
import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef, PDFString, StandardFonts } from 'pdf-lib';
import { emptyLinkReport, merge, removePages, selectPages, split } from '@hilvana/core';
import { makePdf } from './helpers.js';

/**
 * Three pages labelled "Pagina 1..3". Page 1 has a web link and three internal links: an explicit
 * destination to page 2, a named destination (name tree) to page 3 and a GoTo action to page 3.
 * Bookmarks: "Uno" → 1, "Dos" → 2 with a child "Tres" → 3.
 */
async function linked(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = [1, 2, 3].map((n) => {
    const p = doc.addPage([300, 400]);
    p.drawText(`Pagina ${n}`, { x: 40, y: 340, size: 18, font });
    return p;
  });
  const ctx = doc.context;
  const rect = (y: number) => [40, y, 200, y + 15];
  const annots = [
    ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: rect(300), A: { S: 'URI', URI: PDFString.of('https://example.com/') } }),
    ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: rect(270), Dest: [pages[1]!.ref, 'XYZ', 0, 400, null] }),
    ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: rect(240), Dest: PDFString.of('tercera') }),
    ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: rect(210), A: { S: 'GoTo', D: [pages[2]!.ref, 'Fit'] }, P: pages[0]!.ref }),
  ].map((a) => ctx.register(a));
  pages[0]!.node.set(PDFName.of('Annots'), ctx.obj(annots));
  doc.catalog.set(PDFName.of('Names'), ctx.obj({ Dests: ctx.register(ctx.obj({ Names: [PDFString.of('tercera'), [pages[2]!.ref, 'Fit']] })) }));

  const root = ctx.nextRef();
  const [uno, dos, tres] = [ctx.nextRef(), ctx.nextRef(), ctx.nextRef()];
  ctx.assign(uno, ctx.obj({ Title: PDFHexString.fromText('Uno'), Parent: root, Next: dos, Dest: [pages[0]!.ref, 'Fit'] }));
  ctx.assign(dos, ctx.obj({ Title: PDFHexString.fromText('Dos'), Parent: root, Prev: uno, First: tres, Last: tres, Count: 1, Dest: [pages[1]!.ref, 'Fit'] }));
  ctx.assign(tres, ctx.obj({ Title: PDFHexString.fromText('Tres'), Parent: dos, A: { S: 'GoTo', D: [pages[2]!.ref, 'Fit'] } }));
  ctx.assign(root, ctx.obj({ Type: 'Outlines', First: uno, Last: dos, Count: 3 }));
  doc.catalog.set(PDFName.of('Outlines'), root);
  doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
  return doc.save();
}

/** As a reader sees it (pdf.js): each page's label, its links, and the bookmarks, with 1-based pages. */
async function read(bytes: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  const target = async (dest: unknown): Promise<number | undefined> => {
    const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(explicit)) return undefined;
    const ref = explicit[0];
    try {
      return typeof ref === 'number' ? ref + 1 : (await doc.getPageIndex(ref)) + 1;
    } catch {
      return -1; // a page the reader cannot find: a broken link
    }
  };
  const pages: { label: string; links: (number | string | undefined)[] }[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const text = (await page.getTextContent()).items.map((t) => ('str' in t ? t.str : '')).join('');
    const links: (number | string | undefined)[] = [];
    for (const a of await page.getAnnotations()) {
      if (a.subtype !== 'Link') continue;
      links.push(a.url ? a.url : await target(a.dest));
    }
    pages.push({ label: text, links });
  }
  const outline: string[] = [];
  const walk = async (items: { title: string; dest: unknown; items: unknown[] }[] | null, depth: number) => {
    for (const it of items ?? []) {
      outline.push(`${'  '.repeat(depth)}${it.title} → ${await target(it.dest)}`);
      await walk(it.items as never, depth + 1);
    }
  };
  await walk(await doc.getOutline(), 0);
  return { pages, outline };
}

describe('links and bookmarks across page operations', () => {
  it('reordering keeps every link and bookmark on its page', async () => {
    const report = emptyLinkReport();
    const out = await read(await selectPages(await linked(), '3,1,2', report));
    expect(out.pages.map((p) => p.label)).toEqual(['Pagina 3', 'Pagina 1', 'Pagina 2']);
    // Page 1 is now second; its links go to page 2 (now 3) and page 3 (now 1).
    expect(out.pages[1]!.links).toEqual(['https://example.com/', 3, 1, 1]);
    expect(out.outline).toEqual(['Uno → 2', 'Dos → 3', '  Tres → 1']);
    expect(report).toEqual({ links: 0, bookmarks: 0 });
  });

  it('merging keeps links and bookmarks of every document, after the pages before them', async () => {
    const out = await read(await merge([await makePdf(2), await linked()]));
    expect(out.pages).toHaveLength(5);
    expect(out.pages[2]!.links).toEqual(['https://example.com/', 4, 5, 5]);
    expect(out.outline).toEqual(['Uno → 3', 'Dos → 4', '  Tres → 5']);
  });

  it('splitting keeps links inside each part and removes the ones that leave it', async () => {
    const report = emptyLinkReport();
    const [first, last] = await split(await linked(), ['1-2', '3'], report);
    const a = await read(first!);
    expect(a.pages[0]!.links).toEqual(['https://example.com/', 2]);
    expect(a.outline).toEqual(['Uno → 1', 'Dos → 2']);
    const b = await read(last!);
    expect(b.outline).toEqual(['Dos → undefined', '  Tres → 1']);
    // Part 1 lost the two links and the bookmark to page 3; part 2 lost "Uno" ("Dos" stays as its child's heading).
    expect(report).toEqual({ links: 2, bookmarks: 2 });
  });

  it('a bookmark whose page is gone stays as a heading when its children stay', async () => {
    const withHeading = await read(await selectPages(await linked(), '1,3'));
    expect(withHeading.outline).toEqual(['Uno → 1', 'Dos → undefined', '  Tres → 2']);
  });

  it('removing pages removes the links and bookmarks that went to them, and nothing points outside the document', async () => {
    const report = emptyLinkReport();
    const bytes = await removePages(await linked(), '3', report);
    const out = await read(bytes);
    expect(out.pages[0]!.links).toEqual(['https://example.com/', 2]);
    expect(out.outline).toEqual(['Uno → 1', 'Dos → 2']);
    expect(report).toEqual({ links: 2, bookmarks: 1 });
  });

  it('copying pages does not drag along copies of the pages links point to', async () => {
    const doc = await PDFDocument.load(await selectPages(await linked(), '3,1'));
    const pageObjects = [...doc.context.enumerateIndirectObjects()].filter(([, o]) => o instanceof PDFDict && o.get(PDFName.of('Type')) === PDFName.of('Page'));
    expect(pageObjects).toHaveLength(2);
    // Each link's /P is the page it sits on.
    const p = doc.getPage(1);
    const annots = p.node.lookup(PDFName.of('Annots'), PDFArray);
    const withOwner = annots.asArray().map((r) => doc.context.lookup(r as PDFRef, PDFDict).get(PDFName.of('P'))).filter(Boolean);
    expect(withOwner.map(String)).toEqual([p.ref.toString()]);
  });
});
