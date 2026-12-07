import { PDFDocument } from 'pdf-lib';
import { FontManager, nodeFontLoader, type FontLoader } from './fonts.js';
import { LayoutEngine } from './layout.js';
import { parseDocx } from './parse.js';

export type WordWarning =
  | 'TEXTBOX_SKIPPED'
  /** Text boxes kept their text, but it was placed after the paragraph that anchors them. */
  | 'TEXTBOX_INLINED'
  | 'FLOATING_IMAGE_INLINED'
  | 'UNSUPPORTED_IMAGE_FORMAT'
  | 'LEGACY_SHAPE_SKIPPED'
  | 'NOTES_SKIPPED'
  | 'FIRST_PAGE_HEADER_IGNORED'
  | 'PAGE_FIELD_IN_BODY'
  | 'CONTENT_TALLER_THAN_PAGE'
  | 'MISSING_GLYPHS'
  | 'COLUMNS_IGNORED'
  | 'INTERNAL_LINKS_SKIPPED'
  | 'LINK_SCHEME_SKIPPED';

export interface WordToPdfResult {
  pdf: Uint8Array;
  pageCount: number;
  /** Things the native engine simplified or skipped, as stable codes. */
  warnings: WordWarning[];
  engine: 'native' | 'libreoffice';
  /** With MISSING_GLYPHS: the characters that printed as "?" (at most 20). */
  missingChars?: string[];
  /** With MISSING_GLYPHS: how many different characters printed as "?", and their writing systems. */
  missing?: { count: number; scripts: MissingScript[] };
}

/** Writing systems the bundled fonts do not cover, named in the MISSING_GLYPHS warning. */
export type MissingScript = 'greek' | 'cyrillic' | 'hebrew' | 'arabic' | 'cjk' | 'korean' | 'thai' | 'indic' | 'emoji' | 'other';

export function scriptOf(cp: number): MissingScript {
  if (cp >= 0x370 && cp <= 0x3ff || cp >= 0x1f00 && cp <= 0x1fff) return 'greek';
  if (cp >= 0x400 && cp <= 0x52f || cp >= 0x2de0 && cp <= 0x2dff || cp >= 0xa640 && cp <= 0xa69f) return 'cyrillic';
  if (cp >= 0x590 && cp <= 0x5ff || cp >= 0xfb1d && cp <= 0xfb4f) return 'hebrew';
  if (cp >= 0x600 && cp <= 0x6ff || cp >= 0x750 && cp <= 0x77f || cp >= 0x8a0 && cp <= 0x8ff || cp >= 0xfb50 && cp <= 0xfdff || cp >= 0xfe70 && cp <= 0xfeff) return 'arabic';
  if (cp >= 0xac00 && cp <= 0xd7af || cp >= 0x1100 && cp <= 0x11ff || cp >= 0x3130 && cp <= 0x318f) return 'korean';
  if (cp >= 0x2e80 && cp <= 0x9fff || cp >= 0xf900 && cp <= 0xfaff || cp >= 0xff00 && cp <= 0xffef || cp >= 0x20000 && cp <= 0x3134f) return 'cjk';
  if (cp >= 0xe00 && cp <= 0xe7f) return 'thai';
  if (cp >= 0x900 && cp <= 0xdff) return 'indic';
  if (cp >= 0x1f000 && cp <= 0x1faff || cp >= 0x2600 && cp <= 0x27bf) return 'emoji';
  return 'other';
}

export interface WordToPdfOptions {
  /** Where to load fonts from. Defaults to the installed @fontsource packages (Node). Browsers pass a fetch-based loader. */
  fonts?: FontLoader;
}

/**
 * Converts a .docx to PDF entirely in-process (no network, no external programs).
 * Text is real and selectable; fonts are embedded and subset.
 * Covers paragraphs, styles, lists, tables, inline images, page/section breaks, columns, headers and footers with page
 * numbers (also on the first page and on even pages), footnotes and endnotes, links and bookmarks (headings become
 * the PDF's outline).
 */
export async function wordToPdf(docx: Uint8Array, opts: WordToPdfOptions = {}): Promise<WordToPdfResult> {
  const model = parseDocx(docx);
  const doc = await PDFDocument.create({ updateMetadata: false });
  const fonts = new FontManager(doc, opts.fonts ?? nodeFontLoader);
  const engine = new LayoutEngine(doc, fonts, model);
  await engine.prepare();
  const pageCount = engine.render();
  const warnings = new Set<WordWarning>([...(model.warnings as WordWarning[]), ...(engine.warnings as Set<WordWarning>)]);
  if (fonts.missingGlyphs) warnings.add('MISSING_GLYPHS');
  const missingChars = [...fonts.missingChars].slice(0, 20).map((c) => String.fromCodePoint(c));
  const missing = fonts.missingGlyphs
    ? { count: fonts.missingChars.size, scripts: [...new Set([...fonts.missingChars].map(scriptOf))] }
    : undefined;
  return {
    pdf: await doc.save({ useObjectStreams: true }), pageCount, warnings: [...warnings], engine: 'native',
    ...(missingChars.length ? { missingChars } : {}), ...(missing ? { missing } : {}),
  };
}

