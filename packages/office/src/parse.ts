import { unzipSync, strFromU8 } from 'fflate';
import { DOMParser } from '@xmldom/xmldom';
import type { Block, DocModel, HeaderFooter, HeaderFooterRefs, Inline, PageSetup, Paragraph, ParagraphStyle, RunStyle, Section, TabStop, Table, TableCell, TableRow } from './model.js';

/* ------------------------------------------------------------------ XML helpers */

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

type El = Element;

function parseXml(text: string): Document {
  return new DOMParser({ onError: () => undefined }).parseFromString(text, 'text/xml') as unknown as Document;
}

function kids(el: El | null | undefined, name?: string): El[] {
  if (!el) return [];
  const out: El[] = [];
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (!name || (n as El).localName === name)) out.push(n as El);
  }
  return out;
}

const kid = (el: El | null | undefined, name: string): El | undefined => kids(el, name)[0];

function attr(el: El | null | undefined, name: string): string | undefined {
  if (!el) return undefined;
  const v = el.getAttributeNS(W_NS, name) || el.getAttribute(`w:${name}`) || el.getAttribute(name);
  return v === null || v === '' ? undefined : v;
}

function rAttr(el: El | null | undefined, name: string): string | undefined {
  if (!el) return undefined;
  return el.getAttributeNS(R_NS, name) || el.getAttribute(`r:${name}`) || undefined;
}

/** First descendant with this local name (depth-first). */
/**
 * Children named `name`, looking through the wrappers Word puts around rows and cells: content
 * controls (sdt → sdtContent) and custom XML, nested to any depth.
 */
function unwrapped(el: El | null | undefined, name: string): El[] {
  const out: El[] = [];
  for (const c of kids(el)) {
    if (c.localName === name) out.push(c);
    else if (c.localName === 'sdt') out.push(...unwrapped(kid(c, 'sdtContent'), name));
    else if (c.localName === 'customXml') out.push(...unwrapped(c, name));
  }
  return out;
}

function find(el: El | null | undefined, name: string): El | undefined {
  if (!el) return undefined;
  for (const c of kids(el)) {
    if (c.localName === name) return c;
    const deep = find(c, name);
    if (deep) return deep;
  }
  return undefined;
}

/** Toggle properties: <w:b/> is on; w:val="0"/"false"/"none" is off. */
function toggle(el: El | undefined): boolean | undefined {
  if (!el) return undefined;
  const v = attr(el, 'val');
  return !(v === '0' || v === 'false' || v === 'off' || v === 'none');
}

const twip = (v: string | undefined) => (v === undefined ? undefined : Number(v) / 20);

/* ------------------------------------------------------------------ Props */

type RunProps = Partial<RunStyle> & { charStyle?: string; fontTheme?: 'major' | 'minor' };
type ParaProps = Partial<Omit<ParagraphStyle, 'line' | 'tabs'>> & {
  line?: ParagraphStyle['line'];
  /** Tab stops this level sets or clears; they accumulate along the style chain (see paragraphStyle). */
  tabs?: { pos: number; val: string }[];
  numId?: string;
  ilvl?: number;
  styleId?: string;
};

const HIGHLIGHT: Record<string, string> = {
  yellow: 'FFFF00', green: '00FF00', cyan: '00FFFF', magenta: 'FF00FF', blue: '0000FF', red: 'FF0000',
  darkBlue: '000080', darkCyan: '008080', darkGreen: '008000', darkMagenta: '800080', darkRed: '800000',
  darkYellow: '808000', darkGray: '808080', lightGray: 'C0C0C0', black: '000000', white: 'FFFFFF',
};

function readRPr(rPr: El | undefined): RunProps {
  const p: RunProps = {};
  if (!rPr) return p;
  const fonts = kid(rPr, 'rFonts');
  if (fonts) {
    const name = attr(fonts, 'ascii') ?? attr(fonts, 'hAnsi');
    const theme = attr(fonts, 'asciiTheme') ?? attr(fonts, 'hAnsiTheme');
    if (name) p.font = name;
    else if (theme) p.fontTheme = theme.startsWith('major') ? 'major' : 'minor';
  }
  const sz = attr(kid(rPr, 'sz'), 'val');
  if (sz) p.size = Number(sz) / 2;
  const b = toggle(kid(rPr, 'b')); if (b !== undefined) p.bold = b;
  const i = toggle(kid(rPr, 'i')); if (i !== undefined) p.italic = i;
  const u = kid(rPr, 'u'); if (u) p.underline = attr(u, 'val') !== 'none';
  const s = toggle(kid(rPr, 'strike')) ?? toggle(kid(rPr, 'dstrike')); if (s !== undefined) p.strike = s;
  const caps = toggle(kid(rPr, 'caps')) ?? toggle(kid(rPr, 'smallCaps')); if (caps !== undefined) p.caps = caps;
  const color = attr(kid(rPr, 'color'), 'val');
  if (color && /^[0-9a-f]{6}$/i.test(color)) p.color = color.toUpperCase();
  else if (color === 'auto') p.color = 'auto';
  const hl = attr(kid(rPr, 'highlight'), 'val');
  if (hl && HIGHLIGHT[hl]) p.highlight = HIGHLIGHT[hl];
  const shd = attr(kid(rPr, 'shd'), 'fill');
  if (shd && /^[0-9a-f]{6}$/i.test(shd) && !p.highlight) p.highlight = shd.toUpperCase();
  const va = attr(kid(rPr, 'vertAlign'), 'val');
  if (va === 'superscript' || va === 'subscript') p.vertAlign = va;
  const rs = attr(kid(rPr, 'rStyle'), 'val'); if (rs) p.charStyle = rs;
  if (toggle(kid(rPr, 'vanish'))) p.size = 0; // hidden text
  return p;
}

