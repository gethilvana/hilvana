import { PDFArray, PDFDocument, PDFHexString, PDFName, rgb, type PDFImage, type PDFPage, type PDFRef } from 'pdf-lib';
import { FontManager, type Segment } from './fonts.js';
import type { Block, HeaderFooter, Inline, Paragraph, RunStyle, Section, Table } from './model.js';
import type { ParsedDocx } from './parse.js';

const color = (hex: string | undefined) => {
  const n = parseInt(hex && /^[0-9a-f]{6}$/i.test(hex) ? hex : '000000', 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

/** Page numbers for PAGE / NUMPAGES fields while laying out headers and footers. */
interface FieldValues { page?: number; total?: number }

/* ------------------------------------------------------------------ Atoms and lines */

type Atom =
  | { t: 'text'; segs: Segment[]; style: RunStyle; size: number; width: number; space: boolean }
  | { t: 'tab'; style: RunStyle; align?: 'left' | 'center' | 'right' }
  | { t: 'image'; image: Extract<Inline, { kind: 'image' }>; width: number; height: number }
  | { t: 'break'; page: boolean; column: boolean; style: RunStyle }
  | { t: 'note'; blocks: Block[] }
  | { t: 'anchor'; name: string };

type Placed =
  | { kind: 'text'; segs: Segment[]; style: RunStyle; size: number; x: number; width: number; space: boolean }
  | { kind: 'image'; image: Extract<Inline, { kind: 'image' }>; x: number; width: number; height: number };

interface Line {
  items: Placed[];
  width: number;
  /** x where this line starts, relative to the paragraph box. */
  start: number;
  avail: number;
  ascent: number;
  descent: number;
  gap: number;
  height: number;
  baseline: number; // distance from line top to baseline
  forcedEnd: boolean;
  pageBreakAfter: boolean;
  columnBreakAfter: boolean;
  /** Footnotes referenced on this line. */
  notes: Block[][];
  /** Bookmarks that start on this line. */
  anchors: string[];
  label?: { segs: Segment[]; style: RunStyle; x: number };
}

/** Something with a height that can be drawn at a position; the unit of pagination. */
interface Slice {
  height: number;
  draw: (page: PDFPage, x: number, top: number) => void;
  /** Collapses at the top of a page (paragraph spacing). */
  spacer?: boolean;
  breakBefore?: boolean;
  keepWithNext?: boolean;
  /** Table header row. */
  header?: boolean;
  /** Slices to draw first when this slice starts a new page (repeated table headers). */
  repeat?: Slice[];
  /** Footnotes referenced in this slice: they go at the bottom of the same page or column. */
  notes?: Block[][];
  pageBreak?: boolean;
  columnBreak?: boolean;
}

/** Space between the body and the footnotes, with the separator line in its middle. */
const NOTE_GAP = 10;

/** Style for lines that have no text of their own (Word's default). */
const FALLBACK_STYLE: RunStyle = { font: 'Calibri', size: 11, bold: false, italic: false, underline: false, strike: false, color: '000000', caps: false };

export class LayoutEngine {
  private images = new Map<Uint8Array, PDFImage>();
  readonly warnings = new Set<string>();
  /** Only body text records bookmarks and outline entries (headers repeat on every page). */
  private recording = false;
  private dests = new Map<string, { page: PDFPage; x: number; y: number }>();
  private outline: { level: number; title: string; page: PDFPage; y: number }[] = [];
  private outlined = new Set<Paragraph>();
  private internalLinks: { page: PDFPage; name: string; rect: number[] }[] = [];

  constructor(private doc: PDFDocument, private fonts: FontManager, private model: ParsedDocx) {}

  /* --------------------------------------------- preparation (async) */

  async prepare(): Promise<void> {
    const uses: { style: RunStyle; text: string }[] = [];
    const imgs: Extract<Inline, { kind: 'image' }>[] = [];
    const visit = (blocks: Block[] | undefined) => {
      for (const b of blocks ?? []) {
        if (b.type === 'paragraph') {
          if (b.label) uses.push({ style: b.label.style, text: b.label.text });
          for (const i of b.inlines) {
            if (i.kind === 'text') uses.push({ style: i.style, text: i.text.includes('\u0001') ? '0123456789' : i.text });
            else if (i.kind === 'image') imgs.push(i);
            else if (i.kind === 'note') visit(i.blocks);
            else if (i.kind !== 'anchor') uses.push({ style: i.style, text: ' ' });
          }
        } else if (b.type === 'table') {
          for (const r of b.rows) for (const c of r.cells) visit(c.blocks);
        }
      }
    };
    visit(this.model.blocks);
    visit(this.model.header);
    visit(this.model.footer);
    const seen = new Set<Block[] | undefined>([this.model.header, this.model.footer]);
    const once = (b: Block[] | undefined) => { if (!seen.has(b)) { seen.add(b); visit(b); } };
    for (const sec of this.model.sections) for (const hf of [sec, sec.first, sec.even]) { once(hf?.header); once(hf?.footer); }
    for (const note of this.model.endnotes ?? []) visit(note);
    // Paragraphs with no text (only an image, or empty) measure their line with this style.
    uses.push({ style: FALLBACK_STYLE, text: ' ' });
    await this.fonts.prepare(uses);
    for (const img of imgs) {
      if (this.images.has(img.bytes)) continue;
      try {
        this.images.set(img.bytes, img.format === 'png' ? await this.doc.embedPng(img.bytes) : await this.doc.embedJpg(img.bytes));
      } catch {
        this.warnings.add('UNSUPPORTED_IMAGE_FORMAT');
      }
    }
  }

  /* --------------------------------------------- paragraphs */

  private textAtoms(text: string, style: RunStyle, out: Atom[]) {
    const size = style.vertAlign ? style.size * 0.65 : style.size;
    for (const token of text.split(/(\s+)/)) {
      if (!token) continue;
      const space = /^\s+$/.test(token);
      // Every kind of space (tab, no-break, narrow no-break…) is drawn as a plain space: some
      // embedded fonts lack those glyphs, and they look the same.
      const t = space ? token.replace(/\s/g, ' ') : token;
      const segs = this.fonts.segment(t, style);
      const width = segs.reduce((w, s) => w + s.font.widthOfTextAtSize(s.text, size), 0);
      out.push({ t: 'text', segs, style, size, width, space });
    }
  }

  private atoms(p: Paragraph, fields: FieldValues): Atom[] {
    const out: Atom[] = [];
    for (const i of p.inlines) {
      if (i.kind === 'text') {
        let text = i.text;
        if (text.includes('\u0001')) {
          text = text.replace(/\u0001(PAGE|NUMPAGES)\u0001/g, (_, f: string) => {
            const v = f === 'PAGE' ? fields.page : fields.total;
            if (v === undefined) this.warnings.add('PAGE_FIELD_IN_BODY');
            return v === undefined ? '' : String(v);
          });
        }
        this.textAtoms(text, i.style, out);
      } else if (i.kind === 'tab') out.push({ t: 'tab', style: i.style, ...(i.align ? { align: i.align } : {}) });
      else if (i.kind === 'break') out.push({ t: 'break', page: i.style.size === -1, column: i.style.size === -2, style: i.style });
      else if (i.kind === 'note') out.push({ t: 'note', blocks: i.blocks });
      else if (i.kind === 'anchor') out.push({ t: 'anchor', name: i.name });
      else if (this.images.has(i.bytes)) out.push({ t: 'image', image: i, width: i.width, height: i.height });
    }
    return out;
  }

  private lineMetrics(line: Line, p: Paragraph, fallback: RunStyle) {
    let ascent = 0, descent = 0, gap = 0;
    const consider = (style: RunStyle) => {
      const m = this.fonts.metrics(style);
      ascent = Math.max(ascent, m.ascent * style.size);
      descent = Math.max(descent, m.descent * style.size);
      gap = Math.max(gap, m.lineGap * style.size);
    };
    for (const it of line.items) {
      if (it.kind === 'text') consider(it.style);
      else ascent = Math.max(ascent, it.height);
    }
    // The list label never makes the line taller (Word sizes the line from the text).
    if (ascent === 0) consider(line.label && !line.items.length ? line.label.style : fallback);
    const natural = ascent + descent + gap;
    const rule = p.style.line;
    let height: number;
    let baseline: number;
    if (rule.rule === 'auto') {
      height = natural * rule.value;
      baseline = ascent + (height - natural);
    } else if (rule.rule === 'exact') {
      height = rule.value;
      baseline = Math.max(0, height - descent - gap);
    } else {
      height = Math.max(rule.value, natural);
      baseline = height - descent - gap;
    }
    Object.assign(line, { ascent, descent, gap, height, baseline });
  }

  private layoutParagraph(p: Paragraph, width: number, fields: FieldValues): Line[] {
    const s = p.style;
    const atoms = this.atoms(p, fields);
    const fallback = p.inlines.find((i): i is Extract<Inline, { kind: 'text' }> => i.kind === 'text')?.style
      ?? p.label?.style ?? FALLBACK_STYLE;
    const lines: Line[] = [];
    const tab = this.model.defaultTab || 36;

    const newLine = (first: boolean): Line => {
      const start = first ? s.indentLeft + s.firstLine : s.indentLeft;
      const avail = Math.max(10, width - s.indentRight - start);
      return { items: [], width: 0, start, avail, ascent: 0, descent: 0, gap: 0, height: 0, baseline: 0, forcedEnd: false, pageBreakAfter: false, columnBreakAfter: false, notes: [], anchors: [] };
    };
    let line = newLine(true);
    if (p.label) {
      // The label sits at the hanging position; text starts at the left indent (or after the label).
      const segs = this.fonts.segment(p.label.text, p.label.style);
      const lw = segs.reduce((w, sg) => w + sg.font.widthOfTextAtSize(sg.text, p.label!.style.size), 0);
      line.label = { segs, style: p.label.style, x: 0 };
      const textStart = Math.max(s.indentLeft, line.start + lw + 3);
      const offset = textStart - line.start;
      line.width = offset;
    }
    let pendingSpaces: Atom[] = [];

    const finish = (forced: boolean, pageBreak = false, columnBreak = false) => {
      // Trailing spaces never count toward the line width.
      while (line.items.length && line.items[line.items.length - 1]!.kind === 'text' && (line.items[line.items.length - 1] as { space: boolean }).space) {
        const sp = line.items.pop() as { width: number };
        line.width -= sp.width;
      }
      line.forcedEnd = forced;
      line.pageBreakAfter = pageBreak;
      line.columnBreakAfter = columnBreak;
      this.lineMetrics(line, p, fallback);
      lines.push(line);
      line = newLine(false);
      pendingSpaces = [];
    };

    const place = (a: Atom) => {
      if (a.t === 'text') {
        line.items.push({ kind: 'text', segs: a.segs, style: a.style, size: a.size, x: line.width, width: a.width, space: a.space });
        line.width += a.width;
      } else if (a.t === 'image') {
        line.items.push({ kind: 'image', image: a.image, x: line.width, width: a.width, height: a.height });
        line.width += a.width;
      }
    };

    // Group atoms into words (consecutive non-space text or images) separated by spaces, tabs and breaks.
    let i = 0;
    while (i < atoms.length) {
      const a = atoms[i]!;
      if (a.t === 'break') { finish(true, a.page, a.column); i++; continue; }
      if (a.t === 'note') { line.notes.push(a.blocks); i++; continue; }
      if (a.t === 'anchor') { line.anchors.push(a.name); i++; continue; }
      if (a.t === 'tab') {
        const pos = line.start + line.width;
        let w = 0;
        // A custom stop past this point wins; right and center stops align what follows, up to the next tab.
        // A positional tab aligns to the text area itself (center or right edge), whatever the stops say.
        const stop = a.align ? { pos: a.align === 'center' ? width / 2 : a.align === 'right' ? width : 0, align: a.align } : s.tabs?.find((t) => t.pos > pos + 0.5);
        if (stop) {
          let follow = 0;
          for (let j = i + 1; j < atoms.length; j++) {
            const b = atoms[j]!;
            if (b.t === 'tab' || b.t === 'break') break;
            if (b.t === 'text' || b.t === 'image') follow += b.width;
          }
          const target = stop.align === 'right' ? stop.pos - follow : stop.align === 'center' ? stop.pos - follow / 2 : stop.pos;
          w = target - pos;
        }
        if (a.align) w = Math.max(0, w);
        else if (w < 2) {
          const next = (Math.floor((pos - s.indentLeft) / tab + 1e-6) + 1) * tab + s.indentLeft;
          w = Math.max(next - pos, 2);
        }
        if (line.width + w > line.avail && line.items.length) finish(false);
        line.items.push({ kind: 'text', segs: [], style: a.style, size: a.style.size, x: line.width, width: w, space: false });
        line.width += w;
        pendingSpaces = [];
        i++;
        continue;
      }
      if (a.t === 'text' && a.space) { pendingSpaces.push(a); i++; continue; }
      const word: Atom[] = [];
      while (i < atoms.length) {
        const b = atoms[i]!;
        if ((b.t === 'text' && !b.space) || b.t === 'image') { word.push(b); i++; } else break;
      }
      // Images wider than the column are scaled down to fit.
      for (const w of word) {
        if (w.t === 'image' && w.width > line.avail) {
          const k = line.avail / w.width;
          w.width *= k; w.height *= k;
        }
      }
      const spaceW = pendingSpaces.reduce((acc, sp) => acc + (sp as { width: number }).width, 0);
      const wordW = word.reduce((acc, w) => acc + (w as { width: number }).width, 0);
      if (line.items.length > 0 && line.width + spaceW + wordW > line.avail) {
        finish(false);
      } else {
        pendingSpaces.forEach(place);
      }
      pendingSpaces = [];
      if (wordW > line.avail && word.length) {
        // A single word longer than the line: break it by characters.
        for (const w of word) {
          if (w.t !== 'text') { const ww = w.t === 'image' ? w.width : 0; if (line.width + ww > line.avail && line.items.length) finish(false); place(w); continue; }
          for (const seg of w.segs) {
            for (const ch of seg.text) {
              const cw = seg.font.widthOfTextAtSize(ch, w.size);
              if (line.width + cw > line.avail && line.items.length) finish(false);
              place({ ...w, segs: [{ text: ch, font: seg.font }], width: cw });
            }
          }
        }
      } else word.forEach(place);
    }
    finish(true);
    return lines;
  }

  private drawLine(page: PDFPage, line: Line, p: Paragraph, x0: number, top: number, width: number, first: boolean) {
    const s = p.style;
    if (this.recording) {
      for (const name of line.anchors) if (!this.dests.has(name)) this.dests.set(name, { page, x: x0, y: top });
      if (first && s.outline !== undefined && !this.outlined.has(p)) {
        this.outlined.add(p);
        const title = p.inlines.map((i) => (i.kind === 'text' ? i.text : i.kind === 'tab' || i.kind === 'break' ? ' ' : ''))
          .join('').replace(/\u0001\w+\u0001/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
        if (title) this.outline.push({ level: s.outline, title: p.label ? `${p.label.text} ${title}` : title, page, y: top });
      }
    }
    let offset = 0;
    let extraPerSpace = 0;
    const free = line.avail - line.width;
    if (s.align === 'center') offset = free / 2;
    else if (s.align === 'right') offset = free;
    else if (s.align === 'justify' && !line.forcedEnd) {
      const spaces = line.items.filter((it) => it.kind === 'text' && it.space).length;
      if (spaces > 0 && free > 0) extraPerSpace = free / spaces;
    }
    if (s.shading) page.drawRectangle({ x: x0 + s.indentLeft, y: top - line.height, width: width - s.indentLeft - s.indentRight, height: line.height, color: color(s.shading) });
    const baseY = top - line.baseline;
    if (line.label) {
      let lx = x0 + line.start;
      for (const sg of line.label.segs) {
        page.drawText(sg.text, { x: lx, y: baseY, size: line.label.style.size, font: sg.font, color: color(line.label.style.color) });
        lx += sg.font.widthOfTextAtSize(sg.text, line.label.style.size);
      }
    }
    let shift = 0;
    // Hyperlinks: one clickable area per run of words with the same address on this line.
    const links: { url: string; x1: number; x2: number; top: number; bottom: number }[] = [];
    for (const it of line.items) {
      const x = x0 + line.start + offset + it.x + shift;
      if (it.kind !== 'image' && it.style.link && it.width > 0) {
        const m = this.fonts.metrics(it.style);
        const w = it.width + (it.space ? extraPerSpace : 0);
        const last = links[links.length - 1];
        const top = baseY + m.ascent * it.style.size;
        const bottom = baseY - m.descent * it.style.size;
        if (last && last.url === it.style.link && x - last.x2 < it.style.size) {
          last.x2 = x + w;
          last.top = Math.max(last.top, top);
          last.bottom = Math.min(last.bottom, bottom);
        } else links.push({ url: it.style.link, x1: x, x2: x + w, top, bottom });
      }
      if (it.kind === 'image') {
        const img = this.images.get(it.image.bytes);
        if (img) page.drawImage(img, { x, y: baseY, width: it.width, height: it.height });
        continue;
      }
      const w = it.width + (it.space ? extraPerSpace : 0);
      if (it.space) shift += extraPerSpace;
      const st = it.style;
      const rise = st.vertAlign === 'superscript' ? st.size * 0.33 : st.vertAlign === 'subscript' ? -st.size * 0.14 : 0;
      if (st.highlight) {
        const m = this.fonts.metrics(st);
        page.drawRectangle({ x, y: baseY - m.descent * st.size, width: w, height: (m.ascent + m.descent) * st.size, color: color(st.highlight) });
      }
      let tx = x;
      if (!it.space) {
        for (const sg of it.segs) {
          if (sg.text) page.drawText(sg.text, { x: tx, y: baseY + rise, size: it.size, font: sg.font, color: color(st.color) });
          tx += sg.font.widthOfTextAtSize(sg.text, it.size);
        }
      }
      if (st.underline && it.width > 0) page.drawLine({ start: { x, y: baseY - st.size * 0.12 }, end: { x: x + w, y: baseY - st.size * 0.12 }, thickness: Math.max(0.5, st.size * 0.05), color: color(st.color) });
      if (st.strike && it.width > 0) page.drawLine({ start: { x, y: baseY + st.size * 0.28 }, end: { x: x + w, y: baseY + st.size * 0.28 }, thickness: Math.max(0.5, st.size * 0.05), color: color(st.color) });
    }
    for (const l of links) {
      // Links to a bookmark are resolved once every page exists.
      if (l.url.startsWith('#')) this.internalLinks.push({ page, name: l.url.slice(1), rect: [l.x1, l.bottom, l.x2, l.top] });
      else addLink(page, l.url, [l.x1, l.bottom, l.x2, l.top]);
    }
  }

  private paragraphSlices(p: Paragraph, width: number, fields: FieldValues, prev?: Block, next?: Block): Slice[] {
    const s = p.style;
    const lines = this.layoutParagraph(p, width, fields);
    const slices: Slice[] = [];
    // "Don't add space between paragraphs of the same style" applies on both sides.
    const sameStyleAsPrev = s.contextualSpacing && prev?.type === 'paragraph' && prev.style.styleId === s.styleId;
    const sameStyleAsNext = s.contextualSpacing && next?.type === 'paragraph' && next.style.styleId === s.styleId;
    if (s.spaceBefore > 0 && !sameStyleAsPrev) slices.push({ height: s.spaceBefore, draw: () => {}, spacer: true });
    lines.forEach((line, idx) => {
      slices.push({
        height: line.height,
        draw: (page, x, top) => this.drawLine(page, line, p, x, top, width, idx === 0),
        breakBefore: idx === 0 && s.pageBreakBefore,
        keepWithNext: s.keepNext || idx < lines.length - 1 && lines.length <= 3,
        ...(line.notes.length ? { notes: line.notes } : {}),
      });
      if (line.pageBreakAfter) slices.push({ height: 0, draw: () => {}, pageBreak: true });
      if (line.columnBreakAfter) slices.push({ height: 0, draw: () => {}, columnBreak: true });
    });
    if (s.borderBottom) {
      const bb = s.borderBottom;
      slices.push({ height: bb.width + 2, draw: (page, x, top) => page.drawLine({ start: { x: x + s.indentLeft, y: top - 1 }, end: { x: x + width - s.indentRight, y: top - 1 }, thickness: bb.width, color: color(bb.color) }) });
    }
    if (s.spaceAfter > 0 && !sameStyleAsNext) slices.push({ height: s.spaceAfter, draw: () => {}, spacer: true });
    return slices;
  }

  /* --------------------------------------------- tables */

  private tableSlices(t: Table, width: number, fields: FieldValues): Slice[] {
    let cols = t.columns.length ? [...t.columns] : [];
    const gridCount = Math.max(cols.length, ...t.rows.map((r) => r.cells.reduce((n, c) => n + c.span, 0)));
    if (cols.length < gridCount) {
      const rest = Math.max(0, width - cols.reduce((a, b) => a + b, 0));
      const add = gridCount - cols.length;
      cols = [...cols, ...Array(add).fill(rest / add || width / gridCount)];
    }
    const total = cols.reduce((a, b) => a + b, 0) || width;
    const avail = width - t.indent;
    if (total > avail) cols = cols.map((c) => (c * avail) / total);
    const xs = cols.reduce<number[]>((acc, c) => [...acc, acc[acc.length - 1]! + c], [0]);
    const pad = t.cellPadding;

    return t.rows.map((row, rowIndex) => {
      let gi = 0;
      const cells = row.cells.map((cell) => {
        const x = xs[gi] ?? 0;
        const w = (xs[Math.min(gi + cell.span, xs.length - 1)] ?? width) - x;
        gi += cell.span;
        const content = cell.vMerge === 'continue' ? [] : this.measureBlocks(cell.blocks, Math.max(10, w - pad.left - pad.right), fields);
        const h = content.reduce((a, s) => a + s.height, 0);
        return { cell, x, w, content, h, gridIndex: gi - cell.span };
      });
      const height = Math.max(row.minHeight, ...cells.map((c) => c.h + pad.top + pad.bottom), 6);
      const next = t.rows[rowIndex + 1];
      const notes = cells.flatMap((c) => c.content.flatMap((sl) => sl.notes ?? []));
      return {
        height,
        ...(notes.length ? { notes } : {}),
        header: row.header,
        keepWithNext: row.header,
        draw: (page: PDFPage, x0: number, top: number) => {
          const left = x0 + t.indent;
          for (const c of cells) {
            if (c.cell.shading) page.drawRectangle({ x: left + c.x, y: top - height, width: c.w, height, color: color(c.cell.shading) });
          }
          for (const c of cells) {
            let y = top - pad.top;
            if (c.cell.vAlign === 'center') y -= (height - pad.top - pad.bottom - c.h) / 2;
            else if (c.cell.vAlign === 'bottom') y -= height - pad.top - pad.bottom - c.h;
            for (const s of c.content) { s.draw(page, left + c.x + pad.left, y); y -= s.height; }
          }
          const tableEdge = t.borders ? { width: 0.5, color: t.borderColor } : null;
          for (const c of cells) {
            const xL = left + c.x;
            const xR = xL + c.w;
            const continuesBelow = !!next?.cells.find((n, idx) => {
              let g = 0;
              for (let k = 0; k < idx; k++) g += next.cells[k]!.span;
              return g === c.gridIndex && n.vMerge === 'continue';
            });
            // A side drawn on the cell wins; otherwise the table's borders apply.
            const side = (k: 'top' | 'right' | 'bottom' | 'left') => {
              const own = c.cell.borders?.[k];
              return own === undefined ? tableEdge : own;
            };
            const line = (b: { width: number; color: string } | null, x1: number, y1: number, x2: number, y2: number) => {
              if (b) page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: b.width, color: color(b.color) });
            };
            if (c.cell.vMerge !== 'continue') line(side('top'), xL, top, xR, top);
            if (!continuesBelow) line(side('bottom'), xL, top - height, xR, top - height);
            line(side('left'), xL, top, xL, top - height);
            line(side('right'), xR, top, xR, top - height);
          }
        },
      } satisfies Slice;
    }).map((slice, i, all) => {
      // Rows marked as header repeat at the top of each page the table continues on.
      if (!slice.header) {
        const headers = all.slice(0, all.findIndex((x) => !x.header));
        if (headers.length && i >= headers.length) return { ...slice, repeat: headers };
      }
      return slice;
    });
  }

  /* --------------------------------------------- blocks and pages */

  measureBlocks(blocks: Block[], width: number, fields: FieldValues = {}): Slice[] {
    const out: Slice[] = [];
    let prev: Block | undefined;
    blocks.forEach((b, idx) => {
      if (b.type === 'paragraph') out.push(...this.paragraphSlices(b, width, fields, prev, blocks[idx + 1]));
      else if (b.type === 'table') {
        // Space between a table and the next paragraph comes from that paragraph.
        out.push(...this.tableSlices(b, width, fields));
      } else out.push({ height: 0, draw: () => {}, pageBreak: true });
      prev = b;
    });
    return out;
  }

  /** Measured footnotes, without the space after their last paragraph. */
  private noteSlices(notes: Block[][], width: number): Slice[] {
    return notes.flatMap((n) => this.measureBlocks(n, width).filter((sl, i, arr) => !(sl.spacer && i === arr.length - 1)));
  }

  /** The header and footer of a page: the first page's, an even page's, or the section's. */
  private headerFooter(section: Section, firstOfSection: boolean, pageNumber: number): HeaderFooter {
    if (firstOfSection && section.first) return section.first;
    if (pageNumber % 2 === 0 && section.even) return section.even;
    // Models built without per-section headers (older callers) use the document's.
    return 'header' in section || 'footer' in section ? section : this.model;
  }

  /** Lays out the whole document into new pages of `doc` and returns the page count. */
  render(): number {
    const pages: { page: PDFPage; section: Section; first: boolean }[] = [];
    const sections = this.model.sections;
    sections.forEach((section, sectionIndex) => {
      const setup = section.page;
      const contentWidth = setup.width - setup.margin.left - setup.margin.right;
      const cols = setup.columns && setup.columns.count > 1 ? setup.columns : { count: 1, space: 0 };
      const colWidth = Math.max(36, (contentWidth - cols.space * (cols.count - 1)) / cols.count);
      // Like Word, a header or footer taller than its margin pushes the body down (or up) instead of
      // printing over it. Page-number fields are measured with a stand-in; they do not change height.
      const extent = (blocks: Block[] | undefined) => (blocks
        ? this.measureBlocks(blocks, contentWidth, { page: 1, total: 1 }).filter((sl, i, arr) => !(sl.spacer && i === arr.length - 1)).reduce((a, sl) => a + sl.height, 0)
        : 0);
      const variants = [this.headerFooter(section, false, 1), section.first, section.even].filter((v): v is HeaderFooter => !!v);
      const top = Math.min(setup.height - setup.margin.top, setup.height - this.model.headerDistance - Math.max(...variants.map((v) => extent(v.header))));
      const bottom = Math.max(setup.margin.bottom, this.model.footerDistance + Math.max(...variants.map((v) => extent(v.footer))));
      const slices = this.measureBlocks(section.blocks, colWidth);
      // Endnotes close the document, after a short rule.
      if (sectionIndex === sections.length - 1 && this.model.endnotes?.length) {
        slices.push({ height: NOTE_GAP * 2, draw: (pg, x, t) => pg.drawLine({ start: { x, y: t - NOTE_GAP }, end: { x: x + Math.min(144, colWidth), y: t - NOTE_GAP }, thickness: 0.5, color: rgb(0, 0, 0) }) });
        slices.push(...this.noteSlices(this.model.endnotes, colWidth));
      }

      let page!: PDFPage;
      let col = 0;
      let y = top;
      // Footnotes of the current column, drawn when it is full.
      let areaNotes: Slice[] = [];
      let notesHeight = 0;
      // The part of a long footnote that did not fit: it continues at the bottom of the next column or page.
      let carry: Slice[] = [];
      const colX = () => setup.margin.left + col * (colWidth + cols.space);
      const limit = () => bottom + (areaNotes.length ? notesHeight + NOTE_GAP : 0);
      const flushNotes = () => {
        if (!areaNotes.length) return;
        const x = colX();
        const lineY = bottom + notesHeight + NOTE_GAP / 2;
        page.drawLine({ start: { x, y: lineY }, end: { x: x + Math.min(144, colWidth), y: lineY }, thickness: 0.5, color: rgb(0, 0, 0) });
        let ny = bottom + notesHeight;
        for (const n of areaNotes) { n.draw(page, x, ny); ny -= n.height; }
        areaNotes = [];
        notesHeight = 0;
      };
      const takeCarry = () => {
        areaNotes = carry;
        notesHeight = carry.reduce((a, n) => a + n.height, 0);
        carry = [];
      };
      const newPage = () => {
        if (page) flushNotes();
        page = this.doc.addPage([setup.width, setup.height]);
        pages.push({ page, section, first: !pages.some((p) => p.section === section) });
        col = 0;
        y = top;
        takeCarry();
      };
      const advance = () => {
        if (col < cols.count - 1) { flushNotes(); col++; y = top; takeCarry(); } else newPage();
      };
      newPage();
      const atTop = () => y === top;
      const drawSlice = (s: Slice) => {
        if (s.height > top - bottom) this.warnings.add('CONTENT_TALLER_THAN_PAGE');
        s.draw(page, colX(), y);
        y -= s.height;
      };

      this.recording = true;
      for (let k = 0; k < slices.length; k++) {
        const s = slices[k]!;
        if (s.pageBreak) { if (!(atTop() && col === 0)) newPage(); continue; }
        if (s.columnBreak) { if (cols.count > 1) advance(); else if (!atTop()) newPage(); continue; }
        if (s.breakBefore && !atTop()) newPage();
        if (s.spacer && atTop()) continue;
        let broke = false;
        // Keep headings (and short paragraphs) with what follows when it would not fit.
        if (s.keepWithNext && !atTop()) {
          let need = s.height;
          for (let j = k + 1; j < slices.length && j < k + 6; j++) {
            const n = slices[j]!;
            need += n.height;
            if (!n.spacer && !n.keepWithNext) break;
          }
          if (y - need < limit() && need < top - bottom) { advance(); broke = true; }
        }
        let notes = s.notes ? this.noteSlices(s.notes, colWidth) : [];
        // How many of this slice's footnote lines fit below it here (all of them when it has none).
        const fitting = () => {
          const room = y - s.height - limit() - (areaNotes.length ? 0 : NOTE_GAP) + 0.01;
          let k = 0;
          for (let h = 0; k < notes.length && h + notes[k]!.height <= room; k++) h += notes[k]!.height;
          return k;
        };
        // Like Word, a line moves on when it does not fit, or when not even the first line of its note does.
        if (!atTop() && (y - s.height < limit() - 0.01 || (notes.length && fitting() === 0))) {
          advance();
          broke = true;
          if (s.spacer) continue;
        }
        if (notes.length) {
          const k = fitting();
          carry.push(...notes.slice(k));
          notes = notes.slice(0, k);
        }
        if (broke && s.repeat) s.repeat.forEach(drawSlice);
        drawSlice(s);
        if (notes.length) {
          areaNotes.push(...notes);
          notesHeight += notes.reduce((a, n) => a + n.height, 0);
        }
      }
      flushNotes();
      if (carry.length) { newPage(); flushNotes(); }
      this.recording = false;
    });

    // Headers and footers, now that the page count is known.
    const total = pages.length;
    pages.forEach(({ page: pg, section, first }, idx) => {
      const setup = section.page;
      const contentWidth = setup.width - setup.margin.left - setup.margin.right;
      const fields = { page: idx + 1, total };
      const { header, footer } = this.headerFooter(section, first, idx + 1);
      if (header) {
        let hy = setup.height - this.model.headerDistance;
        for (const s of this.measureBlocks(header, contentWidth, fields)) { s.draw(pg, setup.margin.left, hy); hy -= s.height; }
      }
      if (footer) {
        const fs = this.measureBlocks(footer, contentWidth, fields).filter((s, i, arr) => !(s.spacer && i === arr.length - 1));
        let fy = this.model.footerDistance + fs.reduce((a, s) => a + s.height, 0);
        for (const s of fs) { s.draw(pg, setup.margin.left, fy); fy -= s.height; }
      }
    });

    // Links to bookmarks; "_top" is the start of the document, as in Word.
    for (const l of this.internalLinks) {
      const dest = this.dests.get(l.name) ?? (l.name === '_top' && pages[0] ? { page: pages[0].page, x: 0, y: pages[0].page.getHeight() } : undefined);
      if (dest) addGoTo(l.page, dest.page.ref, dest.y, l.rect);
      else this.warnings.add('INTERNAL_LINKS_SKIPPED');
    }
    if (this.outline.length) writeOutline(this.doc, this.outline);
    return total;
  }
}

/**
 * A URI as the PDF stores it: 7-bit ASCII, so other characters are percent-encoded (UTF-8), and written as a
 * hex string, so parentheses and backslashes in the address cannot break the file.
 */
function uriString(url: string): PDFHexString {
  let ascii = '';
  for (const ch of url) ascii += /[\x21-\x7e]/.test(ch) ? ch : encodeURIComponent(ch);
  return PDFHexString.of([...ascii].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join(''));
}

/** A link annotation that opens `url`, over `rect` (x1, y1, x2, y2), with no visible border. */
function addLink(page: PDFPage, url: string, rect: number[]) {
  const ctx = page.doc.context;
  const annot = ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'Link', Rect: rect, Border: [0, 0, 0], P: page.ref,
    A: { Type: 'Action', S: 'URI', URI: uriString(url) },
  }));
  const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  if (annots) annots.push(annot);
  else page.node.set(PDFName.of('Annots'), ctx.obj([annot]));
}

