import { z } from 'zod';

const pages = z.string().min(1).describe('Page range, 1-based: "1-3,5", "last", "last-1", "4-last", "odd", "even", "all".');
const anchor = z.enum(['top-left', 'top-right', 'top-center', 'bottom-left', 'bottom-right', 'bottom-center', 'center']);
const color = z.string().regex(/^#?[0-9a-fA-F]{6}$/).describe('Hex color, e.g. "#1f3864".');

/** Source steps create the working document. If a recipe starts with any other step, all PDF inputs are merged first. */
export const MergeStep = z.object({
  op: z.literal('merge'),
  files: z.array(z.string()).min(1).optional().describe('Input names to merge, in order. Defaults to every PDF input in the order given.'),
}).strict();

/** Source step for a single PDF: the document as it is, without its protection. */
export const UnlockStep = z.object({ op: z.literal('unlock') }).strict()
  .describe('First step, one PDF input: the document as it is, without encryption or usage restrictions. Files that need a password are opened with the password given with that input on the person\'s device, never in the recipe.');

/** Source step for a single damaged PDF: a repaired, clean copy of it. */
export const RepairStep = z.object({ op: z.literal('repair') }).strict()
  .describe('First step, one PDF input: repairs a damaged PDF (broken cross-reference table, missing trailer, a file cut short, a broken page tree, content that no longer decompresses whole) and continues with the clean copy. The run reports what was recovered and what was lost. A file with nothing to repair stays as it is.');

export const FromImagesStep = z.object({
  op: z.literal('fromImages'),
  files: z.array(z.string()).min(1).optional().describe('Image input names (PNG/JPEG). Defaults to every image input.'),
  pageSize: z.enum(['image', 'a4', 'letter']).optional(),
}).strict();

export const SelectStep = z.object({ op: z.literal('select'), pages }).strict()
  .describe('Keep only these pages, in this order. Drops the rest.');
export const RemoveStep = z.object({ op: z.literal('remove'), pages }).strict()
  .describe('Delete these pages.');
export const RotateStep = z.object({
  op: z.literal('rotate'),
  angle: z.union([z.literal(90), z.literal(180), z.literal(270), z.literal(-90)]),
  pages: pages.optional(),
}).strict();
export const StampTextStep = z.object({
  op: z.literal('stampText'),
  text: z.string().min(1).describe('Text to add. "{date}" is replaced by today\'s date (YYYY-MM-DD).'),
  pages: pages.optional(),
  anchor: anchor.optional(),
  size: z.number().positive().max(200).optional(),
  color: color.optional(),
}).strict();
export const SignStep = z.object({
  op: z.literal('sign'),
  image: z.string().describe('Name of the image input with the signature (PNG with transparency works best).'),
  pages: pages.optional().describe('Defaults to "last".'),
  anchor: anchor.optional(),
  width: z.number().positive().max(600).optional(),
  x: z.number().min(0).max(14400).optional().describe('Exact position: points from the left edge of the visible page to the signature\'s left side. Use with y; overrides anchor.'),
  y: z.number().min(0).max(14400).optional().describe('Exact position: points from the bottom edge of the visible page to the signature\'s bottom. Use with x; overrides anchor.'),
}).strict().refine((s) => (s.x === undefined) === (s.y === undefined), { message: 'x and y go together', path: ['x'] });
export const WatermarkStep = z.object({
  op: z.literal('watermark'),
  text: z.string().min(1),
  pages: pages.optional(),
  opacity: z.number().min(0.05).max(1).optional(),
  color: color.optional(),
}).strict();
export const NumberPagesStep = z.object({
  op: z.literal('numberPages'),
  format: z.string().optional().describe('Supports {n} and {total}, e.g. "Página {n} de {total}".'),
  anchor: anchor.optional(),
  pages: pages.optional(),
}).strict();
export const StripMetadataStep = z.object({ op: z.literal('stripMetadata') }).strict();
export const SetMetadataStep = z.object({
  op: z.literal('setMetadata'),
  title: z.string().optional(),
  author: z.string().optional(),
  subject: z.string().optional(),
}).strict();
export const OptimizeStep = z.object({ op: z.literal('optimize') }).strict()
  .describe('Lossless optimization (same as compress with level "lossless").');
export const CompressStep = z.object({
  op: z.literal('compress'),
  level: z.enum(['lossless', 'balanced', 'strong', 'max']).optional()
    .describe('lossless: no image changes. balanced: images at 150 dpi (default). strong: 110 dpi. max: 72 dpi. Text and vectors are never rasterized.'),
  targetBytes: z.number().int().positive().optional()
    .describe('Try stronger levels until the file is at most this size. Defaults to goals.maxBytes when no level is given.'),
}).strict();

export const SplitStep = z.object({
  op: z.literal('split'),
  ranges: z.array(pages).min(1).max(500).optional()
    .describe('One output file per range, in order (e.g. ["1-3", "4-last"]). Omit for one file per page.'),
}).strict().describe('Last step only: splits the document into several output files.');

export const OcrStep = z.object({
  op: z.literal('ocr'),
  language: z.enum(['spa', 'eng']).optional().describe('Language of the scans: spa (Spanish, default) or eng (English).'),
  force: z.boolean().optional().describe('Also read pages that already have text. By default only pages without text are read.'),
}).strict().describe('OCR on this device: adds an invisible text layer to scanned pages so they can be searched, copied and redacted. The pages look the same.');

export const RedactStep = z.object({
  op: z.literal('redact'),
  terms: z.array(z.string().min(1).max(200)).max(200).optional()
    .describe('Words or numbers to remove wherever they appear. Numbers match with or without spaces, dots or dashes. Case and accents are ignored.'),
  patterns: z.array(z.enum(['email', 'card', 'number', 'phone'])).max(4).optional()
    .describe('Kinds of personal data to find: email addresses, card numbers (checked with Luhn), numbers of 6 or more digits (accounts, IDs; amounts with decimals are left alone), phone numbers.'),
  areas: z.array(z.object({
    page: z.number().int().positive(),
    x: z.number(), y: z.number(), width: z.number(), height: z.number(),
  }).strict()).max(500).optional().describe('Rectangles to remove, in PDF points from the bottom-left corner of the page. Use them for scanned pages, photos and signatures.'),
}).strict().describe('Real redaction: removes the text, image pixels and shapes under each match or area from the file, then covers them with black boxes. The result is checked by reading its text again.');

export const ProtectStep = z.object({
  op: z.literal('protect'),
  password: z.string().min(1).max(128).optional()
    .describe('Password needed to open the result. Secret: never send it through an AI model; people type it on their own device.'),
  allowPrint: z.boolean().optional().describe('Defaults to true.'),
  allowCopy: z.boolean().optional().describe('Allow copying text and images. Defaults to true.'),
  allowModify: z.boolean().optional().describe('Allow changes, annotations, form filling and page assembly. Defaults to true.'),
}).strict().describe('Last step only: encrypts the result (AES-256) with a password and/or usage restrictions.');

export const SignDigitalStep = z.object({
  op: z.literal('signDigital'),
  certificate: z.string().describe('Name of the .p12/.pfx input with the certificate. Its password is given with that input, never in the recipe.'),
  reason: z.string().max(200).optional(),
  location: z.string().max(200).optional(),
  visible: z.boolean().optional().describe('Write a line "Digitally signed by …" on the page. Defaults to true; skipped when the document already has signatures, so they stay valid.'),
  pages: pages.optional().describe('Where the visible line goes. Defaults to "last".'),
  anchor: anchor.optional().describe('Defaults to "bottom-right".'),
}).strict().describe('Last step only: signs the result with a digital certificate (PAdES B-B). The private key never leaves the device.');

/** An Amazon KDP print book: binding, trim size, bleed and ink. */
export const KdpSpec = z.object({
  binding: z.enum(['paperback', 'hardcover']).describe('paperback (tapa blanda) or hardcover (tapa dura).'),
  trim: z.string().regex(/^\s*\d+(\.\d+)?\s*[x×]\s*\d+(\.\d+)?\s*$/i).describe('Trim size in inches, width x height: "8.5x11", "6x9". Paperbacks also take custom sizes.'),
  bleed: z.boolean().optional().describe('True when anything prints to the page edge. Defaults to false.'),
  ink: z.enum(['black-white', 'black-cream', 'black-groundwood', 'standard-color', 'premium-color']).optional().describe('Ink and paper. Defaults to black-white.'),
}).strict();
export type KdpSpec = z.infer<typeof KdpSpec>;

export const KdpPrepareStep = KdpSpec.extend({
  op: z.literal('kdpPrepare'),
  fitMargins: z.boolean().optional().describe('Scale content that crosses the margins into the safe area (books without bleed). Defaults to true.'),
  padToMinimum: z.boolean().optional().describe('Add blank pages at the end up to KDP\'s minimum page count. Defaults to false.'),
}).strict().describe('Prepares an Amazon KDP print interior: pages scaled to the trim size, content inside the margins, an even page count, and annotations, bookmarks and metadata removed. The result is then checked as goals.kdp.');

export const KdpColoringStep = KdpSpec.extend({
  op: z.literal('kdpColoring'),
  files: z.array(z.string()).min(1).optional().describe('Image input names (PNG/JPEG), one drawing per page, in order. Defaults to every image input.'),
  singleSided: z.boolean().optional().describe('Each drawing on a right-hand page with a blank back, so markers that soak through don\'t spoil the next drawing. Defaults to true.'),
  padToMinimum: z.boolean().optional().describe('Add blank pages at the end up to KDP\'s minimum page count. Defaults to true.'),
}).strict().describe('First step: builds an Amazon KDP coloring book interior from drawings: pages at the trim size, each drawing fitted inside KDP\'s margins for the final page count, an even page count. The result is then checked as goals.kdp.');

export const FillFormStep = z.object({
  op: z.literal('fillForm'),
  values: z.record(
    z.string().min(1).max(300),
    z.union([z.string().max(10_000), z.boolean(), z.array(z.string().max(1_000)).min(1).max(100)]),
  ).refine((v) => Object.keys(v).length > 0 && Object.keys(v).length <= 500, 'between 1 and 500 fields')
    .describe('Field name → value. Text fields take text; check boxes take true or false; radio buttons and dropdowns take one of their options; lists take an option or several. An empty text ("") or an empty list ([]) clears a field that already has a value. Field names, types and options come from pdf_inspect (form.fields).'),
  flatten: z.boolean().optional().describe('Merge the filled form into the page so it can no longer be edited. Defaults to false. Flattening removes the fields, so it needs confirmation.'),
}).strict().describe('Fills the PDF form (AcroForm) of the one input document. Every value is checked against the real form before anything is written: unknown fields, read-only fields, wrong types, options the form does not offer and text over the field limit are refused.');

const mm = z.number().min(0).max(500);
export const CropStep = z.object({
  op: z.literal('crop'),
  margins: z.object({ top: mm.optional(), right: mm.optional(), bottom: mm.optional(), left: mm.optional() }).strict().optional()
    .describe('Millimeters to cut from each side of the page as it is shown (after rotation).'),
  auto: z.literal(true).optional().describe('Cut each page to what it draws (trims blank borders). Use margins or auto, not both.'),
  padding: z.number().min(0).max(50).optional().describe('With auto: millimeters kept around the content. Defaults to 3.'),
  pages: pages.optional(),
}).strict().describe('Crops pages: the page becomes smaller. What falls outside is hidden but stays in the file; to delete content, use redact.');

export const RemoveBlankStep = z.object({
  op: z.literal('removeBlank'),
  maxInk: z.number().min(0).max(5).optional().describe('Most ink a scanned page may carry and still count as blank, as a percentage of its area inside the margins. Defaults to 0.005: dust, page edges and show-through from the back of the sheet never count, a single word does. Raise it (0.05, 0.5) to also drop pages with a stray mark or only a page number.'),
  pages: pages.optional().describe('Pages to look at. Defaults to all.'),
}).strict().describe('Removes blank pages: pages that draw nothing, and scans with (almost) no ink. Read on the device; scans pdf.js cannot decode are kept. To see which pages would go first, run recipe_plan with the file: the result lists them.');

export const DeskewStep = z.object({
  op: z.literal('deskew'),
  maxAngle: z.number().min(1).max(20).optional().describe('Largest slant corrected, in degrees. Defaults to 10.'),
  pages: pages.optional(),
}).strict().describe('Straightens pages scanned at a slant, measured on their lines of text. Only pages that are a single scan change (an OCR layer turns with them); the scan keeps its pixels and quality. Pages scanned sideways or upside down are not turned: use rotate. Put it before ocr.');

export const FlattenStep = z.object({
  op: z.literal('flatten'),
  forms: z.boolean().optional().describe('Draw form fields into the page and remove the form. Defaults to true.'),
  annotations: z.boolean().optional().describe('Draw comments, highlights, stamps and drawings into the page and remove them as annotations. Defaults to true. Links stay.'),
}).strict().describe('Makes forms and annotations part of the page, so they look the same but can no longer be edited.');

export const SanitizeStep = z.object({
  op: z.literal('sanitize'),
  javascript: z.boolean().optional().describe('Remove scripts and automatic actions. Defaults to true.'),
  attachments: z.boolean().optional().describe('Remove embedded files. Defaults to true.'),
  links: z.boolean().optional().describe('Remove links and actions that leave the document (web addresses, other files, programs, form submission). Defaults to true; links inside the document stay.'),
}).strict().describe('Removes what can act on its own or reach outside the document. What the pages show does not change. pdf_inspect reports what a file carries in "active".');

export const Step = z.discriminatedUnion('op', [
  MergeStep,
  UnlockStep,
  RepairStep,
  FromImagesStep,
  SelectStep,
  RemoveStep,
  RotateStep,
  StampTextStep,
  SignStep,
  WatermarkStep,
  NumberPagesStep,
  StripMetadataStep,
  SetMetadataStep,
  OptimizeStep,
  CompressStep,
  SplitStep,
  OcrStep,
  RedactStep,
  ProtectStep,
  SignDigitalStep,
  KdpPrepareStep,
  KdpColoringStep,
  FillFormStep,
  CropStep,
  FlattenStep,
  SanitizeStep,
  RemoveBlankStep,
  DeskewStep,
]);
export type Step = z.infer<typeof Step>;

export const Goals = z.object({
  maxBytes: z.number().int().positive().optional().describe('The result must be at most this many bytes.'),
  pageCount: z.number().int().positive().optional().describe('The result must have exactly this many pages.'),
  maxPages: z.number().int().positive().optional(),
  noMetadata: z.boolean().optional().describe('The result must carry no identifying metadata.'),
  kdp: KdpSpec.optional().describe('The result must meet Amazon KDP\'s requirements for this print book (trim size, page count, margins, fonts, image resolution). A kdpPrepare step checks this by itself.'),
}).strict();
export type Goals = z.infer<typeof Goals>;

/**
 * The output name's description as the integrated agent's harness measured it: plannerSchema() keeps
 * it until the harness measures the newer patterns (see PLANNER_LATER_OPS).
 */
export const MEASURED_FILENAME_DESCRIPTION = 'Supports {date} and {name} (first input without extension). With a final split step, each part adds "-<range>" (or "-<page>") before .pdf.';
const FILENAME_DESCRIPTION = 'Output name pattern. {name}: first input without extension. {date}: today as YYYY-MM-DD, or {date:YYYYMMDD}, {date:YYYY-MM}… {n}: position in a batch (run --each), {n:3} pads to 3 digits. {pages}: page count. {part}: the range or page of a final split part (without it, each part adds "-<range>" before .pdf). {title}: the document title. {field:<name>}: a form field value. {title} and {field:…} are filled on the device and refused where an AI model would see the result names (MCP).';

export const Recipe = z.object({
  version: z.literal(1),
  name: z.string().max(120).optional(),
  description: z.string().max(1000).optional(),
  steps: z.array(Step).min(1).max(50),
  output: z.object({
    filename: z.string().max(200).optional().describe(FILENAME_DESCRIPTION),
  }).strict().optional(),
  goals: Goals.optional(),
}).strict();
export type Recipe = z.infer<typeof Recipe>;

/** JSON Schema for agents and editors. */
export const recipeJsonSchema = () => z.toJSONSchema(Recipe);

/** Steps that drop content or overwrite information; running them requires explicit confirmation. */
export const DESTRUCTIVE_OPS = new Set<Step['op']>(['select', 'remove', 'removeBlank', 'stripMetadata', 'setMetadata', 'redact', 'kdpPrepare', 'flatten', 'sanitize']);

/** Whether a step drops content or overwrites information: the ops above, and filling a form when it flattens it. */
export function isDestructive(step: Step): boolean {
  return DESTRUCTIVE_OPS.has(step.op) || (step.op === 'fillForm' && step.flatten === true);
}

/**
 * Steps the integrated agent's planner does not offer yet: the agent harness has not measured them, and
 * the prompt it measured is pinned (docs/agent-benchmark.md). They still run in recipes, the CLI and MCP.
 */
export const PLANNER_LATER_OPS = new Set<Step['op']>(['fillForm', 'crop', 'flatten', 'sanitize', 'kdpColoring', 'removeBlank', 'deskew', 'repair']);

/** Steps that produce the final file(s); a recipe can end with at most one of them. */
export const FINAL_OPS = new Set<Step['op']>(['split', 'protect', 'signDigital']);

/** Steps that carry or use a secret: surfaces that route through an AI model must not run them. */
export const SECRET_OPS = new Set<Step['op']>(['signDigital']);

/** A copy of the recipe that is safe to show or share: passwords are replaced. */
export function redactRecipe<T extends { steps: { op: string }[] }>(recipe: T): T {
  return {
    ...recipe,
    steps: recipe.steps.map((s) => (s.op === 'protect' && 'password' in s && s.password ? { ...s, password: '••••••' } : s)),
  };
}