function readPPr(pPr: El | undefined): ParaProps {
  const p: ParaProps = {};
  if (!pPr) return p;
  const jc = attr(kid(pPr, 'jc'), 'val');
  if (jc) p.align = jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : jc === 'both' || jc === 'distribute' ? 'justify' : 'left';
  const sp = kid(pPr, 'spacing');
  if (sp) {
    const before = twip(attr(sp, 'before')); if (before !== undefined) p.spaceBefore = before;
    const after = twip(attr(sp, 'after')); if (after !== undefined) p.spaceAfter = after;
    if (attr(sp, 'beforeAutospacing') === '1') p.spaceBefore = 14;
    if (attr(sp, 'afterAutospacing') === '1') p.spaceAfter = 14;
    const line = attr(sp, 'line');
    if (line) {
      const rule = attr(sp, 'lineRule') ?? 'auto';
      p.line = rule === 'auto' ? { rule: 'auto', value: Number(line) / 240 } : { rule: rule === 'exact' ? 'exact' : 'atLeast', value: Number(line) / 20 };
    }
  }
  const ind = kid(pPr, 'ind');
  if (ind) {
    const left = twip(attr(ind, 'left') ?? attr(ind, 'start')); if (left !== undefined) p.indentLeft = left;
    const right = twip(attr(ind, 'right') ?? attr(ind, 'end')); if (right !== undefined) p.indentRight = right;
    const first = twip(attr(ind, 'firstLine')); if (first !== undefined) p.firstLine = first;
    const hanging = twip(attr(ind, 'hanging')); if (hanging !== undefined) p.firstLine = -hanging;
  }
  const tabs = kids(kid(pPr, 'tabs'), 'tab')
    .map((t) => ({ pos: twip(attr(t, 'pos')) ?? NaN, val: attr(t, 'val') ?? 'left' }))
    .filter((t) => Number.isFinite(t.pos));
  if (tabs.length) p.tabs = tabs;
  const pb = toggle(kid(pPr, 'pageBreakBefore')); if (pb !== undefined) p.pageBreakBefore = pb;
  const kn = toggle(kid(pPr, 'keepNext')); if (kn !== undefined) p.keepNext = kn;
  const cs = toggle(kid(pPr, 'contextualSpacing')); if (cs !== undefined) p.contextualSpacing = cs;
  const numPr = kid(pPr, 'numPr');
  if (numPr) {
    const numId = attr(kid(numPr, 'numId'), 'val');
    if (numId !== undefined) p.numId = numId;
    const ilvl = attr(kid(numPr, 'ilvl'), 'val');
    if (ilvl !== undefined) p.ilvl = Number(ilvl);
  }
  const shd = attr(kid(pPr, 'shd'), 'fill');
  if (shd && /^[0-9a-f]{6}$/i.test(shd)) p.shading = shd.toUpperCase();
  const bottom = kid(kid(pPr, 'pBdr'), 'bottom');
  if (bottom && attr(bottom, 'val') !== 'none' && attr(bottom, 'val') !== 'nil') {
    const c = attr(bottom, 'color');
    p.borderBottom = { width: Number(attr(bottom, 'sz') ?? 4) / 8, color: c && c !== 'auto' ? c : '000000' };
  }
  const ps = attr(kid(pPr, 'pStyle'), 'val'); if (ps) p.styleId = ps;
  const ol = attr(kid(pPr, 'outlineLvl'), 'val'); if (ol !== undefined && /^\d$/.test(ol)) p.outline = Number(ol);
  return p;
}

const clean = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

/* ------------------------------------------------------------------ Styles, theme, numbering */

interface StyleDef {
  type: string;
  name?: string;
  basedOn?: string;
  ppr: ParaProps;
  rpr: RunProps;
  borders?: { on: boolean; color: string };
}

interface NumLevel {
  start: number;
  fmt: string;
  text: string;
  ppr: ParaProps;
  rpr: RunProps;
}

class Context {
  styles = new Map<string, StyleDef>();
  defaultParaStyle?: string;
  docRPr: RunProps = {};
  docPPr: ParaProps = {};
  theme = { major: 'Calibri Light', minor: 'Calibri' };
  abstract = new Map<string, Map<number, NumLevel>>();
  nums = new Map<string, { abstractId: string; overrides: Map<number, number> }>();
  counters = new Map<string, number[]>();
  defaultTab = 36;
  /** Word compatibility mode: 15 = Word 2013+. Older modes shift tables left by their cell padding. */
  compatMode = 14;
  /** Paragraph/run properties from the enclosing table's style, applied to cell paragraphs in the default style. */
  cellStyle: { ppr: ParaProps; rpr: RunProps } | null = null;
  warnings = new Set<string>();
  /** Complex field state across runs: inside the instruction part, or showing a PAGE/NUMPAGES result. */
  field: { phase: 'instr' | 'result'; instr: string; dynamic?: 'PAGE' | 'NUMPAGES'; link?: string } | null = null;
  /** The address of the w:hyperlink being read, if any. */
  link: string | undefined;
  /** Headers and footers differ on odd and even pages (settings.xml). */
  evenAndOdd = false;
  footnoteFmt = 'decimal';
  endnoteFmt = 'lowerRoman';
  /** Footnote and endnote bodies by id, with the part they live in (for their images and links). */
  notes: Record<'footnote' | 'endnote', { part: Part; byId: Map<string, El> } | undefined> = { footnote: undefined, endnote: undefined };
  noteCount = { footnote: 0, endnote: 0 };
  /** The mark of the note being read: its w:footnoteRef prints it. */
  noteMark: string | null = null;
  endnotes: Block[][] = [];
  /** Text box content found in the paragraph being read; it goes right after that paragraph. */
  floating: Block[] = [];

  constructor(readonly files: Record<string, Uint8Array>) {}

  text(path: string): string | undefined {
    const f = this.files[path];
    return f ? strFromU8(f) : undefined;
  }

  styleChain(id: string | undefined): StyleDef[] {
    const chain: StyleDef[] = [];
    const seen = new Set<string>();
    while (id && !seen.has(id)) {
      seen.add(id);
      const s = this.styles.get(id);
      if (!s) break;
      chain.unshift(s);
      id = s.basedOn;
    }
    return chain;
  }

  resolveFont(p: RunProps): string | undefined {
    if (p.font) return p.font;
    if (p.fontTheme) return this.theme[p.fontTheme];
    return undefined;
  }
}

