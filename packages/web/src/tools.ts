import type { Lang, Recipe } from '@hilvana/recipes';
import type { ToolId } from './i18n';
import type { Kind } from './protocol';

export type Group = 'arrange' | 'convert' | 'mark' | 'reduce' | 'automate';
export type Accept = 'docs' | 'pdf' | 'word' | 'images' | 'any';
export type Anchor = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right' | 'center';
export type PagesChoice = { mode: 'all' | 'first' | 'last' | 'custom'; custom: string };

export interface Tool {
  id: ToolId;
  group: Group;
  accept: Accept;
  /** Single-file tools replace the file when a new one is added. */
  single: boolean;
}

export const TOOLS: Tool[] = [
  { id: 'merge', group: 'arrange', accept: 'docs', single: false },
  { id: 'pages', group: 'arrange', accept: 'docs', single: true },
  { id: 'split', group: 'arrange', accept: 'docs', single: true },
  { id: 'rotate', group: 'arrange', accept: 'docs', single: true },
  { id: 'crop', group: 'arrange', accept: 'docs', single: true },
  { id: 'scans', group: 'arrange', accept: 'docs', single: true },
  { id: 'word', group: 'convert', accept: 'word', single: false },
  { id: 'images', group: 'convert', accept: 'images', single: false },
  { id: 'ocr', group: 'convert', accept: 'docs', single: true },
  { id: 'toimages', group: 'convert', accept: 'docs', single: true },
  { id: 'extract', group: 'convert', accept: 'pdf', single: true },
  { id: 'toword', group: 'convert', accept: 'pdf', single: true },
  { id: 'toexcel', group: 'convert', accept: 'pdf', single: true },
  { id: 'kdp', group: 'convert', accept: 'docs', single: true },
  { id: 'coloring', group: 'convert', accept: 'images', single: false },
  { id: 'sign', group: 'mark', accept: 'docs', single: true },
  { id: 'form', group: 'mark', accept: 'pdf', single: true },
  { id: 'certify', group: 'mark', accept: 'docs', single: true },
  { id: 'stamp', group: 'mark', accept: 'docs', single: true },
  { id: 'number', group: 'mark', accept: 'docs', single: true },
  { id: 'watermark', group: 'mark', accept: 'docs', single: true },
  { id: 'compress', group: 'reduce', accept: 'docs', single: true },
  { id: 'metadata', group: 'reduce', accept: 'docs', single: true },
  { id: 'redact', group: 'reduce', accept: 'docs', single: true },
  { id: 'protect', group: 'reduce', accept: 'docs', single: true },
  { id: 'unlock', group: 'reduce', accept: 'pdf', single: true },
  { id: 'repair', group: 'reduce', accept: 'pdf', single: true },
  { id: 'flatten', group: 'reduce', accept: 'pdf', single: true },
  { id: 'sanitize', group: 'reduce', accept: 'pdf', single: true },
  { id: 'agent', group: 'automate', accept: 'any', single: false },
  { id: 'recipes', group: 'automate', accept: 'docs', single: false },
];

export const GROUPS: Group[] = ['arrange', 'convert', 'mark', 'reduce', 'automate'];

export function accepts(tool: Tool, kind: Kind): boolean {
  if (tool.accept === 'docs') return kind === 'pdf' || kind === 'word';
  if (tool.accept === 'pdf') return kind === 'pdf';
  if (tool.accept === 'word') return kind === 'word';
  if (tool.accept === 'any') return kind === 'pdf' || kind === 'word' || kind === 'image';
  return kind === 'image';
}

export const FILE_INPUT_ACCEPT: Record<Accept, string> = {
  docs: '.pdf,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: '.pdf,application/pdf',
  word: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  images: 'image/png,image/jpeg,.png,.jpg,.jpeg,image/heic,image/heif,.heic,.heif,image/avif,.avif',
  any: '.pdf,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg,.png,.jpg,.jpeg,image/heic,image/heif,.heic,.heif,image/avif,.avif',
};