/** A link annotation that jumps to a place in this PDF: the top of `y` on the page `target`. */
function addGoTo(page: PDFPage, target: PDFRef, y: number, rect: number[]) {
  const ctx = page.doc.context;
  const annot = ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'Link', Rect: rect, Border: [0, 0, 0], P: page.ref,
    Dest: [target, 'XYZ', null, y, null],
  }));
  const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  if (annots) annots.push(annot);
  else page.node.set(PDFName.of('Annots'), ctx.obj([annot]));
}

/**
 * The PDF's bookmarks panel, from the document's headings: each entry nests under the nearest heading of a
 * higher level before it, and opens at its heading.
 */
function writeOutline(doc: PDFDocument, entries: { level: number; title: string; page: PDFPage; y: number }[]) {
  const ctx = doc.context;
  interface Node { ref: PDFRef; level: number; title: string; page: PDFPage; y: number; children: Node[]; parent?: Node }
  const root: Node = { ref: ctx.nextRef(), level: -1, title: '', page: entries[0]!.page, y: 0, children: [] };
  const stack: Node[] = [root];
  for (const e of entries) {
    while (stack.length > 1 && stack[stack.length - 1]!.level >= e.level) stack.pop();
    const parent = stack[stack.length - 1]!;
    const node: Node = { ...e, ref: ctx.nextRef(), children: [], parent };
    parent.children.push(node);
    stack.push(node);
  }
  const count = (n: Node): number => n.children.reduce((a, c) => a + 1 + count(c), 0);
  const write = (n: Node) => {
    n.children.forEach((c, i) => {
      const dict = ctx.obj({
        Title: PDFHexString.fromText(c.title),
        Parent: n.ref,
        Dest: [c.page.ref, 'XYZ', null, c.y, null],
      });
      if (i > 0) dict.set(PDFName.of('Prev'), n.children[i - 1]!.ref);
      if (i < n.children.length - 1) dict.set(PDFName.of('Next'), n.children[i + 1]!.ref);
      if (c.children.length) {
        dict.set(PDFName.of('First'), c.children[0]!.ref);
        dict.set(PDFName.of('Last'), c.children[c.children.length - 1]!.ref);
        dict.set(PDFName.of('Count'), ctx.obj(count(c)));
      }
      ctx.assign(c.ref, dict);
      write(c);
    });
  };
  write(root);
  ctx.assign(root.ref, ctx.obj({ Type: 'Outlines', First: root.children[0]!.ref, Last: root.children[root.children.length - 1]!.ref, Count: count(root) }));
  doc.catalog.set(PDFName.of('Outlines'), root.ref);
}