function loadStyles(ctx: Context) {
  const theme = ctx.text('word/theme/theme1.xml');
  if (theme) {
    const doc = parseXml(theme).documentElement as El;
    const major = attr(kid(find(doc, 'majorFont'), 'latin'), 'typeface');
    const minor = attr(kid(find(doc, 'minorFont'), 'latin'), 'typeface');
    if (major) ctx.theme.major = major;
    if (minor) ctx.theme.minor = minor;
  }
  const settings = ctx.text('word/settings.xml');
  if (settings) {
    const root = parseXml(settings).documentElement as El;
    const tab = attr(find(root, 'defaultTabStop'), 'val');
    if (tab) ctx.defaultTab = Number(tab) / 20 || 36;
    ctx.evenAndOdd = !!toggle(kid(root, 'evenAndOddHeaders'));
    ctx.footnoteFmt = attr(kid(kid(root, 'footnotePr'), 'numFmt'), 'val') ?? ctx.footnoteFmt;
    ctx.endnoteFmt = attr(kid(kid(root, 'endnotePr'), 'numFmt'), 'val') ?? ctx.endnoteFmt;
    for (const cs of kids(find(root, 'compat'), 'compatSetting')) {
      if (attr(cs, 'name') === 'compatibilityMode') ctx.compatMode = Number(attr(cs, 'val') ?? 15);
    }
  }
  const stylesXml = ctx.text('word/styles.xml');
  if (stylesXml) {
    const root = parseXml(stylesXml).documentElement as El;
    const defaults = kid(root, 'docDefaults');
    ctx.docRPr = readRPr(kid(kid(defaults, 'rPrDefault'), 'rPr'));
    ctx.docPPr = readPPr(kid(kid(defaults, 'pPrDefault'), 'pPr'));
    for (const s of kids(root, 'style')) {
      const id = attr(s, 'styleId');
      if (!id) continue;
      const type = attr(s, 'type') ?? 'paragraph';
      const def: StyleDef = { type, name: attr(kid(s, 'name'), 'val'), basedOn: attr(kid(s, 'basedOn'), 'val'), ppr: readPPr(kid(s, 'pPr')), rpr: readRPr(kid(s, 'rPr')) };
      const tblBorders = kid(kid(s, 'tblPr'), 'tblBorders');
      if (tblBorders) def.borders = readBorders(tblBorders);
      ctx.styles.set(id, def);
      if (type === 'paragraph' && attr(s, 'default') === '1') ctx.defaultParaStyle = id;
    }
  }
  const numbering = ctx.text('word/numbering.xml');
  if (numbering) {
    const root = parseXml(numbering).documentElement as El;
    for (const a of kids(root, 'abstractNum')) {
      const levels = new Map<number, NumLevel>();
      for (const l of kids(a, 'lvl')) {
        levels.set(Number(attr(l, 'ilvl') ?? 0), {
          start: Number(attr(kid(l, 'start'), 'val') ?? 1),
          fmt: attr(kid(l, 'numFmt'), 'val') ?? 'decimal',
          text: attr(kid(l, 'lvlText'), 'val') ?? '',
          ppr: readPPr(kid(l, 'pPr')),
          rpr: readRPr(kid(l, 'rPr')),
        });
      }
      ctx.abstract.set(attr(a, 'abstractNumId') ?? '', levels);
    }
    for (const n of kids(root, 'num')) {
      const overrides = new Map<number, number>();
      for (const o of kids(n, 'lvlOverride')) {
        const start = attr(kid(o, 'startOverride'), 'val');
        if (start !== undefined) overrides.set(Number(attr(o, 'ilvl') ?? 0), Number(start));
      }
      ctx.nums.set(attr(n, 'numId') ?? '', { abstractId: attr(kid(n, 'abstractNumId'), 'val') ?? '', overrides });
    }
  }
}

function readBorders(el: El): { on: boolean; color: string } {
  let on = false;
  let color = '000000';
  for (const b of kids(el)) {
    const v = attr(b, 'val');
    if (v && v !== 'nil' && v !== 'none') {
      on = true;
      const c = attr(b, 'color');
      if (c && c !== 'auto') color = c;
    }
  }
  return { on, color };
}

/* ------------------------------------------------------------------ List labels */

function roman(n: number): string {
  const map: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let out = '';
  for (const [v, s] of map) while (n >= v) { out += s; n -= v; }
  return out;
}

function letters(n: number): string {
  let s = '';
  while (n > 0) { n--; s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26); }
  return s;
}

function formatNumber(n: number, fmt: string): string {
  switch (fmt) {
    case 'lowerLetter': return letters(n);
    case 'upperLetter': return letters(n).toUpperCase();
    case 'lowerRoman': return roman(n);
    case 'upperRoman': return roman(n).toUpperCase();
    case 'decimalZero': return n < 10 ? `0${n}` : String(n);
    case 'none': return '';
    default: return String(n);
  }
}

/** Word bullets often use private-use characters from the Symbol/Wingdings fonts. */
function bulletText(text: string): string {
  // Map Symbol/Wingdings private-use bullets to real Unicode shapes.
  return [...text].map((c) => {
    const cp = c.codePointAt(0)!;
    // Symbol/Wingdings private-use characters have no Unicode meaning; geometric shapes (● ○ ■ ✓) are kept
    // and drawn with the symbols fallback font.
    if (cp >= 0xf000 && cp <= 0xf0ff) return cp === 0xf06f ? '\u25CB' : cp === 0xf0a7 || cp === 0xf06e ? '\u25AA' : '\u2022';
    // A black circle bullet looks like a text bullet in Word; the symbol font's ● is much larger.
    if (cp === 0x25cf) return '\u2022';
    return c;
  }).join('');
}

function listLabel(ctx: Context, numId: string, ilvl: number): { text: string; level: NumLevel } | undefined {
  const num = ctx.nums.get(numId);
  if (!num || numId === '0') return undefined;
  const levels = ctx.abstract.get(num.abstractId);
  const level = levels?.get(ilvl);
  if (!levels || !level) return undefined;
  const counters = ctx.counters.get(numId) ?? [];
  const startOf = (l: number) => num.overrides.get(l) ?? levels.get(l)?.start ?? 1;
  counters[ilvl] = counters[ilvl] === undefined ? startOf(ilvl) : counters[ilvl]! + 1;
  for (let l = ilvl + 1; l < 9; l++) counters[l] = undefined as unknown as number;
  ctx.counters.set(numId, counters);
  if (level.fmt === 'bullet') return { text: bulletText(level.text), level };
  const text = level.text.replace(/%(\d)/g, (_, d: string) => {
    const l = Number(d) - 1;
    return formatNumber(counters[l] ?? startOf(l), levels.get(l)?.fmt ?? 'decimal');
  });
  return { text, level };
}

/* ------------------------------------------------------------------ Body */

interface Part {
  path: string;
  rels: Map<string, string>;
  /** External hyperlink targets by relationship id. */
  links: Map<string, string>;
}

/** Links that become clickable in the PDF: the web and e-mail. Anything else (file:, javascript:) stays plain text. */
const LINK_SCHEME = /^(https?:\/\/|mailto:)/i;

function loadPart(ctx: Context, partPath: string): Part {
  const dir = partPath.slice(0, partPath.lastIndexOf('/'));
  const relsPath = `${dir}/_rels/${partPath.slice(dir.length + 1)}.rels`;
  const rels = new Map<string, string>();
  const links = new Map<string, string>();
  const xml = ctx.text(relsPath);
  if (xml) {
    for (const r of kids(parseXml(xml).documentElement as El, 'Relationship')) {
      const id = r.getAttribute('Id');
      const target = r.getAttribute('Target');
      if (!id || !target) continue;
      if (r.getAttribute('TargetMode') === 'External') {
        // Only recorded: an address in the PDF, never fetched.
        if (/\/hyperlink$/.test(r.getAttribute('Type') ?? '')) links.set(id, target);
        continue;
      }
      rels.set(id, target.startsWith('/') ? target.slice(1) : normalize(`${dir}/${target}`));
    }
  }
  return { path: partPath, rels, links };
}

/** The address a hyperlink keeps in the PDF, or undefined (with a warning) when it cannot be one. */
function linkTarget(ctx: Context, url: string | undefined, anchor: string | undefined): string | undefined {
  if (url && LINK_SCHEME.test(url.trim())) return url.trim();
  if (url) ctx.warnings.add('LINK_SCHEME_SKIPPED');
  else if (anchor) return `#${anchor}`;
  return undefined;
}