export interface Options {
  pagesOrder: number[] | null; // pages tool: kept pages, in order (1-based); null = unchanged
  rotatePages: number[]; // rotate tool: chosen pages; empty = all
  angle: 90 | 180 | 270;
  splitMode: 'each' | 'ranges';
  ranges: string;
  pageSize: 'image' | 'a4' | 'letter';
  signPages: PagesChoice;
  signAnchor: Anchor;
  signWidth: number;
  /** Exact spot dragged on the preview, in points from the bottom-left of the visible page; null = signAnchor. */
  signAt: { x: number; y: number } | null;
  stampText: string;
  stampPages: PagesChoice;
  stampAnchor: Anchor;
  stampSize: number;
  numberFormat: string;
  numberAnchor: Anchor;
  watermarkText: string;
  watermarkOpacity: number;
  level: 'balanced' | 'strong' | 'max' | 'lossless' | 'target';
  targetMB: number;
  certVisible: boolean;
  certReason: string;
  certLocation: string;
  allowPrint: boolean;
  allowCopy: boolean;
  allowModify: boolean;
  /** Words or numbers to redact, one per line. */
  redactTerms: string;
  redactPatterns: RedactPattern[];
  /** Rectangles drawn on pages, in PDF points. */
  redactAreas: RedactArea[];
  ocrLanguage: 'spa' | 'eng';
  kdpBinding: KdpBinding;
  /** Trim size in inches, as KDP lists it ("8.5x11"). */
  kdpTrim: string;
  kdpBleed: boolean;
  kdpInk: KdpInk;
  /** Scale content that crosses the margins into the safe area. */
  kdpFit: boolean;
  /** Add blank pages up to KDP's minimum. */
  kdpPad: boolean;
  /** Coloring book: each drawing on a right-hand page with a blank back. */
  coloringSingleSided: boolean;
  /** Coloring book: add blank pages up to KDP's minimum (on by default: a coloring book often has fewer than 24 drawings). */
  coloringPad: boolean;
  /** Form tool: values the person typed or chose, by field name. Untouched fields are left as they are. */
  formValues: Record<string, FormValue>;
  /** Merge the filled form into the page so it can no longer be edited. */
  formFlatten: boolean;
  /** PDF to images: format, resolution in pixels per inch, and which pages. */
  imgFormat: 'jpg' | 'png';
  imgDpi: 72 | 150 | 300;
  imgPages: PagesChoice;
  /** Crop: trim blank borders, or cut fixed margins (millimeters, on the page as shown). */
  cropMode: 'auto' | 'margins';
  cropTop: number;
  cropRight: number;
  cropBottom: number;
  cropLeft: number;
  cropPages: PagesChoice;
  /** Blank pages and slanted scans: what to do, and the blank pages to take out (found on the device, then chosen). */
  scansBlank: boolean;
  scansDeskew: boolean;
  scansRemove: number[];
  /** The file the blank pages were looked for in; null while looking. */
  scansChecked: string | null;
  /** Flatten: which parts become part of the page. */
  flattenForms: boolean;
  flattenAnnotations: boolean;
  /** Sanitize: what to remove. */
  sanitizeJs: boolean;
  sanitizeFiles: boolean;
  sanitizeLinks: boolean;
  /** Extract images: which pages. */
  extractPages: PagesChoice;
  /** PDF to Word: which pages. */
  wordPages: PagesChoice;
  /** PDF to Excel: which pages, one sheet per page or all on one, and the text outside tables. */
  excelPages: PagesChoice;
  excelSheets: 'page' | 'single';
  excelText: boolean;
  /** The decimal mark: read from the document, or chosen when its figures leave it in doubt. */
  excelDecimal: 'auto' | ',' | '.';
}

export type FormValue = string | boolean | string[];

export type KdpBinding = 'paperback' | 'hardcover';
export type KdpInk = 'black-white' | 'black-cream' | 'black-groundwood' | 'standard-color' | 'premium-color';
export const KDP_INKS: KdpInk[] = ['black-white', 'black-cream', 'black-groundwood', 'standard-color', 'premium-color'];
/** KDP's trim sizes, the same list as @hilvana/core (a test keeps them equal): this page does not load the engine. */
export const KDP_TRIMS: Record<KdpBinding, string[]> = {
  paperback: ['5x8', '5.06x7.81', '5.25x8', '5.5x8.5', '6x9', '6.14x9.21', '6.69x9.61', '7x10', '7.44x9.69', '7.5x9.25', '8x10', '8.25x6', '8.25x8.25', '8.25x11', '8.5x8.5', '8.5x11', '8.27x11.69'],
  hardcover: ['5.5x8.5', '6x9', '6.14x9.21', '7x10', '8.25x11'],
};

