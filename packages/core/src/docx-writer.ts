/**
 * A small Word (.docx) writer: paragraphs with runs, tables with merged cells, inline pictures, one
 * page size and margins. Enough for what PDF → Word rebuilds (toword.ts), written by hand on fflate
 * so the browser worker carries no extra library. Lengths are in points unless the name says so.
 */
import { zipSync, strToU8 } from 'fflate';

export interface DocxRun {
  text: string;
  font?: string;
  /** Points. */
  size?: number;
  bold?: boolean;
  italic?: boolean;
  /** Hex without '#', e.g. "1F3864". */
  color?: string;
}

export interface DocxParagraph {
  type: 'paragraph';
  runs: DocxRun[];
  style?: 'Heading1' | 'Heading2' | 'Heading3' | 'ListParagraph';
  align?: 'left' | 'center' | 'right' | 'both';
  /** Points from the left margin. */
  indentLeft?: number;
  /** Positive: first line further right; negative: hanging (lists). */
  indentFirstLine?: number;
  /** Points of space above and below. */
  spaceBefore?: number;
  spaceAfter?: number;
  /** Line height as a multiple of single spacing (1 = single). */
  lineSpacing?: number;
  /** Tab stops in points from the left margin (list markers, columns of text). */
  tabs?: number[];
  /** Exact line height in points (spacers between tables and pictures). */
  exactLine?: number;
  pageBreakBefore?: boolean;
}

export interface DocxImage {
  type: 'image';
  data: Uint8Array;
  format: 'png' | 'jpeg';
  /** Size on the page, in points. */
  width: number;
  height: number;
  align?: 'left' | 'center' | 'right';
  indentLeft?: number;
  spaceBefore?: number;
  pageBreakBefore?: boolean;
}

export interface DocxCell {
  blocks: (DocxParagraph | DocxImage)[];
  /** Columns this cell covers. */
  span?: number;
  /** 'start' opens a vertical merge, 'continue' is covered by the cell above. */
  vMerge?: 'start' | 'continue';
  /** Background, hex. */
  fill?: string;
  /** Which edges have a rule; all of them when not given. */
  borders?: { top: boolean; right: boolean; bottom: boolean; left: boolean };
}

export interface DocxTable {
  type: 'table';
  /** Column widths in points. */
  columns: number[];
  rows: { cells: DocxCell[]; height?: number }[];
  indentLeft?: number;
  borders?: boolean;
  pageBreakBefore?: boolean;
}

/**
 * Text set in columns, as a continuous section of its own: the first column's blocks, a column
 * break, then the next column's. Word balances and reflows them; the reading order is the page's.
 */
export interface DocxColumns {
  type: 'columns';
  /** Widths of the columns and of the gaps between them, in points; they add up to the text width. */
  widths: number[];
  gaps: number[];
  columns: (DocxParagraph | DocxImage)[][];
  pageBreakBefore?: boolean;
}

export type DocxBlock = DocxParagraph | DocxImage | DocxTable | DocxColumns;

export interface DocxDocument {
  /** Page size and margins in points. */
  page: { width: number; height: number; margins: { top: number; right: number; bottom: number; left: number } };
  blocks: DocxBlock[];
  /** The body font and size most text uses. */
  defaultFont?: string;
  defaultSize?: number;
  title?: string;
}

const tw = (pt: number) => Math.round(pt * 20); // twips
const emu = (pt: number) => Math.round(pt * 12700);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// XML 1.0 forbids most control characters; PDFs sometimes carry them in text.
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '');