function normalize(p: string): string {
  const out: string[] = [];
  for (const seg of p.split('/')) {
    if (seg === '..') out.pop();
    else if (seg !== '.' && seg !== '') out.push(seg);
  }
  return out.join('/');
}

function paragraphStyle(ctx: Context, pp: ParaProps, styleId: string | undefined): { style: ParagraphStyle; runBase: RunProps } {
  const chain = ctx.styleChain(styleId ?? ctx.defaultParaStyle);
  const merged: ParaProps = { ...clean(ctx.docPPr) };
  let runBase: RunProps = { ...clean(ctx.docRPr) };
  for (const s of chain) {
    Object.assign(merged, clean(s.ppr));
    runBase = { ...runBase, ...clean(s.rpr) };
    if (s.rpr.font) delete runBase.fontTheme;
  }
  const effectiveStyle = styleId ?? ctx.defaultParaStyle;
  if (ctx.cellStyle && (effectiveStyle === ctx.defaultParaStyle || effectiveStyle === undefined)) {
    // Word lets the table style override Normal inside cells (e.g. Table Grid removes spacing after).
    Object.assign(merged, clean(ctx.cellStyle.ppr));
    runBase = { ...runBase, ...clean(ctx.cellStyle.rpr) };
  }
  Object.assign(merged, clean(pp));
  // Unlike other properties, tab stops add up along the chain; a "clear" removes an inherited stop.
  const stops = new Map<number, TabStop['align']>();
  const levels = [ctx.docPPr, ...chain.map((s) => s.ppr), ...(ctx.cellStyle && (effectiveStyle === ctx.defaultParaStyle || effectiveStyle === undefined) ? [ctx.cellStyle.ppr] : []), pp];
  for (const level of levels) {
    for (const t of level.tabs ?? []) {
      const key = Math.round(t.pos * 20);
      if (t.val === 'clear') stops.delete(key);
      else if (t.val !== 'bar' && t.val !== 'num') stops.set(key, t.val === 'center' ? 'center' : t.val === 'right' || t.val === 'end' || t.val === 'decimal' ? 'right' : 'left');
    }
  }
  const tabs = [...stops.entries()].sort((a, b) => a[0] - b[0]).map(([k, align]) => ({ pos: k / 20, align }));
  const style: ParagraphStyle = {
    align: merged.align ?? 'left',
    spaceBefore: merged.spaceBefore ?? 0,
    spaceAfter: merged.spaceAfter ?? 0,
    line: merged.line ?? { rule: 'auto', value: 1 },
    indentLeft: merged.indentLeft ?? 0,
    indentRight: merged.indentRight ?? 0,
    firstLine: merged.firstLine ?? 0,
    pageBreakBefore: merged.pageBreakBefore ?? false,
    keepNext: merged.keepNext ?? false,
    contextualSpacing: merged.contextualSpacing ?? false,
    styleId: styleId ?? ctx.defaultParaStyle,
    ...(outlineLevel(ctx, merged, styleId) !== undefined ? { outline: outlineLevel(ctx, merged, styleId) } : {}),
    shading: merged.shading,
    borderBottom: merged.borderBottom,
    ...(tabs.length ? { tabs } : {}),
  };
  return { style, runBase };
}

/** Outline level from w:outlineLvl (9 is body text), else from a built-in "heading N" style name. */
function outlineLevel(ctx: Context, merged: ParaProps, styleId: string | undefined): number | undefined {
  if (merged.outline !== undefined) return merged.outline < 9 ? merged.outline : undefined;
  for (const s of ctx.styleChain(styleId).reverse()) {
    const m = /^heading ([1-9])$/i.exec(s.name ?? '');
    if (m) return Number(m[1]) - 1;
  }
  return undefined;
}

function finalizeRun(ctx: Context, base: RunProps, direct: RunProps): RunStyle {
  let props: RunProps = { ...base };
  const charStyle = direct.charStyle;
  for (const s of ctx.styleChain(charStyle)) {
    props = { ...props, ...clean(s.rpr) };
    if (s.rpr.font) delete props.fontTheme;
  }
  props = { ...props, ...clean(direct) };
  if (direct.font) delete props.fontTheme;
  // Word's built-in fallback when nothing sets a font or size: Times New Roman, 10 pt.
  const font = ctx.resolveFont(props) ?? 'Times New Roman';
  const autoColor = !props.color || props.color === 'auto';
  return {
    font,
    size: props.size ?? 10,
    bold: props.bold ?? false,
    italic: props.italic ?? false,
    underline: props.underline ?? false,
    strike: props.strike ?? false,
    color: autoColor ? '000000' : props.color!,
    autoColor,
    highlight: props.highlight,
    vertAlign: props.vertAlign,
    caps: props.caps ?? false,
  };
}

function readImage(ctx: Context, part: Part, drawing: El): Inline | undefined {
  const extent = find(drawing, 'extent');
  const blip = find(drawing, 'blip');
  readTextBoxes(ctx, part, drawing);
  if (!blip) return undefined;
  if (kid(drawing, 'anchor')) ctx.warnings.add('FLOATING_IMAGE_INLINED');
  const target = part.rels.get(rAttr(blip, 'embed') ?? '');
  const bytes = target ? ctx.files[target] : undefined;
  if (!bytes) return undefined;
  const format = bytes[0] === 0x89 && bytes[1] === 0x50 ? 'png' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'jpg' : undefined;
  if (!format) {
    ctx.warnings.add('UNSUPPORTED_IMAGE_FORMAT');
    return undefined;
  }
  const cx = Number(extent?.getAttribute('cx') ?? 0) / 12700;
  const cy = Number(extent?.getAttribute('cy') ?? 0) / 12700;
  if (!cx || !cy) return undefined;
  return { kind: 'image', bytes, format, width: cx, height: cy };
}

/** Text boxes keep their text: it is laid out after the paragraph that anchors them, in reading order. */
function readTextBoxes(ctx: Context, part: Part, shape: El) {
  const boxes: El[] = [];
  const walk = (el: El) => { for (const c of kids(el)) { if (c.localName === 'txbxContent') boxes.push(c); else walk(c); } };
  walk(shape);
  if (!boxes.length) return;
  for (const box of boxes) {
    const outer = { field: ctx.field, link: ctx.link, cell: ctx.cellStyle, floating: ctx.floating };
    ctx.field = null; ctx.link = undefined; ctx.cellStyle = null; ctx.floating = [];
    const blocks = readBlocks(ctx, part, box);
    const nested = ctx.floating;
    Object.assign(ctx, { field: outer.field, link: outer.link, cellStyle: outer.cell, floating: outer.floating });
    ctx.floating.push(...blocks, ...nested);
  }
  ctx.warnings.add('TEXTBOX_INLINED');
}

