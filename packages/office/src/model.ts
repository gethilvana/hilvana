/** Intermediate document model produced by the .docx reader and consumed by the layout engine. All lengths are in PDF points. */

export interface RunStyle {
  font: string;
  size: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  color: string; // hex without '#'
  /** True when no explicit color was set (Word's "automatic"): it turns white on dark shading. */
  autoColor?: boolean;
  highlight?: string; // hex
  vertAlign?: 'superscript' | 'subscript';
  caps: boolean;
  /** A web or mail address the run links to (http, https or mailto), or `#name` for a bookmark in the document. */
  link?: string;
}

export type Inline =
  | { kind: 'text'; text: string; style: RunStyle }
  /** `align` marks a positional tab (w:ptab): it jumps to the center or right edge of the text area. */
  | { kind: 'tab'; style: RunStyle; align?: 'left' | 'center' | 'right' }
  | { kind: 'break'; style: RunStyle }
  | { kind: 'image'; bytes: Uint8Array; format: 'png' | 'jpg'; width: number; height: number }
  /** A footnote referenced at this point (its mark is the text just before): drawn at the bottom of the page or column. */
  | { kind: 'note'; blocks: Block[] }
  /** A bookmark: internal links and the PDF outline point here. */
  | { kind: 'anchor'; name: string };

export interface ParagraphStyle {
  align: 'left' | 'center' | 'right' | 'justify';
  spaceBefore: number;
  spaceAfter: number;
  /** Line height: a multiple of the font's natural line height, or an exact/minimum value in points. */
  line: { rule: 'auto'; value: number } | { rule: 'exact' | 'atLeast'; value: number };
  indentLeft: number;
  indentRight: number;
  /** Positive: first-line indent. Negative: hanging indent. */
  firstLine: number;
  pageBreakBefore: boolean;
  keepNext: boolean;
  contextualSpacing: boolean;
  styleId?: string;
  shading?: string;
  borderBottom?: { width: number; color: string };
  /** Outline level (0 = Heading 1): the paragraph becomes an entry in the PDF's bookmarks panel. */
  outline?: number;
  /** Custom tab stops, in points from the left margin, sorted. Past the last one, default tabs apply. */
  tabs?: TabStop[];
}

export interface TabStop {
  pos: number;
  /** Decimal stops are treated as right-aligned. */
  align: 'left' | 'center' | 'right';
}

export interface Paragraph {
  type: 'paragraph';
  style: ParagraphStyle;
  inlines: Inline[];
  /** List label such as "1." or "•", rendered in the hanging indent. */
  label?: { text: string; style: RunStyle };
}

export interface TableCell {
  blocks: Block[];
  span: number;
  /** "restart" starts a vertical merge, "continue" is covered by the cell above. */
  vMerge?: 'restart' | 'continue';
  shading?: string;
  vAlign: 'top' | 'center' | 'bottom';
  /** Per-side borders set on the cell itself; null means explicitly none. Absent sides follow the table. */
  borders?: Partial<Record<'top' | 'right' | 'bottom' | 'left', { width: number; color: string } | null>>;
}

export interface TableRow {
  cells: TableCell[];
  minHeight: number;
  header: boolean;
}

export interface Table {
  type: 'table';
  columns: number[];
  rows: TableRow[];
  borders: boolean;
  borderColor: string;
  indent: number;
  cellPadding: { top: number; right: number; bottom: number; left: number };
}

/**
 * A page break; `section` is set when it ends a section, with that section's page setup.
 * `startsContinuous` says the section it ends began without a page break (w:type="continuous").
 */
export type Block = Paragraph | Table | { type: 'pageBreak'; section?: PageSetup; hfRefs?: HeaderFooterRefs; startsContinuous?: boolean };

/** Relationship ids of a section's headers and footers; an absent one is inherited from the section before. */
export interface HeaderFooterRefs {
  header?: string; footer?: string;
  firstHeader?: string; firstFooter?: string;
  evenHeader?: string; evenFooter?: string;
  /** The section uses a different header and footer on its first page. */
  titlePg?: boolean;
}

export interface PageSetup {
  width: number;
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
  /** Newspaper columns: text fills one column, then the next, then the next page. */
  columns?: { count: number; space: number };
}

/** A header and footer pair; either may be absent (nothing is drawn). */
export interface HeaderFooter { header?: Block[]; footer?: Block[] }

export interface Section {
  page: PageSetup;
  blocks: Block[];
  /** This section's header and footer (inherited from the section before when it sets none). */
  header?: Block[];
  footer?: Block[];
  /** With "different first page": the first page's header and footer (empty when the document sets none). */
  first?: HeaderFooter;
  /** With "different odd and even pages": the header and footer of even pages. */
  even?: HeaderFooter;
}

export interface DocModel {
  /** Page setup of the last section (the document default). */
  page: PageSetup;
  blocks: Block[];
  /** The document split by section breaks, each with its own page size, orientation and margins. */
  sections: Section[];
  defaultTab: number;
  warnings: string[];
  /** Endnotes in reference order, printed after the last section. */
  endnotes?: Block[][];
}