/** The book KDP will print, as @hilvana/core checks it. */
export function kdpSpec(o: Pick<Options, 'kdpBinding' | 'kdpTrim' | 'kdpBleed' | 'kdpInk'>) {
  return { binding: o.kdpBinding, trim: o.kdpTrim, ...(o.kdpBleed ? { bleed: true } : {}), ink: o.kdpInk };
}

export type RedactPattern = 'email' | 'card' | 'number' | 'phone';
export interface RedactArea { page: number; x: number; y: number; width: number; height: number }

export const redactTerms = (o: Pick<Options, 'redactTerms'>) => o.redactTerms.split('\n').map((t) => t.trim()).filter(Boolean);

export function defaultOptions(s: { stampDefault: string; numberDefault: string; watermarkDefault: string }): Options {
  return {
    pagesOrder: null,
    rotatePages: [],
    angle: 90,
    splitMode: 'each',
    ranges: '',
    pageSize: 'image',
    signPages: { mode: 'last', custom: '' },
    signAnchor: 'bottom-right',
    signWidth: 150,
    signAt: null,
    stampText: s.stampDefault,
    stampPages: { mode: 'first', custom: '' },
    stampAnchor: 'top-right',
    stampSize: 11,
    numberFormat: s.numberDefault,
    numberAnchor: 'bottom-center',
    watermarkText: s.watermarkDefault,
    watermarkOpacity: 0.15,
    level: 'balanced',
    targetMB: 2,
    certVisible: true,
    certReason: '',
    certLocation: '',
    allowPrint: true,
    allowCopy: true,
    allowModify: true,
    redactTerms: '',
    redactPatterns: [],
    redactAreas: [],
    ocrLanguage: 'spa',
    // The most common interior for low-content books (coloring, activity): 8.5 x 11", no bleed, black and white.
    kdpBinding: 'paperback',
    kdpTrim: '8.5x11',
    kdpBleed: false,
    kdpInk: 'black-white',
    kdpFit: true,
    kdpPad: false,
    coloringSingleSided: true,
    coloringPad: true,
    formValues: {},
    formFlatten: false,
    imgFormat: 'jpg',
    imgDpi: 150,
    imgPages: { mode: 'all', custom: '' },
    cropMode: 'auto',
    cropTop: 10,
    cropRight: 10,
    cropBottom: 10,
    cropLeft: 10,
    cropPages: { mode: 'all', custom: '' },
    scansBlank: true,
    scansDeskew: true,
    scansRemove: [],
    scansChecked: null,
    flattenForms: true,
    flattenAnnotations: true,
    sanitizeJs: true,
    sanitizeFiles: true,
    sanitizeLinks: true,
    extractPages: { mode: 'all', custom: '' },
    wordPages: { mode: 'all', custom: '' },
    excelPages: { mode: 'all', custom: '' },
    excelSheets: 'page',
    excelText: true,
    excelDecimal: 'auto',
  };
}

export function pagesExpr(p: PagesChoice): string | undefined {
  if (p.mode === 'all') return 'all';
  if (p.mode === 'first') return '1';
  if (p.mode === 'last') return 'last';
  return p.custom.trim() || undefined;
}

/** The ranges typed for "split by ranges" ("1-3; 4-last"), or undefined for one file per page. */
export function splitRanges(o: Pick<Options, 'splitMode' | 'ranges'>): string[] | undefined {
  if (o.splitMode !== 'ranges') return undefined;
  const ranges = o.ranges.split(';').map((r) => r.trim()).filter(Boolean);
  return ranges.length ? ranges : undefined;
}

/** Compacts [1,2,3,5,7,8] into "1-3,5,7-8" for readable recipes. */
export function compactRange(pages: number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < pages.length; ) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j]! + 1) j++;
    parts.push(j > i ? `${pages[i]}-${pages[j]}` : String(pages[i]));
    i = j + 1;
  }
  return parts.join(',');
}