/** The mark of the next footnote or endnote, and its content laid out from the notes part. */
function readNote(ctx: Context, kind: 'footnote' | 'endnote', id: string | undefined, custom: boolean): { mark: string; blocks?: Block[] } {
  const n = ++ctx.noteCount[kind];
  const mark = custom ? '' : formatNumber(n, kind === 'footnote' ? ctx.footnoteFmt : ctx.endnoteFmt);
  const notes = ctx.notes[kind];
  const el = id !== undefined ? notes?.byId.get(id) : undefined;
  if (!notes || !el) return { mark };
  const outer = { field: ctx.field, link: ctx.link, cell: ctx.cellStyle, floating: ctx.floating, mark: ctx.noteMark };
  ctx.field = null; ctx.link = undefined; ctx.cellStyle = null; ctx.floating = []; ctx.noteMark = mark;
  const blocks = readBlocks(ctx, notes.part, el);
  Object.assign(ctx, { field: outer.field, link: outer.link, cellStyle: outer.cell, floating: outer.floating, noteMark: outer.mark });
  return { mark, blocks };
}

function readRunContent(ctx: Context, part: Part, r: El, base: RunProps, out: Inline[]) {
  const style = finalizeRun(ctx, base, readRPr(kid(r, 'rPr')));
  const link = ctx.field?.phase === 'result' ? ctx.field.link ?? ctx.link : ctx.link;
  if (link) style.link = link;
  if (style.size === 0) return; // hidden text
  const push = (text: string) => {
    if (ctx.field?.phase === 'instr') return;
    if (ctx.field?.phase === 'result' && ctx.field.dynamic) return; // replaced by the live value
    if (!text) return;
    if (style.caps) text = text.toUpperCase();
    const last = out[out.length - 1];
    if (last?.kind === 'text' && last.style === style) last.text += text;
    else out.push({ kind: 'text', text, style });
  };
  for (const c of kids(r)) {
    switch (c.localName) {
      case 't': push(c.textContent ?? ''); break;
      case 'tab': if (!ctx.field || ctx.field.phase === 'result') out.push({ kind: 'tab', style }); break;
      case 'ptab': {
        const align = attr(c, 'alignment');
        if (!ctx.field || ctx.field.phase === 'result') out.push({ kind: 'tab', style, align: align === 'center' || align === 'right' ? align : 'left' });
        break;
      }
      case 'br': {
        const type = attr(c, 'type');
        if (type === 'page') out.push({ kind: 'break', style: { ...style, size: -1 } });
        else if (type === 'column') out.push({ kind: 'break', style: { ...style, size: -2 } });
        else out.push({ kind: 'break', style });
        break;
      }
      case 'cr': out.push({ kind: 'break', style }); break;
      case 'noBreakHyphen': push('-'); break;
      case 'softHyphen': break;
      case 'sym': push('•'); break;
      case 'fldChar': {
        const t = attr(c, 'fldCharType');
        if (t === 'begin') ctx.field = { phase: 'instr', instr: '' };
        else if (t === 'separate' && ctx.field) {
          ctx.field.phase = 'result';
          const instr = ctx.field.instr.trim().split(/\s+/)[0]?.toUpperCase();
          if (instr === 'PAGE' || instr === 'NUMPAGES') {
            ctx.field.dynamic = instr;
            out.push({ kind: 'text', text: `\u0001${instr}\u0001`, style });
          } else if (instr === 'HYPERLINK') {
            // HYPERLINK "https://…" or HYPERLINK \l "bookmark" (a place in the document).
            const args = ctx.field.instr.trim().slice('HYPERLINK'.length);
            const anchor = /\\l\s+"([^"]*)"/i.exec(args)?.[1];
            const url = /^\s*"([^"]+)"/.exec(args.replace(/\\l\s+"[^"]*"/i, ''))?.[1];
            ctx.field.link = linkTarget(ctx, url, anchor);
          }
        } else if (t === 'end') ctx.field = null;
        break;
      }
      case 'instrText': if (ctx.field) ctx.field.instr += c.textContent ?? ''; break;
      case 'drawing': {
        const img = readImage(ctx, part, c);
        if (img) out.push(img);
        break;
      }
      case 'pict': {
        // VML text boxes keep their text; any other legacy shape is left out.
        const before = ctx.floating.length;
        readTextBoxes(ctx, part, c);
        if (ctx.floating.length === before) ctx.warnings.add('LEGACY_SHAPE_SKIPPED');
        break;
      }
      case 'footnoteReference': case 'endnoteReference': {
        if (ctx.noteMark !== null) break; // a note inside a note: Word does not allow it
        const kind = c.localName === 'footnoteReference' ? 'footnote' : 'endnote';
        const note = readNote(ctx, kind, attr(c, 'id'), toggle(kid(c, 'customMarkFollows')) ?? attr(c, 'customMarkFollows') === '1');
        const markStyle = style.vertAlign ? style : { ...style, vertAlign: 'superscript' as const };
        if (note.mark) out.push({ kind: 'text', text: note.mark, style: markStyle });
        if (note.blocks) {
          if (kind === 'footnote') out.push({ kind: 'note', blocks: note.blocks });
          else ctx.endnotes.push(note.blocks);
        }
        break;
      }
      case 'footnoteRef': case 'endnoteRef': {
        if (ctx.noteMark) out.push({ kind: 'text', text: ctx.noteMark, style: style.vertAlign ? style : { ...style, vertAlign: 'superscript' } });
        break;
      }
      case 'AlternateContent': {
        const choice = kid(c, 'Choice') ?? kid(c, 'Fallback');
        const drawing = choice && find(choice, 'drawing');
        if (drawing) { const img = readImage(ctx, part, drawing); if (img) out.push(img); }
        break;
      }
      default: break;
    }
  }
}

function readInlines(ctx: Context, part: Part, container: El, base: RunProps, out: Inline[]) {
  for (const c of kids(container)) {
    switch (c.localName) {
      case 'r': readRunContent(ctx, part, c, base, out); break;
      case 'hyperlink': {
        const outer = ctx.link;
        const id = rAttr(c, 'id');
        ctx.link = linkTarget(ctx, id ? part.links.get(id) : undefined, attr(c, 'anchor')) ?? outer;
        readInlines(ctx, part, c, base, out);
        ctx.link = outer;
        break;
      }
      case 'ins': case 'smartTag': case 'customXml': case 'dir': case 'bdo':
        readInlines(ctx, part, c, base, out); break;
      case 'sdt': readInlines(ctx, part, kid(c, 'sdtContent') ?? c, base, out); break;
      case 'fldSimple': {
        const instr = (attr(c, 'instr') ?? '').trim().split(/\s+/)[0]?.toUpperCase();
        if (instr === 'PAGE' || instr === 'NUMPAGES') {
          const r = find(c, 'r');
          out.push({ kind: 'text', text: `\u0001${instr}\u0001`, style: finalizeRun(ctx, base, readRPr(kid(r, 'rPr'))) });
        } else if (instr === 'HYPERLINK') {
          // The simple form of a HYPERLINK field (QA, 7 December 2026, EX-08): a link like the complex one.
          const full = (attr(c, 'instr') ?? '').trim().slice('HYPERLINK'.length);
          const anchor = /\\l\s+"([^"]*)"/i.exec(full)?.[1];
          const url = /^\s*"([^"]+)"/.exec(full.replace(/\\l\s+"[^"]*"/i, ''))?.[1] ?? /^\s*(\S+)/.exec(full.replace(/\\l\s+"[^"]*"/i, ''))?.[1];
          const outer = ctx.link;
          ctx.link = linkTarget(ctx, url, anchor) ?? outer;
          readInlines(ctx, part, c, base, out);
          ctx.link = outer;
        } else readInlines(ctx, part, c, base, out);
        break;
      }
      case 'bookmarkStart': {
        const name = attr(c, 'name');
        if (name && name !== '_GoBack') out.push({ kind: 'anchor', name });
        break;
      }
      case 'del': case 'moveFrom': break;
      default: break;
    }
  }
}