function runXml(r: DocxRun): string {
  const props = [
    r.font ? `<w:rFonts w:ascii="${esc(r.font)}" w:hAnsi="${esc(r.font)}" w:cs="${esc(r.font)}" w:eastAsia="${esc(r.font)}"/>` : '',
    r.bold ? '<w:b/><w:bCs/>' : r.bold === false ? '<w:b w:val="0"/><w:bCs w:val="0"/>' : '',
    r.italic ? '<w:i/><w:iCs/>' : '',
    r.color && r.color !== '000000' ? `<w:color w:val="${r.color}"/>` : '',
    r.size ? `<w:sz w:val="${Math.round(r.size * 2)}"/><w:szCs w:val="${Math.round(r.size * 2)}"/>` : '',
  ].join('');
  // Tabs and line breaks are elements of their own in a run.
  const parts = clean(r.text).split(/(\t|\n)/).filter((p) => p !== '');
  const body = parts.map((p) => (p === '\t' ? '<w:tab/>' : p === '\n' ? '<w:br/>' : `<w:t xml:space="preserve">${esc(p)}</w:t>`)).join('');
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${body}</w:r>`;
}

function pPr(p: { style?: string; align?: string; indentLeft?: number; indentFirstLine?: number; spaceBefore?: number; spaceAfter?: number; lineSpacing?: number; exactLine?: number; tabs?: number[]; pageBreakBefore?: boolean; keepNext?: boolean }): string {
  const ind = p.indentLeft || p.indentFirstLine
    ? `<w:ind w:left="${tw(p.indentLeft ?? 0)}"${p.indentFirstLine && p.indentFirstLine > 0 ? ` w:firstLine="${tw(p.indentFirstLine)}"` : ''}${p.indentFirstLine && p.indentFirstLine < 0 ? ` w:hanging="${tw(-p.indentFirstLine)}"` : ''}/>`
    : '';
  const line = p.exactLine ? ` w:line="${Math.max(tw(1), tw(p.exactLine))}" w:lineRule="exact"` : p.lineSpacing ? ` w:line="${Math.round(p.lineSpacing * 240)}" w:lineRule="auto"` : '';
  const spacing = `<w:spacing w:before="${tw(p.spaceBefore ?? 0)}" w:after="${tw(p.spaceAfter ?? 0)}"${line}/>`;
  return `<w:pPr>${p.style ? `<w:pStyle w:val="${p.style}"/>` : ''}${p.keepNext ? '<w:keepNext/>' : ''}${p.pageBreakBefore ? '<w:pageBreakBefore/>' : ''}${p.tabs?.length ? `<w:tabs>${p.tabs.map((t) => `<w:tab w:val="left" w:pos="${tw(t)}"/>`).join('')}</w:tabs>` : ''}${spacing}${ind}${p.align && p.align !== 'left' ? `<w:jc w:val="${p.align}"/>` : ''}</w:pPr>`;
}

export function buildDocx(doc: DocxDocument): Uint8Array {
  const media: { name: string; data: Uint8Array; rid: string }[] = [];
  let pictureId = 0;

  const imageXml = (img: DocxImage): string => {
    const rid = `rIdImg${media.length + 1}`;
    const name = `image${media.length + 1}.${img.format === 'jpeg' ? 'jpeg' : 'png'}`;
    media.push({ name, data: img.data, rid });
    const id = ++pictureId;
    const cx = emu(img.width), cy = emu(img.height);
    return `<w:p>${pPr({ align: img.align, indentLeft: img.indentLeft, spaceBefore: img.spaceBefore, pageBreakBefore: img.pageBreakBefore })}<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Imagen ${id}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  };

  const paragraphXml = (p: DocxParagraph): string => `<w:p>${pPr({ ...p, keepNext: p.style?.startsWith('Heading') })}${p.runs.map(runXml).join('')}</w:p>`;

  const { page } = doc;
  const margins = `<w:pgSz w:w="${tw(page.width)}" w:h="${tw(page.height)}"${page.width > page.height ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${tw(page.margins.top)}" w:right="${tw(page.margins.right)}" w:bottom="${tw(page.margins.bottom)}" w:left="${tw(page.margins.left)}" w:header="${tw(Math.min(36, page.margins.top / 2))}" w:footer="${tw(Math.min(36, page.margins.bottom / 2))}" w:gutter="0"/>`;
  const usesColumns = doc.blocks.some((b) => b.type === 'columns');
  // Sections in a document with columns start where the last one ended, on the same page.
  const sectPr = (cols = '') => `<w:sectPr>${usesColumns ? '<w:type w:val="continuous"/>' : ''}${margins}${cols}</w:sectPr>`;
  // A paragraph with no height of its own: it carries a section end or a column break.
  const hair = (inner: string, opts: { pageBreakBefore?: boolean } = {}) =>
    `<w:p><w:pPr>${opts.pageBreakBefore ? '<w:pageBreakBefore/>' : ''}<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${inner.startsWith('<w:sectPr') ? inner : ''}</w:pPr>${inner.startsWith('<w:r>') ? inner : ''}</w:p>`;

  const blockXml = (b: DocxBlock): string => {
    if (b.type === 'paragraph') return paragraphXml(b);
    if (b.type === 'image') return imageXml(b);
    if (b.type === 'columns') {
      const cols = `<w:cols w:num="${b.widths.length}" w:equalWidth="0">${b.widths.map((w, i) => `<w:col w:w="${tw(w)}"${i < b.gaps.length ? ` w:space="${tw(b.gaps[i]!)}"` : ''}/>`).join('')}</w:cols>`;
      const inside = b.columns.map((c) => c.map((x) => blockXml(x)).join('')).join(hair('<w:r><w:br w:type="column"/></w:r>'));
      // What came before ends as a one-column section; the columns end as a section of their own.
      return hair(sectPr(), { pageBreakBefore: b.pageBreakBefore }) + inside + hair(sectPr(cols));
    }
    const total = b.columns.reduce((a, c) => a + c, 0);
    const border = b.borders === false ? 'nil' : 'single';
    const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="${border}" w:sz="4" w:space="0" w:color="000000"/>`).join('');
    const rows = b.rows.map((row) => {
      let col = 0;
      const cells = row.cells.map((cell) => {
        const span = cell.span ?? 1;
        const width = b.columns.slice(col, col + span).reduce((a, c) => a + c, 0);
        col += span;
        const blocks = cell.blocks.length ? cell.blocks : [{ type: 'paragraph' as const, runs: [] }];
        const edge = (side: string, on: boolean) => `<w:${side} w:val="${on ? 'single' : 'nil'}"${on ? ' w:sz="4" w:space="0" w:color="000000"' : ''}/>`;
        const cb = cell.borders ? `<w:tcBorders>${edge('top', cell.borders.top)}${edge('left', cell.borders.left)}${edge('bottom', cell.borders.bottom)}${edge('right', cell.borders.right)}</w:tcBorders>` : '';
        const props = `<w:tcW w:w="${tw(width)}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${cell.vMerge ? `<w:vMerge${cell.vMerge === 'start' ? ' w:val="restart"' : ''}/>` : ''}${cb}${cell.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${cell.fill}"/>` : ''}`;
        return `<w:tc><w:tcPr>${props}</w:tcPr>${blocks.map((x) => blockXml(x)).join('')}</w:tc>`;
      }).join('');
      return `<w:tr>${row.height ? `<w:trPr><w:trHeight w:val="${tw(row.height)}"/></w:trPr>` : ''}${cells}</w:tr>`;
    }).join('');
    const tbl = `<w:tbl><w:tblPr><w:tblW w:w="${tw(total)}" w:type="dxa"/>${b.indentLeft ? `<w:tblInd w:w="${tw(b.indentLeft)}" w:type="dxa"/>` : ''}<w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="72" w:type="dxa"/><w:right w:w="72" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr><w:tblGrid>${b.columns.map((c) => `<w:gridCol w:w="${tw(c)}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`;
    // Word needs a paragraph to carry a page break before a table.
    return (b.pageBreakBefore ? paragraphXml({ type: 'paragraph', runs: [], pageBreakBefore: true }) : '') + tbl;
  };

  const body = doc.blocks.map(blockXml).join('');
  const sect = sectPr();
  // A cell or the document must not end with a table: Word wants a paragraph after it.
  const endsWithTable = doc.blocks.length && doc.blocks[doc.blocks.length - 1]!.type === 'table';
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}${endsWithTable ? '<w:p/>' : ''}${sect}</w:body></w:document>`;

  const font = esc(doc.defaultFont ?? 'Calibri');
  const size = Math.round((doc.defaultSize ?? 11) * 2);
  const heading = (id: string, name: string, outline: number, scale: number) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="${outline}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${Math.round(size * scale)}"/></w:rPr></w:style>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}" w:eastAsia="${font}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/><w:lang w:val="es-ES"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${heading('Heading1', 'heading 1', 0, 1.6)}${heading('Heading2', 'heading 2', 1, 1.35)}${heading('Heading3', 'heading 3', 2, 1.15)}<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="34"/><w:qFormat/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;

  const rels = media.map((m) => `<Relationship Id="${m.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${m.name}"/>`).join('');
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`),
    'word/document.xml': strToU8(documentXml),
    'word/styles.xml': strToU8(stylesXml),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${rels}</Relationships>`),
    'docProps/core.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${doc.title ? `<dc:title>${esc(clean(doc.title))}</dc:title>` : ''}<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`),
    'docProps/app.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Hilvana</Application></Properties>`),
  };
  for (const m of media) files[`word/media/${m.name}`] = m.data;
  return zipSync(files, { level: 6 });
}