const SUFFIX: Record<Lang, Partial<Record<ToolId, string>>> = {
  es: { merge: 'unido', pages: 'paginas', rotate: 'girado', images: 'imagenes', sign: 'firmado', stamp: 'sellado', number: 'numerado', watermark: 'marca-de-agua', compress: 'comprimido', metadata: 'limpio', certify: 'firmado-digital', protect: 'protegido', unlock: 'desbloqueado', repair: 'reparado', redact: 'tachado', ocr: 'buscable', kdp: 'kdp', coloring: 'kdp-colorear', form: 'lleno', crop: 'recortado', scans: 'limpio', flatten: 'aplanado', sanitize: 'saneado' },
  en: { merge: 'merged', pages: 'pages', rotate: 'rotated', images: 'images', sign: 'signed', stamp: 'stamped', number: 'numbered', watermark: 'watermarked', compress: 'compressed', metadata: 'clean', certify: 'digitally-signed', protect: 'protected', unlock: 'unlocked', repair: 'repaired', redact: 'redacted', ocr: 'searchable', kdp: 'kdp', coloring: 'kdp-coloring', form: 'filled', crop: 'cropped', scans: 'cleaned', flatten: 'flattened', sanitize: 'sanitized' },
};

/** Names of the extra inputs some tools use, and the new password for "protect" (never kept in Options). */
export interface Refs {
  signature?: string;
  certificate?: string;
  password?: string;
}

/** The recipe a tool runs: the same JSON the CLI, the MCP server and agents use. */
export function buildRecipe(tool: ToolId, o: Options, names: string[], lang: Lang, refs: Refs = {}): Recipe {
  const signatureName = refs.signature ?? 'firma.png';
  const out = (suffix?: string) => ({ filename: suffix ? `{name}-${suffix}` : '{name}' });
  const suffix = SUFFIX[lang][tool];
  const base = (steps: Recipe['steps']): Recipe => ({ version: 1, steps, output: out(suffix) });
  switch (tool) {
    case 'merge': return base([{ op: 'merge', files: names }]);
    // The same recipe converts any single Word file, so it applies to each document of a batch.
    case 'word': return { version: 1, steps: [{ op: 'merge' }], output: out() };
    case 'images': return base([{ op: 'fromImages', files: names, pageSize: o.pageSize }]);
    case 'pages': return base([{ op: 'select', pages: compactRange(o.pagesOrder ?? []) }]);
    case 'rotate': return base([{ op: 'rotate', angle: o.angle, ...(o.rotatePages.length ? { pages: compactRange([...o.rotatePages].sort((a, b) => a - b)) } : {}) }]);
    case 'sign': return base([{ op: 'sign', image: signatureName, pages: pagesExpr(o.signPages), ...(o.signAt ? { x: o.signAt.x, y: o.signAt.y } : { anchor: o.signAnchor }), width: o.signWidth }]);
    case 'stamp': return base([{ op: 'stampText', text: o.stampText, pages: pagesExpr(o.stampPages), anchor: o.stampAnchor, size: o.stampSize }]);
    case 'number': return base([{ op: 'numberPages', format: o.numberFormat, anchor: o.numberAnchor }]);
    case 'watermark': return base([{ op: 'watermark', text: o.watermarkText, opacity: o.watermarkOpacity }]);
    case 'compress': return base([o.level === 'target'
      ? { op: 'compress', targetBytes: Math.round(o.targetMB * 1024 * 1024) }
      : { op: 'compress', level: o.level }]);
    case 'kdp': return base([{
      op: 'kdpPrepare',
      ...kdpSpec(o),
      ...(o.kdpFit ? {} : { fitMargins: false }),
      ...(o.kdpPad ? { padToMinimum: true } : {}),
    }]);
    case 'coloring': return base([{
      op: 'kdpColoring',
      ...kdpSpec(o),
      files: names,
      ...(o.coloringSingleSided ? {} : { singleSided: false }),
      ...(o.coloringPad ? {} : { padToMinimum: false }),
    }]);
    case 'form': return base([{ op: 'fillForm', values: o.formValues, ...(o.formFlatten ? { flatten: true } : {}) }]);
    case 'metadata': return base([{ op: 'stripMetadata' }]);
    case 'crop': {
      const where = pagesExpr(o.cropPages);
      const pages = where && where !== 'all' ? { pages: where } : {};
      if (o.cropMode === 'auto') return base([{ op: 'crop', auto: true, ...pages }]);
      const m = { top: o.cropTop, right: o.cropRight, bottom: o.cropBottom, left: o.cropLeft };
      return base([{ op: 'crop', margins: Object.fromEntries(Object.entries(m).filter(([, v]) => v > 0)), ...pages }]);
    }
    case 'flatten': return base([{ op: 'flatten', ...(o.flattenForms ? {} : { forms: false }), ...(o.flattenAnnotations ? {} : { annotations: false }) }]);
    // Straightened first, so the page numbers chosen for removal still name the same pages.
    case 'scans': return base([
      ...(o.scansDeskew ? [{ op: 'deskew' as const }] : []),
      ...(o.scansBlank && o.scansRemove.length ? [{ op: 'remove' as const, pages: compactRange([...o.scansRemove].sort((a, b) => a - b)) }] : []),
    ]);
    case 'sanitize': return base([{ op: 'sanitize', ...(o.sanitizeJs ? {} : { javascript: false }), ...(o.sanitizeFiles ? {} : { attachments: false }), ...(o.sanitizeLinks ? {} : { links: false }) }]);
    case 'certify': return base([{
      op: 'signDigital',
      certificate: refs.certificate ?? 'certificado.p12',
      ...(o.certVisible ? {} : { visible: false }),
      ...(o.certReason.trim() ? { reason: o.certReason.trim() } : {}),
      ...(o.certLocation.trim() ? { location: o.certLocation.trim() } : {}),
    }]);
    case 'protect': return base([{
      op: 'protect',
      ...(refs.password ? { password: refs.password } : {}),
      ...(o.allowPrint ? {} : { allowPrint: false }),
      ...(o.allowCopy ? {} : { allowCopy: false }),
      ...(o.allowModify ? {} : { allowModify: false }),
    }]);
    case 'unlock': return base([{ op: 'unlock' }]);
    case 'repair': return base([{ op: 'repair' }]);
    case 'redact': {
      const terms = redactTerms(o);
      const r = (n: number) => Math.round(n * 100) / 100;
      return base([{
        op: 'redact',
        ...(terms.length ? { terms } : {}),
        ...(o.redactPatterns.length ? { patterns: o.redactPatterns } : {}),
        ...(o.redactAreas.length ? { areas: o.redactAreas.map((a) => ({ page: a.page, x: r(a.x), y: r(a.y), width: r(a.width), height: r(a.height) })) } : {}),
      }]);
    }
    case 'ocr': return base([{ op: 'ocr', language: o.ocrLanguage }]);
    case 'recipes': throw new Error('Saved recipes are run as saved, not built from options.');
    case 'agent': throw new Error('The agent\'s recipes come from the planner, not from options.');
    case 'toimages': throw new Error('Pages are drawn on this page, not by a recipe.');
    case 'extract': throw new Error('Images are extracted to image files, not by a recipe.');
    case 'toword': throw new Error('PDF to Word makes a .docx, not a PDF recipe.');
    case 'toexcel': throw new Error('PDF to Excel makes an .xlsx, not a PDF recipe.');
    case 'split': {
      const ranges = splitRanges(o);
      return { version: 1, steps: [{ op: 'split', ...(ranges ? { ranges } : {}) }], output: out() };
    }
  }
}