function readParagraph(ctx: Context, part: Part, p: El): Paragraph {
  const pPr = kid(p, 'pPr');
  const direct = readPPr(pPr);
  const styleId = direct.styleId;
  // Numbering may come from the paragraph or from its style.
  let numId = direct.numId;
  let ilvl = direct.ilvl;
  if (numId === undefined) {
    for (const s of ctx.styleChain(styleId ?? ctx.defaultParaStyle)) {
      if (s.ppr.numId !== undefined) { numId = s.ppr.numId; ilvl = s.ppr.ilvl ?? ilvl; }
    }
  }
  const label = numId !== undefined ? listLabel(ctx, numId, ilvl ?? 0) : undefined;
  // Indents: style < numbering level < direct formatting.
  const withNumbering: ParaProps = { ...clean(label?.level.ppr ?? {}), ...clean(direct) };
  const { style, runBase } = paragraphStyle(ctx, withNumbering, styleId);
  if (label && direct.indentLeft === undefined && label.level.ppr.indentLeft !== undefined) {
    style.indentLeft = label.level.ppr.indentLeft;
    style.firstLine = label.level.ppr.firstLine ?? style.firstLine;
  }
  const paraMark = readRPr(kid(pPr, 'rPr'));
  const inlines: Inline[] = [];
  readInlines(ctx, part, p, runBase, inlines);
  const para: Paragraph = { type: 'paragraph', style, inlines };
  if (label?.text) {
    const labelProps = { ...runBase, ...clean(paraMark), ...clean(label.level.rpr) };
    const st = finalizeRun(ctx, labelProps, {});
    if (label.level.fmt === 'bullet') {
      // Symbol/Wingdings bullets render larger than a text bullet; compensate a little.
      const fromSymbolFont = /symbol|wingdings/i.test(label.level.rpr.font ?? '');
      st.font = ctx.resolveFont(runBase) ?? ctx.theme.minor;
      if (fromSymbolFont && label.text === '\u2022') st.size *= 1.3;
    }
    para.label = { text: label.text, style: st };
  }
  // An empty paragraph still takes one line in the font of its paragraph mark.
  if (inlines.length === 0) para.inlines.push({ kind: 'text', text: '', style: finalizeRun(ctx, runBase, paraMark) });
  return para;
}