/**
 * Pages (1-based, in order) a page choice selects in a document of `count` pages, or undefined when the
 * expression is invalid. The same syntax as @hilvana/core's parsePageRange ("1-3,5", "last", "last-1",
 * "4-last", "odd", "even", "all"); a test keeps them in step. Here so the page does not load the engine.
 */
export function pagesOf(choice: PagesChoice, count: number): number[] | undefined {
  const expr = pagesExpr(choice);
  if (!expr || count < 1) return undefined;
  const tokens = expr.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (!tokens.length) return undefined;
  const resolve = (tok: string): number | undefined => {
    if (tok === 'last') return count;
    const m = /^last-(\d+)$/.exec(tok);
    if (m) return count - Number(m[1]);
    return /^\d+$/.test(tok) ? Number(tok) : undefined;
  };
  const out: number[] = [];
  for (const tok of tokens) {
    if (tok === 'all') { for (let i = 1; i <= count; i++) out.push(i); continue; }
    if (tok === 'odd' || tok === 'even') { for (let i = tok === 'odd' ? 1 : 2; i <= count; i += 2) out.push(i); continue; }
    const range = /^(\d+|last(?:-\d+)?)-(\d+|last(?:-\d+)?)$/.exec(tok);
    if (range && !/^last-\d+$/.test(tok)) {
      const a = resolve(range[1]!);
      const b = resolve(range[2]!);
      if (a === undefined || b === undefined || a > b) return undefined;
      for (let i = a; i <= b; i++) out.push(i);
      continue;
    }
    const n = resolve(tok);
    if (n === undefined) return undefined;
    out.push(n);
  }
  if (out.some((n) => n < 1 || n > count)) return undefined;
  return [...new Set(out)].sort((a, b) => a - b);
}