function isDark(hex: string): boolean {
  const n = parseInt(hex, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

/** Word draws "automatic" text color as white on dark shading. */
function whitenAuto(blocks: Block[]) {
  for (const b of blocks) {
    if (b.type !== 'paragraph') continue;
    for (const i of b.inlines) if ('style' in i && i.style.autoColor) i.style = { ...i.style, color: 'FFFFFF' };
    if (b.label?.style.autoColor) b.label.style = { ...b.label.style, color: 'FFFFFF' };
  }
}

function readTable(ctx: Context, part: Part, tbl: El): Table {
  const tblPr = kid(tbl, 'tblPr');
  const styleId = attr(kid(tblPr, 'tblStyle'), 'val');
  let borders = { on: false, color: '000000' };
  const tableStyle = { ppr: {} as ParaProps, rpr: {} as RunProps };
  for (const s of ctx.styleChain(styleId)) {
    if (s.borders) borders = s.borders;
    Object.assign(tableStyle.ppr, clean(s.ppr));
    Object.assign(tableStyle.rpr, clean(s.rpr));
  }
  const outerCellStyle = ctx.cellStyle;
  ctx.cellStyle = tableStyle;
  const direct = kid(tblPr, 'tblBorders');
  if (direct) borders = readBorders(direct);
  let columns = kids(kid(tbl, 'tblGrid'), 'gridCol').map((g) => twip(attr(g, 'w')) ?? 0);
  // Widths each cell declares (dxa only), by grid position: used when the grid is missing or short.
  const cellWidths: (number | undefined)[] = [];
  const mar = kid(tblPr, 'tblCellMar');
  const pad = (side: string, alt: string, d: number) => twip(attr(kid(mar, side) ?? kid(mar, alt), 'w')) ?? d;
  const rows: TableRow[] = [];
  for (const tr of unwrapped(tbl, 'tr')) {
    const trPr = kid(tr, 'trPr');
    const cells: TableCell[] = [];
    for (const cell of unwrapped(tr, 'tc')) {
      const tcPr = kid(cell, 'tcPr');
      const vm = kid(tcPr, 'vMerge');
      const shading = attr(kid(tcPr, 'shd'), 'fill');
      const cellBlocks = readBlocks(ctx, part, cell);
      const tcBorders = kid(tcPr, 'tcBorders');
      let cellBorders: TableCell['borders'];
      if (tcBorders) {
        cellBorders = {};
        for (const side of ['top', 'right', 'bottom', 'left'] as const) {
          const el = kid(tcBorders, side) ?? kid(tcBorders, side === 'left' ? 'start' : side === 'right' ? 'end' : side);
          if (!el) continue;
          const v = attr(el, 'val');
          const c = attr(el, 'color');
          cellBorders[side] = !v || v === 'nil' || v === 'none' ? null : { width: Math.max(0.25, Number(attr(el, 'sz') ?? 4) / 8), color: c && c !== 'auto' ? c : '000000' };
        }
      }
      if (shading && /^[0-9a-f]{6}$/i.test(shading) && isDark(shading)) whitenAuto(cellBlocks);
      const span = Number(attr(kid(tcPr, 'gridSpan'), 'val') ?? 1);
      const tcW = kid(tcPr, 'tcW');
      const grid = cells.reduce((n, c) => n + c.span, 0);
      if (span === 1 && attr(tcW, 'type') === 'dxa') {
        const w = twip(attr(tcW, 'w'));
        if (w && w > 0) cellWidths[grid] = Math.max(cellWidths[grid] ?? 0, w);
      }
      cells.push({
        blocks: cellBlocks,
        span,
        vMerge: vm ? (attr(vm, 'val') === 'restart' ? 'restart' : 'continue') : undefined,
        shading: shading && /^[0-9a-f]{6}$/i.test(shading) ? shading.toUpperCase() : undefined,
        vAlign: (attr(kid(tcPr, 'vAlign'), 'val') as 'top' | 'center' | 'bottom') ?? 'top',
        borders: cellBorders,
      });
    }
    rows.push({ cells, minHeight: twip(attr(kid(trPr, 'trHeight'), 'val')) ?? 0, header: !!toggle(kid(trPr, 'tblHeader')) });
  }
  ctx.cellStyle = outerCellStyle;
  // Google Docs and other generators often omit <w:tblGrid>: take the widths the cells declare.
  const gridCount = Math.max(0, ...rows.map((r) => r.cells.reduce((n, c) => n + c.span, 0)));
  if (columns.length < gridCount) {
    const derived = Array.from({ length: gridCount }, (_, i) => columns[i] || cellWidths[i]);
    if (derived.every((w) => w !== undefined && w > 0)) columns = derived as number[];
  }
  return {
    type: 'table',
    columns,
    rows,
    borders: borders.on,
    borderColor: borders.color,
    indent: (twip(attr(kid(tblPr, 'tblInd'), 'w')) ?? 0) - (ctx.compatMode < 15 ? pad('left', 'start', 5.4) : 0),
    cellPadding: { top: pad('top', 'top', 0), bottom: pad('bottom', 'bottom', 0), left: pad('left', 'start', 5.4), right: pad('right', 'end', 5.4) },
  };
}

/** The default header and footer a section's properties point to. */
function hfRefs(sect: El | undefined): HeaderFooterRefs {
  const ref = (kind: 'header' | 'footer', type: string) => {
    const r = kids(sect, `${kind}Reference`).find((x) => (attr(x, 'type') ?? 'default') === type);
    return r ? rAttr(r, 'id') : undefined;
  };
  return {
    header: ref('header', 'default'), footer: ref('footer', 'default'),
    firstHeader: ref('header', 'first'), firstFooter: ref('footer', 'first'),
    evenHeader: ref('header', 'even'), evenFooter: ref('footer', 'even'),
    titlePg: !!toggle(kid(sect, 'titlePg')),
  };
}

/** Columns of a section, or undefined for one. */
function readCols(sect: El | undefined): PageSetup['columns'] {
  const cols = kid(sect, 'cols');
  const count = Math.min(Number(attr(cols, 'num') ?? 1) || 1, 10);
  if (count < 2) return undefined;
  return { count, space: twip(attr(cols, 'space')) ?? 36 };
}

/** A section as written in the document: its setup, header and footer references, and how it starts. */
function sectionOf(sect: El | undefined): { page: PageSetup; refs: HeaderFooterRefs; continuous: boolean } {
  const { width, height, margin } = readPage(sect);
  const columns = readCols(sect);
  return { page: { width, height, margin, ...(columns ? { columns } : {}) }, refs: hfRefs(sect), continuous: attr(kid(sect, 'type'), 'val') === 'continuous' };
}

function readBlocks(ctx: Context, part: Part, container: El): Block[] {
  const blocks: Block[] = [];
  for (const c of kids(container)) {
    if (c.localName === 'p') {
      const outer = ctx.floating;
      ctx.floating = [];
      blocks.push(readParagraph(ctx, part, c));
      blocks.push(...ctx.floating);
      ctx.floating = outer;
      // A section break inside a paragraph starts a new page (next-page sections).
      const sect = kid(kid(c, 'pPr'), 'sectPr');
      if (sect) {
        // Whether this break starts a new page depends on how the next section starts: decided in readDocx.
        const own = sectionOf(sect);
        blocks.push({ type: 'pageBreak', section: own.page, hfRefs: own.refs, startsContinuous: own.continuous });
      }
    } else if (c.localName === 'tbl') blocks.push(readTable(ctx, part, c));
    else if (c.localName === 'sdt') blocks.push(...readBlocks(ctx, part, kid(c, 'sdtContent') ?? c));
    else if (c.localName === 'customXml') blocks.push(...readBlocks(ctx, part, c));
  }
  return blocks;
}

function readPage(sect: El | undefined): PageSetup & { header: number; footer: number } {
  const pgSz = kid(sect, 'pgSz');
  const pgMar = kid(sect, 'pgMar');
  const w = twip(attr(pgSz, 'w')) ?? 612;
  const h = twip(attr(pgSz, 'h')) ?? 792;
  const landscape = attr(pgSz, 'orient') === 'landscape';
  return {
    width: landscape ? Math.max(w, h) : w,
    height: landscape ? Math.min(w, h) : h,
    margin: {
      top: Math.abs(twip(attr(pgMar, 'top')) ?? 72),
      right: twip(attr(pgMar, 'right')) ?? 72,
      bottom: Math.abs(twip(attr(pgMar, 'bottom')) ?? 72),
      left: (twip(attr(pgMar, 'left')) ?? 72) + (twip(attr(pgMar, 'gutter')) ?? 0),
    },
    header: twip(attr(pgMar, 'header')) ?? 36,
    footer: twip(attr(pgMar, 'footer')) ?? 36,
  };
}

export interface ParsedDocx extends DocModel {
  header?: Block[];
  footer?: Block[];
  headerDistance: number;
  footerDistance: number;
}

/** Ceilings for what a .docx may expand to in memory. Real documents stay far below them. */
export const DOCX_LIMITS = { partBytes: 64 * 1024 * 1024, totalBytes: 256 * 1024 * 1024, entries: 5000 };

export class DocxError extends Error {
  constructor(readonly code: 'NOT_DOCX' | 'ENCRYPTED_DOCX' | 'CORRUPT_DOCX' | 'DOCX_TOO_LARGE', message?: string) {
    super(message ?? code);
    this.name = 'DocxError';
  }
}

/** True when the bytes look like a Word .docx package. */
export function isDocx(bytes: Uint8Array): boolean {
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04)) return false;
  try {
    let found = false;
    unzipSync(bytes, { filter: (f) => { if (f.name === 'word/document.xml') found = true; return false; } });
    return found;
  } catch {
    return false;
  }
}

export function parseDocx(bytes: Uint8Array): ParsedDocx {
  // Encrypted Office files are OLE containers, not zips.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) throw new DocxError('ENCRYPTED_DOCX');
  let files: Record<string, Uint8Array>;
  // Guard against zip bombs: a few MB can declare gigabytes of content. Only the parts the
  // converter reads are extracted, and their declared sizes are capped before inflating.
  let total = 0;
  let count = 0;
  let tooLarge: string | undefined;
  const take = (f: { name: string; size: number; originalSize: number }) => {
    // Deflate never grows data by more than a few bytes per block: a compressed part much larger
    // than its declared size is lying about it, so the cap above would not hold.
    if (f.size > f.originalSize * 1.01 + 1024) tooLarge ??= `${f.name} hides its real size`;
    total += f.originalSize;
    if (f.originalSize > DOCX_LIMITS.partBytes) tooLarge ??= `${f.name} declares ${f.originalSize} bytes`;
    if (total > DOCX_LIMITS.totalBytes) tooLarge ??= `content declares ${total} bytes`;
    return !tooLarge;
  };
  try {
    // First the XML parts and relationships, then only the media those relationships point to.
    files = unzipSync(bytes, {
      filter: (f) => {
        if (++count > DOCX_LIMITS.entries) tooLarge ??= 'too many parts';
        if (!/^word\/.*\.(xml|rels)$/.test(f.name)) return false;
        return take(f);
      },
    });
    const referenced = new Set<string>();
    for (const [name, data] of Object.entries(files)) {
      if (!name.endsWith('.rels')) continue;
      const dir = name.replace(/_rels\/[^/]+\.rels$/, '');
      for (const m of strFromU8(data).matchAll(/Target="([^"]+)"/g)) {
        const target = m[1]!;
        if (/^[a-z]+:/i.test(target)) continue; // external links are never fetched
        referenced.add(normalize(target.startsWith('/') ? target.slice(1) : dir + target));
      }
    }
    if (!tooLarge && referenced.size) {
      Object.assign(files, unzipSync(bytes, { filter: (f) => !(f.name in files) && referenced.has(f.name) && take(f) }));
    }
  } catch (err) {
    throw new DocxError('CORRUPT_DOCX', String((err as Error).message));
  }
  if (tooLarge) throw new DocxError('DOCX_TOO_LARGE', tooLarge);
  if (!files['word/document.xml']) throw new DocxError('NOT_DOCX');
  // Anything that breaks while reading the parts means a damaged document, with a code callers can explain (D21).
  try {
    return readDocx(files);
  } catch (err) {
    if (err instanceof DocxError) throw err;
    throw new DocxError('CORRUPT_DOCX', String((err as Error)?.message ?? err).slice(0, 200));
  }
}

function readDocx(files: Record<string, Uint8Array>): ParsedDocx {
  const ctx = new Context(files);
  loadStyles(ctx);
  const docPart: Part = loadPart(ctx, 'word/document.xml');
  for (const kind of ['footnote', 'endnote'] as const) {
    const path = `word/${kind}s.xml`;
    const xml = ctx.text(path);
    if (!xml) continue;
    const byId = new Map<string, El>();
    for (const n of kids(parseXml(xml).documentElement as El, kind)) {
      const type = attr(n, 'type');
      if (type && type !== 'normal') continue; // separators
      const id = attr(n, 'id');
      if (id !== undefined) byId.set(id, n);
    }
    ctx.notes[kind] = { part: loadPart(ctx, path), byId };
  }
  const body = kid(parseXml(ctx.text(docPart.path)!).documentElement as El, 'body');
  if (!body) throw new DocxError('CORRUPT_DOCX', 'missing body');
  const blocks = readBlocks(ctx, docPart, body);
  const sect = kid(body, 'sectPr');
  const page = readPage(sect);
  // Each section break carries the setup of the section it closes; the body's sectPr is the last one's.
  const written: { page: PageSetup; refs: HeaderFooterRefs; continuous: boolean; blocks: Block[] }[] = [];
  let current: Block[] = [];
  for (const b of blocks) {
    if (b.type === 'pageBreak' && b.section) {
      written.push({ page: b.section, refs: b.hfRefs ?? {}, continuous: !!b.startsContinuous, blocks: current });
      current = [];
    } else current.push(b);
  }
  written.push({ ...sectionOf(sect), blocks: current });
  // A section that starts "continuous" shares the page with the one before: they are laid out as one,
  // with the setup of the last. Columns are kept only when every part agrees on them.
  const sections: Section[] = [];
  const refs: HeaderFooterRefs[] = [];
  let colCounts: number[] = [];
  const closeCols = () => {
    const last = sections.at(-1);
    if (last && new Set(colCounts).size > 1) {
      ctx.warnings.add('COLUMNS_IGNORED');
      delete last.page.columns;
    }
  };
  written.forEach((w, i) => {
    if (i > 0 && w.continuous) {
      const into = sections.at(-1)!;
      into.blocks.push(...w.blocks);
      into.page = { ...w.page };
      refs[refs.length - 1] = { ...w.refs, ...clean(refs.at(-1)!) };
    } else {
      closeCols();
      colCounts = [];
      sections.push({ page: { ...w.page }, blocks: w.blocks });
      refs.push(w.refs);
    }
    // An empty part (only the paragraph that holds the break) does not count.
    if (w.blocks.some((b) => b.type !== 'paragraph' || b.inlines.some((x) => x.kind !== 'text' || x.text.trim()))) colCounts.push(w.page.columns?.count ?? 1);
  });
  closeCols();

  const parts = new Map<string, Block[] | undefined>();
  const readHfById = (id: string | undefined): Block[] | undefined => {
    if (!id) return undefined;
    if (!parts.has(id)) parts.set(id, readHfPart(id));
    return parts.get(id);
  };
  const readHfPart = (id: string): Block[] | undefined => {
    const target = docPart.rels.get(id);
    const xml = target ? ctx.text(target) : undefined;
    if (!target || !xml) return undefined;
    ctx.field = null;
    ctx.link = undefined;
    const part: Part = loadPart(ctx, target);
    const content = readBlocks(ctx, part, parseXml(xml).documentElement as El);
    const hasText = content.some((b) => b.type !== 'paragraph' || b.inlines.some((i) => (i.kind === 'text' ? !!i.text.trim() : i.kind !== 'anchor' && i.kind !== 'note')));
    return hasText ? content : undefined;
  };
  // Like Word, a section that names no header or footer of a kind keeps the previous section's; the first has none.
  const inherited: Omit<HeaderFooterRefs, 'titlePg'> = {};
  const keys = ['header', 'footer', 'firstHeader', 'firstFooter', 'evenHeader', 'evenFooter'] as const;
  sections.forEach((section, i) => {
    for (const k of keys) inherited[k] = refs[i]![k] ?? inherited[k];
    section.header = readHfById(inherited.header);
    section.footer = readHfById(inherited.footer);
    if (refs[i]!.titlePg) section.first = { header: readHfById(inherited.firstHeader), footer: readHfById(inherited.firstFooter) } satisfies HeaderFooter;
    if (ctx.evenAndOdd) section.even = { header: readHfById(inherited.evenHeader), footer: readHfById(inherited.evenFooter) };
  });

  return {
    page: { width: page.width, height: page.height, margin: page.margin },
    blocks,
    sections,
    defaultTab: ctx.defaultTab,
    warnings: [...ctx.warnings],
    ...(ctx.endnotes.length ? { endnotes: ctx.endnotes } : {}),
    header: sections.at(-1)!.header,
    footer: sections.at(-1)!.footer,
    headerDistance: page.header,
    footerDistance: page.footer,
  };
}
