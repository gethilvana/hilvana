import { fillFilename, filenameProblems } from './filename.js';
import * as core from '@hilvana/core';
import { HilvanaError, parsePageRange } from '@hilvana/core';
import { DocxError, fallbackTextFonts, isDocx, makeSearchable, wordToPdf, type OcrAssets, type PageWords } from '@hilvana/office';
import { FINAL_OPS, Recipe, isDestructive, type Goals, type Step } from './schema.js';
import { describeFillForm, describeRepair, describeStep, formFieldName, formatBytes, kdpBook, localDate, t, wordWarning, type Lang } from './i18n.js';

export type FileKind = 'pdf' | 'word' | 'image' | 'certificate' | 'other';

const CERTIFICATE_NAME = /\.(p12|pfx)$/i;

/** Turns a .docx into PDF bytes. Surfaces choose the engine; the default is the built-in one. */
export type WordConverter = (docx: Uint8Array) => Promise<{ pdf: Uint8Array; pageCount: number; warnings: string[]; engine?: string; missingChars?: string[]; missing?: { count: number; scripts: string[] } }>;

export interface EngineOptions {
  lang?: Lang;
  word?: WordConverter;
  /** Fonts for stamped text outside the standard PDF fonts. Defaults to the bundled open fonts (Node). */
  textFonts?: core.FontSource;
  /** OCR: where the engine and models come from (default: the installed packages), and words found elsewhere. */
  ocr?: { assets?: OcrAssets; pageWords?: (page: number) => Promise<PageWords | undefined> };
  /** How KDP findings name the fix: the CLI and MCP name kdpPrepare and --fix; an app names its own button. */
  kdpHints?: KdpHints;
  /** Position of this run in a batch (1-based), for "{n}" in output names. Set by runBatch. */
  index?: number;
  /** Folder of pdf.js's WebAssembly image decoders, for removeBlank and deskew in a browser. Node finds its own. */
  wasmUrl?: string;
}

/** Already-translated words for the fixes in KDP messages: `fix` corrects size, margins and clean-up; `pad` adds blank pages. */
export interface KdpHints { fix?: string; pad?: string }

const defaultWord: WordConverter = (docx) => wordToPdf(docx);

// Each Word file is converted once per converter, even though plan() and run() both need it.
const conversions = new WeakMap<WordConverter, WeakMap<Uint8Array, ReturnType<WordConverter>>>();
function convertOnce(convert: WordConverter, bytes: Uint8Array): ReturnType<WordConverter> {
  let byBytes = conversions.get(convert);
  if (!byBytes) conversions.set(convert, (byBytes = new WeakMap()));
  let p = byBytes.get(bytes);
  if (!p) byBytes.set(bytes, (p = convert(bytes)));
  return p;
}

/** An input file. Names are what recipes refer to; bytes never leave the caller's machine. */
export interface InputFile {
  name: string;
  bytes: Uint8Array;
  /** Password to open this PDF, when it needs one. Used only to decrypt it here, never stored or sent. */
  password?: string;
}

// Each protected file is unlocked once, even though plan() and run() both need it.
const unlocked = new WeakMap<Uint8Array, Map<string, Promise<core.UnlockResult>>>();
function unlockOnce(bytes: Uint8Array, password = ''): Promise<core.UnlockResult> {
  let byPassword = unlocked.get(bytes);
  if (!byPassword) unlocked.set(bytes, (byPassword = new Map()));
  let p = byPassword.get(password);
  if (!p) byPassword.set(password, (p = core.unlock(bytes, password)));
  return p;
}

/**
 * Replaces protected PDFs with their unlocked copies. Files with only usage restrictions open on
 * their own; files that need a password open with the one given for them. Says what was removed.
 */
async function unlockInputs(files: InputFile[], lang: Lang): Promise<{ files: InputFile[]; warnings: string[]; issues: Issue[]; failed: Set<string>; protections: Map<string, core.Protection> }> {
  const out: InputFile[] = [];
  const warnings: string[] = [];
  const protections = new Map<string, core.Protection>();
  const issues: Issue[] = [];
  const failed = new Set<string>();
  for (const f of files) {
    if (kindOf(f.bytes) !== 'pdf') { out.push(f); continue; }
    try {
      const res = await unlockOnce(f.bytes, f.password);
      protections.set(f.name, res.protection);
      if (res.protection === 'permissions') warnings.push(t(lang, 'UNLOCKED_PERMISSIONS', { name: f.name }));
      if (res.protection === 'password') warnings.push(t(lang, 'UNLOCKED_PASSWORD', { name: f.name }));
      out.push({ name: f.name, bytes: res.bytes, password: f.password });
    } catch (err) {
      failed.add(f.name);
      const issue = issueFromError(err, lang);
      issues.push({ ...issue, message: `"${f.name}": ${issue.message}` });
      out.push(f);
    }
  }
  return { files: out, warnings, issues, failed, protections };
}

// Each damaged file is repaired once, even though plan() and run() both need it.
const repaired = new WeakMap<Uint8Array, Promise<core.RepairResult>>();
function repairOnce(bytes: Uint8Array): Promise<core.RepairResult> {
  let p = repaired.get(bytes);
  if (!p) repaired.set(bytes, (p = core.repair(bytes)));
  return p;
}
/** Inputs that repair() gave back unchanged: there was nothing to repair. */
const nothingToRepair = new WeakSet<Uint8Array>();

/**
 * Replaces each (already unlocked) PDF with its repaired copy, for recipes that start with `repair`.
 * Says what was recovered and what was lost.
 */
async function repairInputs(files: InputFile[], lang: Lang, skip: Set<string>): Promise<{ files: InputFile[]; warnings: string[]; issues: Issue[]; failed: Set<string> }> {
  const out: InputFile[] = [];
  const warnings: string[] = [];
  const issues: Issue[] = [];
  const failed = new Set<string>();
  for (const f of files) {
    if (kindOf(f.bytes) !== 'pdf' && !looksLikeDamagedPdf(f.bytes)) { out.push(f); continue; }
    if (skip.has(f.name)) { out.push(f); continue; }
    try {
      const res = await repairOnce(f.bytes);
      if (!res.report.repaired) nothingToRepair.add(res.bytes);
      warnings.push(...describeRepair(lang, f.name, res.report));
      out.push({ name: f.name, bytes: res.bytes, password: f.password });
    } catch (err) {
      failed.add(f.name);
      const issue = issueFromError(err, lang);
      issues.push({ ...issue, message: `"${f.name}": ${issue.message}` });
      out.push(f);
    }
  }
  return { files: out, warnings, issues, failed };
}

/** A file that may be a PDF with junk before its header (kindOf() only looks at the first bytes). */
function looksLikeDamagedPdf(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 1024);
  for (let i = 0; i + 4 < head.length; i++) if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46 && head[i + 4] === 0x2d) return true;
  return false;
}

export interface Issue {
  code: string;
  message: string;
  step?: number;
}

export interface Plan {
  ok: boolean;
  recipe?: Recipe;
  issues: Issue[];
  /** Human-readable steps in the requested language. */
  steps: string[];
  goals: string[];
  /** 1-based indices of steps that drop content or overwrite information. */
  destructiveSteps: number[];
  /** Page count predicted after each step (when it could be computed). */
  predictedPages?: number[];
  /** How many files the recipe will produce (more than one when it ends with `split`). */
  outputCount?: number;
  /** Simplifications made while converting Word files, in plain language. */
  warnings: string[];
  /** Who will sign, when the recipe ends with `signDigital` and the certificate opened. */
  signer?: core.CertificateInfo;
  /** Pages a removeBlank step will take out, when it works on the inputs as they are (numbered in the merged document). */
  blankPages?: { step: number; pages: number[]; unmeasured: number[] };
}

export interface GoalResult {
  goal: keyof Goals;
  expected: unknown;
  actual: unknown;
  met: boolean;
  message: string;
}

export interface RunOutput {
  bytes: Uint8Array;
  filename: string;
  pageCount: number;
  byteLength: number;
}

export interface RunResult {
  /** Every file the recipe produced: one, or one per part when the recipe ends with `split`. */
  outputs: RunOutput[];
  /** The first output (the only one unless the recipe splits); kept for single-output callers. */
  bytes: Uint8Array;
  filename: string;
  pageCount: number;
  byteLength: number;
  goals: GoalResult[];
  allGoalsMet: boolean;
  steps: string[];
  warnings: string[];
  /** What some steps did, in plain language (e.g. compression results). */
  notes: string[];
  /** The KDP check of the (first) result, when the recipe has goals.kdp or a kdpPrepare step. */
  kdp?: core.KdpReport;
  /** Nothing to change: every step was flatten, sanitize or compress with nothing to do. The web, CLI and MCP make no copy. */
  unchanged: boolean;
  /** Annotations flatten left as they were (they only show when opened, or carry no appearance). */
  keptAnnotations: number;
  /** A compress step had a size target and the file stayed above it. */
  targetMissed: boolean;
  /** A compress step made the file less than 5 % smaller: it had little that could be reduced. */
  barelyReduced: boolean;
}

/** What kind of file an input is. Certificates have no magic number, so they are told by their name. */
export function kindOfFile(f: { name: string; bytes: Uint8Array }): FileKind {
  const kind = kindOf(f.bytes);
  return kind === 'other' && CERTIFICATE_NAME.test(f.name) ? 'certificate' : kind;
}

/**
 * A recipe made only of `signDigital` on one PDF signs that file as it is, so the signatures it
 * already has stay valid. Any other recipe builds a new file first.
 */
function signsInPlace(recipe: Recipe, docNames: string[], kinds: Map<string, FileKind>): boolean {
  return recipe.steps.length === 1 && recipe.steps[0]!.op === 'signDigital' && docNames.length === 1 && kinds.get(docNames[0]!) === 'pdf';
}

// Each certificate is opened once per password, even though plan() and run() both need it.
const certificates = new WeakMap<Uint8Array, Map<string, Promise<core.CertificateInfo>>>();
function readCertificateOnce(bytes: Uint8Array, password: string): Promise<core.CertificateInfo> {
  let byPassword = certificates.get(bytes);
  if (!byPassword) certificates.set(bytes, (byPassword = new Map()));
  let p = byPassword.get(password);
  if (!p) {
    byPassword.set(password, (p = core.readCertificate(bytes, password)));
    p.catch(() => byPassword!.delete(password));
  }
  return p;
}

export function kindOf(bytes: Uint8Array): FileKind {
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'pdf';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image';
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && isDocx(bytes)) return 'word';
  return 'other';
}

/** HEIC photos get their own message: they can be converted on the web, or shared as JPEG. */
function notAnImage(name: string, bytes: Uint8Array, lang: Lang, step: number): Issue {
  if (core.isHeif(bytes)) return { code: 'HEIC_NOT_SUPPORTED', message: `"${name}": ${t(lang, 'HEIC_NOT_SUPPORTED')}`, step };
  return { code: 'NOT_AN_IMAGE', message: t(lang, 'NOT_AN_IMAGE', { name }), step };
}

const SOURCE_OPS = new Set<Step['op']>(['merge', 'unlock', 'repair', 'fromImages', 'kdpColoring']);

function issueFromError(err: unknown, lang: Lang, step?: number): Issue {
  if (err instanceof HilvanaError) {
    const details = err.code.startsWith('FORM_') && typeof err.details.field === 'string' ? { ...err.details, field: `"${err.details.field}"` } : err.details;
    return { code: err.code, message: t(lang, err.code, details), step };
  }
  return { code: 'UNKNOWN', message: String((err as Error)?.message ?? err), step };
}

/** Normalizes a recipe: if it does not start with a source step, prepend "merge all PDFs". */
function withSource(steps: Step[]): Step[] {
  return SOURCE_OPS.has(steps[0]!.op) ? steps : [{ op: 'merge' }, ...steps];
}

/**
 * Validates a recipe against the actual inputs without running it:
 * schema, file references, page ranges (by simulating page counts) and destructive steps.
 * Only file names, kinds and page counts are read.
 */
export async function plan(raw: unknown, files: InputFile[], langOrOpts: Lang | EngineOptions = 'es', internal: { findBlanks?: boolean } = {}): Promise<Plan> {
  const opts: EngineOptions = typeof langOrOpts === 'string' ? { lang: langOrOpts } : langOrOpts;
  const lang = opts.lang ?? 'es';
  const convert = opts.word ?? defaultWord;
  const parsed = Recipe.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    return { ok: false, issues: [{ code: 'SCHEMA', message: t(lang, 'SCHEMA', { issues }) }], steps: [], goals: [], destructiveSteps: [], warnings: [] };
  }
  const recipe = parsed.data;
  const prepared = await unlockInputs(files, lang);
  files = prepared.files;
  const issues: Issue[] = [...prepared.issues];
  const repairWarnings: string[] = [];
  if (recipe.steps[0]!.op === 'repair') {
    const fixed = await repairInputs(files, lang, prepared.failed);
    files = fixed.files;
    issues.push(...fixed.issues);
    repairWarnings.push(...fixed.warnings);
    for (const name of fixed.failed) prepared.failed.add(name);
  }
  const byName = new Map(files.map((f) => [f.name, f]));
  const kinds = new Map(files.map((f) => [f.name, kindOfFile(f)]));
  const docNames = files.filter((f) => ['pdf', 'word'].includes(kinds.get(f.name)!)).map((f) => f.name);
  const imageNames = files.filter((f) => kinds.get(f.name) === 'image').map((f) => f.name);
  const hasWord = docNames.some((n) => kinds.get(n) === 'word');
  const inPlace = signsInPlace(recipe, docNames, kinds);

  const pageCounts = new Map<string, number>();
  const forms = new Map<string, core.FormInfo>();
  const warnings: string[] = [...prepared.warnings, ...repairWarnings];
  for (const name of docNames) {
    if (prepared.failed.has(name)) continue; // already explained
    try {
      if (kinds.get(name) === 'word') {
        const res = await convertOnce(convert, byName.get(name)!.bytes);
        pageCounts.set(name, res.pageCount);
        for (const w of res.warnings) warnings.push(`${name}: ${wordWarning(lang, w, res.missingChars, res.missing)}`);
      } else {
        const info = await core.inspect(byName.get(name)!.bytes);
        pageCounts.set(name, info.pageCount);
        if (info.form) forms.set(name, info.form);
        if (info.signatures > 0) warnings.push(t(lang, inPlace ? 'SIGNATURES_KEPT' : 'SIGNED_INPUT', { name }));
        if (info.missingPages) warnings.push(t(lang, 'MISSING_PAGES', { name, count: info.missingPages }));
        // A page whose drawing instructions cannot be read is kept, and comes out blank. Repair
        // already says so in its own report; every other tool says it here (QA, 15 December 2026, HIL-01).
        if (recipe.steps[0]?.op !== 'repair') {
          const damaged = await core.unreadableContentPages(byName.get(name)!.bytes);
          if (damaged.length) warnings.push(t(lang, 'DAMAGED_CONTENT', { name, pages: formatPages(damaged) }));
        }
        // Signed in place, a protected file keeps its protection: earlier signatures depend on it.
        const protection = prepared.protections.get(name);
        if (inPlace && info.signatures > 0 && protection && protection !== 'none') {
          const removed = t(lang, protection === 'password' ? 'UNLOCKED_PASSWORD' : 'UNLOCKED_PERMISSIONS', { name });
          warnings.splice(warnings.indexOf(removed), 1, t(lang, 'PROTECTION_KEPT', { name }));
        }
      }
    } catch (err) {
      if (err instanceof DocxError) issues.push({ code: err.code, message: t(lang, err.code, { name }) });
      else issues.push(issueFromError(err, lang));
    }
  }

  const steps = withSource(recipe.steps);
  const offset = steps.length - recipe.steps.length; // 1 when a merge was prepended
  let pages: number | undefined;
  let outputCount: number | undefined = 1;
  const predicted: number[] = [];
  let certificateCheck: { name: string; step: number } | undefined;
  let fillFormLabels: ((name: string) => string) | undefined;

  // A removeBlank step right after the source can say now which pages it will take out.
  // That reads the pages, so run() skips it: it finds them again when it applies the step.
  let blanks: { blank: number[]; unmeasured: number[]; pageCount: number } | undefined;
  const blankAt = steps.findIndex((s) => s.op === 'removeBlank');
  if (internal.findBlanks !== false && blankAt === 1 && steps[0]!.op === 'merge' && issues.length === 0) {
    const step = steps[1] as Extract<Step, { op: 'removeBlank' }>;
    const names = (steps[0] as Extract<Step, { op: 'merge' }>).files ?? docNames;
    try {
      const found = { blank: [] as number[], unmeasured: [] as number[] };
      let start = 0;
      for (const name of names) {
        const f = byName.get(name)!;
        const bytes = kinds.get(name) === 'word' ? (await convertOnce(convert, f.bytes)).pdf : f.bytes;
        const r = await core.findBlankPages(bytes, { maxInk: step.maxInk, wasmUrl: opts.wasmUrl });
        found.blank.push(...r.blank.map((b) => b.page + start));
        found.unmeasured.push(...r.unmeasured.map((p) => p + start));
        start += pageCounts.get(name) ?? 0;
      }
      const within = step.pages ? new Set(parsePageRange(step.pages, start)) : undefined;
      const keep = (p: number) => !within || within.has(p);
      blanks = { blank: found.blank.filter(keep), unmeasured: found.unmeasured.filter(keep), pageCount: start };
    } catch {
      blanks = undefined; // the range or a file is wrong: the checks below say so
    }
  }

  steps.forEach((step, i) => {
    const n = i + 1 - offset; // step number as the user wrote it (0 = implicit merge)
    if (i > 0 && SOURCE_OPS.has(step.op)) issues.push({ code: 'SOURCE_NOT_FIRST', message: t(lang, 'SOURCE_NOT_FIRST', { index: n }), step: n });
    const checkRange = (expr: string | undefined) => {
      if (expr === undefined || pages === undefined) return [] as number[];
      try { return parsePageRange(expr, pages); } catch (err) { issues.push(issueFromError(err, lang, n)); return []; }
    };
    switch (step.op) {
      case 'merge': {
        const names = step.files ?? docNames;
        if (names.length === 0) issues.push({ code: 'NO_PDF_INPUTS', message: t(lang, 'NO_PDF_INPUTS'), step: n });
        let total = 0;
        for (const name of names) {
          if (!byName.has(name)) issues.push({ code: 'UNKNOWN_INPUT', message: t(lang, 'UNKNOWN_INPUT', { name }), step: n });
          else if (!['pdf', 'word'].includes(kinds.get(name)!)) issues.push({ code: 'NOT_A_PDF', message: t(lang, 'NOT_A_PDF', { name }), step: n });
          else total += pageCounts.get(name) ?? 0;
        }
        pages = total || undefined;
        break;
      }
      case 'unlock': {
        const pdfNames = docNames.filter((name) => kinds.get(name) === 'pdf');
        if (docNames.length !== 1 || pdfNames.length !== 1) issues.push({ code: 'UNLOCK_ONE_PDF', message: t(lang, 'UNLOCK_ONE_PDF'), step: n });
        else {
          const name = pdfNames[0]!;
          if (!prepared.failed.has(name) && (prepared.protections.get(name) ?? 'none') === 'none') warnings.push(t(lang, 'NOT_PROTECTED', { name }));
          pages = pageCounts.get(name);
        }
        break;
      }
      case 'repair': {
        const pdfNames = docNames.filter((name) => kinds.get(name) === 'pdf');
        if (docNames.length !== 1 || pdfNames.length !== 1) issues.push({ code: 'REPAIR_ONE_PDF', message: t(lang, 'REPAIR_ONE_PDF'), step: n });
        else pages = pageCounts.get(pdfNames[0]!);
        break;
      }
      case 'fromImages': {
        const names = step.files ?? imageNames;
        if (names.length === 0) issues.push({ code: 'NO_INPUTS', message: t(lang, 'NO_INPUTS'), step: n });
        for (const name of names) {
          if (!byName.has(name)) issues.push({ code: 'UNKNOWN_INPUT', message: t(lang, 'UNKNOWN_INPUT', { name }), step: n });
          else if (kinds.get(name) !== 'image') issues.push(notAnImage(name, byName.get(name)!.bytes, lang, n));
        }
        pages = names.length || undefined;
        break;
      }
      case 'kdpColoring': {
        const names = step.files ?? imageNames;
        if (names.length === 0) issues.push({ code: 'NO_INPUTS', message: t(lang, 'NO_INPUTS'), step: n });
        for (const name of names) {
          if (!byName.has(name)) issues.push({ code: 'UNKNOWN_INPUT', message: t(lang, 'UNKNOWN_INPUT', { name }), step: n });
          else if (kinds.get(name) !== 'image') issues.push(notAnImage(name, byName.get(name)!.bytes, lang, n));
        }
        let range: ReturnType<typeof core.kdpPageRange>;
        try { range = core.kdpPageRange(step); } catch { range = undefined; }
        if (!range) {
          issues.push({ code: 'KDP_UNSUPPORTED', message: t(lang, 'KDP_UNSUPPORTED', { binding: t(lang, `kdp.binding.${step.binding}`), trim: step.trim, ink: t(lang, `kdp.ink.${step.ink ?? 'black-white'}`) }), step: n });
        }
        // The same count kdpColoringBook makes: a blank back per drawing, the minimum, then even.
        let count = names.length * ((step.singleSided ?? true) ? 2 : 1);
        if ((step.padToMinimum ?? true) && range && count < range.min) count = range.min;
        if (count % 2 === 1) count += 1;
        pages = count || undefined;
        break;
      }
      case 'select': {
        const sel = pages === undefined ? [] : (() => { try { return parsePageRange(step.pages, pages!, true); } catch (err) { issues.push(issueFromError(err, lang, n)); return []; } })();
        if (sel.length) pages = sel.length;
        break;
      }
      case 'remove': {
        const sel = checkRange(step.pages);
        if (pages !== undefined && sel.length >= pages) issues.push({ code: 'WOULD_REMOVE_ALL_PAGES', message: t(lang, 'WOULD_REMOVE_ALL_PAGES'), step: n });
        else if (pages !== undefined) pages -= sel.length;
        break;
      }
      case 'sign': {
        if (!byName.has(step.image)) issues.push({ code: 'UNKNOWN_INPUT', message: t(lang, 'UNKNOWN_INPUT', { name: step.image }), step: n });
        else if (kinds.get(step.image) !== 'image') issues.push(notAnImage(step.image, byName.get(step.image)!.bytes, lang, n));
        checkRange(step.pages ?? 'last');
        break;
      }
      case 'protect': {
        if (i !== steps.length - 1) issues.push({ code: 'FINAL_NOT_LAST', message: t(lang, 'FINAL_NOT_LAST', { index: n }), step: n });
        if (!step.password && step.allowPrint !== false && step.allowCopy !== false && step.allowModify !== false) {
          issues.push({ code: 'NOTHING_TO_PROTECT', message: t(lang, 'NOTHING_TO_PROTECT', { index: n }), step: n });
        }
        break;
      }
      case 'signDigital': {
        if (i !== steps.length - 1) issues.push({ code: 'FINAL_NOT_LAST', message: t(lang, 'FINAL_NOT_LAST', { index: n }), step: n });
        const cert = byName.get(step.certificate);
        if (!cert) issues.push({ code: 'UNKNOWN_INPUT', message: t(lang, 'UNKNOWN_INPUT', { name: step.certificate }), step: n });
        else if (kinds.get(step.certificate) !== 'certificate') issues.push({ code: 'NOT_A_CERTIFICATE', message: t(lang, 'NOT_A_CERTIFICATE', { name: step.certificate }), step: n });
        else if (!cert.password) issues.push({ code: 'CERTIFICATE_PASSWORD_REQUIRED', message: t(lang, 'CERTIFICATE_PASSWORD_REQUIRED', { name: step.certificate }), step: n });
        else certificateCheck = { name: step.certificate, step: n };
        if (step.visible !== false) checkRange(step.pages ?? 'last');
        break;
      }
      case 'redact': {
        if (!step.terms?.length && !step.patterns?.length && !step.areas?.length) issues.push({ code: 'NOTHING_TO_REDACT', message: t(lang, 'NOTHING_TO_REDACT', { index: n }), step: n });
        for (const a of step.areas ?? []) {
          if (pages !== undefined && a.page > pages) issues.push({ code: 'PAGE_OUT_OF_RANGE', message: t(lang, 'PAGE_OUT_OF_RANGE', { page: a.page, pageCount: pages }), step: n });
        }
        break;
      }
      case 'fillForm': {
        // Forms live in one document: joining several drops their fields.
        if (docNames.length !== 1) { issues.push({ code: 'FORM_ONE_DOCUMENT', message: t(lang, 'FORM_ONE_DOCUMENT'), step: n }); break; }
        const name = docNames[0]!;
        if (prepared.failed.has(name)) break;
        const form = forms.get(name);
        if (!form) { issues.push({ code: 'FORM_NO_FIELDS', message: t(lang, 'FORM_NO_FIELDS', { name }), step: n }); break; }
        const fields = new Map(form.fields.map((f) => [f.name, f]));
        const shown = (name: string) => formFieldName(name, fields.get(name)?.label);
        const overwritten: string[] = [];
        for (const [field, value] of Object.entries(step.values)) {
          const info = fields.get(field);
          if (!info) { issues.push({ code: 'FORM_UNKNOWN_FIELD', message: t(lang, 'FORM_UNKNOWN_FIELD', { field: shown(field), fields: form.fields.map((f) => f.name).slice(0, 30).join(', ') }), step: n }); continue; }
          const problem = core.checkFormValue(info, value);
          if (problem) issues.push({ code: problem.code, message: t(lang, problem.code, { ...problem.details, field: shown(field) }), step: n });
          else if (info.hasValue) overwritten.push(field);
        }
        if (overwritten.length) warnings.push(t(lang, 'FORM_OVERWRITES', { fields: overwritten.map(shown).join(', ') }));
        if (form.xfa) warnings.push(t(lang, 'FORM_XFA'));
        fillFormLabels = (name) => shown(name);
        const missing = form.fields.filter((f) => f.required && !f.hasValue && !(f.name in step.values) && f.type !== 'signature').map((f) => shown(f.name));
        if (missing.length) warnings.push(t(lang, 'FORM_REQUIRED_EMPTY', { fields: missing.join(', ') }));
        break;
      }
      case 'split': {
        if (i !== steps.length - 1) issues.push({ code: 'SPLIT_NOT_LAST', message: t(lang, 'SPLIT_NOT_LAST', { index: n }), step: n });
        for (const r of step.ranges ?? []) {
          const sel = checkRange(r);
          if (pages !== undefined && sel.length === 0) issues.push({ code: 'INVALID_RANGE', message: t(lang, 'INVALID_RANGE', { expr: r }), step: n });
        }
        outputCount = step.ranges ? step.ranges.length : pages;
        break;
      }
      case 'removeBlank': {
        checkRange(step.pages);
        if (blanks && i === blankAt) {
          const list = blanks.blank;
          if (list.length && list.length >= blanks.pageCount) issues.push({ code: 'WOULD_REMOVE_ALL_PAGES', message: t(lang, 'WOULD_REMOVE_ALL_PAGES'), step: n });
          warnings.push(list.length ? t(lang, list.length === 1 ? 'BLANK_PAGES1' : 'BLANK_PAGES', { list: formatPages(list) }) : t(lang, 'BLANK_PAGES_NONE'));
          if (blanks.unmeasured.length) warnings.push(t(lang, 'BLANK_PAGES_UNMEASURED', { list: formatPages(blanks.unmeasured) }));
          if (pages !== undefined) pages -= list.length;
        } else {
          warnings.push(t(lang, 'BLANK_PAGES_LATER'));
          pages = undefined;
        }
        break;
      }
      case 'deskew':
        checkRange(step.pages);
        break;
      case 'crop': {
        const margins = step.margins ? Object.values(step.margins).filter((v) => v !== undefined) : [];
        if (!!step.auto === !!step.margins || (step.margins && !margins.some((v) => v > 0))) issues.push({ code: 'CROP_MODE', message: t(lang, 'CROP_MODE'), step: n });
        checkRange(step.pages);
        warnings.push(t(lang, 'CROP_HIDES'));
        break;
      }
      case 'rotate':
      case 'stampText':
      case 'watermark':
      case 'numberPages':
        checkRange(step.pages);
        break;
      case 'kdpPrepare': {
        let range: ReturnType<typeof core.kdpPageRange>;
        try { range = core.kdpPageRange(step); } catch { range = undefined; }
        if (!range) {
          issues.push({ code: 'KDP_UNSUPPORTED', message: t(lang, 'KDP_UNSUPPORTED', { binding: t(lang, `kdp.binding.${step.binding}`), trim: step.trim, ink: t(lang, `kdp.ink.${step.ink ?? 'black-white'}`) }), step: n });
        } else if (pages !== undefined) {
          if (step.padToMinimum && pages < range.min) pages = range.min;
          if (pages % 2 === 1) pages += 1;
        }
        break;
      }
      default:
        break;
    }
    if (pages !== undefined) predicted.push(pages);
  });

  const pattern = recipe.output?.filename;
  if (pattern) {
    const bad = filenameProblems(pattern);
    if (bad.length) issues.push({ code: 'FILENAME_PATTERN', message: t(lang, 'FILENAME_PATTERN', { tokens: bad.join(', ') }) });
  }

  // Only one step can produce the final file(s).
  const finals = recipe.steps.filter((s) => FINAL_OPS.has(s.op));
  if (finals.length > 1 && !issues.some((x) => x.code === 'FINAL_NOT_LAST' || x.code === 'SPLIT_NOT_LAST')) {
    const n = recipe.steps.findIndex((s) => FINAL_OPS.has(s.op)) + 1;
    issues.push({ code: 'FINAL_NOT_LAST', message: t(lang, 'FINAL_NOT_LAST', { index: n }), step: n });
  }

  // Open the certificate now, so a wrong password or an expired certificate shows before running.
  let signer: core.CertificateInfo | undefined;
  if (certificateCheck) {
    const { name, step: n } = certificateCheck;
    try {
      signer = await readCertificateOnce(byName.get(name)!.bytes, byName.get(name)!.password!);
      const now = new Date();
      if (now < signer.validFrom) issues.push({ code: 'CERTIFICATE_NOT_YET_VALID', message: t(lang, 'CERTIFICATE_NOT_YET_VALID', { from: localDate(signer.validFrom) }), step: n });
      else if (now > signer.validTo) issues.push({ code: 'CERTIFICATE_EXPIRED', message: t(lang, 'CERTIFICATE_EXPIRED', { to: localDate(signer.validTo) }), step: n });
      if (signer.selfSigned) warnings.push(t(lang, 'SELF_SIGNED_CERTIFICATE', { name }));
    } catch (err) {
      issues.push(issueFromError(err, lang, n));
    }
  }

  const destructiveSteps = recipe.steps
    .map((s, i) => (isDestructive(s) ? i + 1 : 0))
    .filter(Boolean);

  return {
    ok: issues.length === 0,
    recipe,
    issues,
    steps: steps.flatMap((s, i) => {
      // The merge the engine adds in front does nothing with a single PDF: don't show it.
      if (i === 0 && offset === 1 && s.op === 'merge' && !s.files && docNames.length === 1 && kinds.get(docNames[0]!) === 'pdf') return [];
      let text = s.op === 'fillForm' && fillFormLabels ? describeFillForm(s, lang, fillFormLabels) : describeStep(s, lang);
      if (s.op === 'compress' && !s.level && s.targetBytes === undefined && recipe.goals?.maxBytes) {
        text = t(lang, 'step.compressTarget', { target: formatBytes(recipe.goals.maxBytes) });
      }
      if (s.op === 'merge') {
        const names = s.files ?? docNames;
        if (names.length === 1 && kinds.get(names[0]!) === 'word') text = t(lang, 'step.convertWord', { file: names[0] });
        else if (!s.files && hasWord) text = t(lang, 'step.mergeAllDocs');
      }
      return [`${text}${isDestructive(s) ? ' ' + t(lang, 'destructive') : ''}`];
    }).map((text, i) => `${i + 1}. ${text}`),
    warnings,
    goals: describeGoals(recipe.goals, lang),
    destructiveSteps,
    predictedPages: predicted,
    outputCount,
    signer,
    ...(blanks ? { blankPages: { step: blankAt + 1 - offset, pages: blanks.blank, unmeasured: blanks.unmeasured } } : {}),
  };
}

function describeGoals(goals: Goals | undefined, lang: Lang): string[] {
  if (!goals) return [];
  return (Object.entries(goals) as [keyof Goals, unknown][])
    .filter(([, v]) => v !== undefined && v !== false)
    .map(([k, v]) => (k === 'kdp' ? t(lang, 'goal.kdp', { book: kdpBook(v as Goals['kdp'] & object, lang) }) : t(lang, `goal.${k}`, { expected: k === 'maxBytes' ? formatBytes(v as number) : v })));
}

export class RecipeError extends Error {
  readonly issues: Issue[];
  constructor(issues: Issue[]) {
    super(issues.map((i) => i.message).join(' '));
    this.name = 'RecipeError';
    this.issues = issues;
  }
}

const today = () => localDate();

/**
 * Recipes can be shared, so their output name is only ever a file name: no folders, no "..",
 * no characters Windows forbids, no leading dots.
 */
export function safeFilename(name: string): string {
  const base = name.split(/[\\/]+/).filter(Boolean).pop() ?? '';
  const cleaned = base
    .replace(/[<>:"|?*\u0000-\u001f]/g, '-')
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '')
    .slice(0, 150);
  return /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(cleaned) || !cleaned ? 'documento-hilvana' : cleaned;
}

/**
 * Validates, then executes a recipe locally and verifies its goals.
 * Recipes with destructive steps only run with `confirmed: true`.
 * Input byte arrays are never modified.
 */
export async function run(
  raw: unknown,
  files: InputFile[],
  opts: EngineOptions & { confirmed?: boolean } = {},
): Promise<RunResult> {
  const lang = opts.lang ?? 'es';
  const convert = opts.word ?? defaultWord;
  const kdpHints = opts.kdpHints;
  const p = await plan(raw, files, { lang, word: convert }, { findBlanks: false });
  if (!p.ok || !p.recipe) throw new RecipeError(p.issues);
  if (p.destructiveSteps.length > 0 && !opts.confirmed) {
    throw new RecipeError([{ code: 'CONFIRMATION_REQUIRED', message: t(lang, 'CONFIRMATION_REQUIRED', { steps: p.destructiveSteps.join(', ') }) }]);
  }
  const recipe = p.recipe;
  const originals = files;
  files = (await unlockInputs(files, lang)).files; // cached: already unlocked during plan()
  if (recipe.steps[0]!.op === 'repair') files = (await repairInputs(files, lang, new Set())).files; // cached too
  // Word inputs become their converted PDF; everything downstream only sees PDFs.
  const byName = new Map<string, Uint8Array>();
  const docs: InputFile[] = [];
  const passwords = new Map(files.map((f) => [f.name, f.password]));
  for (const f of files) {
    const kind = kindOfFile(f);
    const bytes = kind === 'word' ? (await convertOnce(convert, f.bytes)).pdf : f.bytes;
    byName.set(f.name, bytes);
    if (kind === 'pdf' || kind === 'word') docs.push({ name: f.name, bytes });
  }
  const pdfs = docs;
  const images = files.filter((f) => kindOfFile(f) === 'image');
  const kinds = new Map(files.map((f) => [f.name, kindOfFile(f)]));
  const inPlace = signsInPlace(recipe, docs.map((d) => d.name), kinds);

  let doc: Uint8Array | undefined;
  const notes: string[] = [];
  const noop = { count: 0, kept: 0, missed: 0, barely: 0 };
  const lost = core.emptyLinkReport();
  const steps = withSource(recipe.steps);
  for (const [i, step] of steps.entries()) {
    if (inPlace && step.op === 'merge') { doc = originals.find((f) => f.name === docs[0]!.name)!.bytes; continue; }
    try {
      doc = await apply(step, doc, { byName, pdfs, images, notes, noop, lost, lang, goals: recipe.goals, fonts: opts.textFonts ?? (() => fallbackTextFonts()), passwords, ocr: opts.ocr, wasmUrl: opts.wasmUrl });
    } catch (err) {
      throw new RecipeError([issueFromError(err, lang, i + 1)]);
    }
  }
  const firstName = (files[0]?.name ?? 'documento').replace(/\.[^.]+$/, '');
  const pattern = recipe.output?.filename ?? '{name}-hilvana.pdf';
  // Form values for "{field:…}", read here only when the pattern asks for them: values the recipe filled in
  // win (a flattened form has no fields left), then the result's own fields, then the first input's.
  let fieldOf: ((name: string) => string | undefined) | undefined;
  if (/\{field:/.test(pattern)) {
    const filled = Object.fromEntries(recipe.steps.flatMap((s) => (s.op === 'fillForm' ? Object.entries(s.values) : [])).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'X' : '') : v]));
    const inResult = await core.formValues(doc!).catch(() => ({}));
    const inInput = files[0] && isPdf(files[0].bytes) ? await core.formValues(files[0].bytes).catch(() => ({})) : {};
    const all: Record<string, string> = { ...inInput, ...inResult, ...filled };
    fieldOf = (name) => all[name];
  }

  // A final split turns the document into parts; every other recipe has exactly one output.
  const last = steps[steps.length - 1]!;
  const parts: { bytes: Uint8Array; label?: string }[] = [];
  if (last.op === 'split') {
    try {
      const pieces = last.ranges ? await core.split(doc!, last.ranges, lost) : await core.burst(doc!, lost);
      pieces.forEach((bytes, i) => parts.push({ bytes, label: last.ranges ? last.ranges[i]! : String(i + 1) }));
    } catch (err) {
      throw new RecipeError([issueFromError(err, lang, steps.length - (steps.length - recipe.steps.length))]);
    }
  } else {
    parts.push({ bytes: doc! });
  }
  if (lost.links) notes.push(t(lang, 'note.linksRemoved', { count: lost.links }));
  if (lost.bookmarks) notes.push(t(lang, 'note.bookmarksRemoved', { count: lost.bookmarks }));

  const outputs: RunOutput[] = [];
  const goals: GoalResult[] = [];
  let kdp: core.KdpReport | undefined;
  // A result protected with a password is opened with it, only to check it here.
  const openWith = last.op === 'protect' ? last.password : inPlace ? passwords.get(docs[0]!.name) : undefined;
  // Repeated ranges ("1", "1") or ones that read the same once cleaned ("1,3" and "1_3") would share a
  // name and overwrite each other: later ones get " (2)", " (3)", as in batches. Compared without case, as Windows and macOS do.
  const used = new Set<string>();
  for (const part of parts) {
    const info = await core.inspect(openWith ? (await core.unlock(part.bytes, openWith)).bytes : part.bytes);
    const label = part.label?.replace(/[^\w-]+/g, '_');
    const filled = fillFilename(pattern, { name: firstName, n: opts.index ?? 1, pages: info.pageCount, part: label, title: info.metadata.title, field: fieldOf });
    const base = safeFilename(filled).replace(/\.pdf$/i, '') || safeFilename(firstName);
    // A split part gets its range at the end, unless the pattern places it with "{part}".
    const stem = safeFilename(label && !/\{part\}/.test(pattern) ? `${base}-${label}` : base);
    let filename = `${stem}.pdf`;
    for (let n = 2; used.has(filename.toLowerCase()); n++) filename = `${stem} (${n}).pdf`;
    used.add(filename.toLowerCase());
    outputs.push({ bytes: part.bytes, filename, pageCount: info.pageCount, byteLength: part.bytes.byteLength });
    for (const g of verify(recipe.goals, part.bytes, info, lang)) goals.push(parts.length > 1 ? { ...g, message: `${filename}: ${g.message}` } : g);
    // KDP: the goal, or the spec of a kdpPrepare step, checked on the result.
    const kdpSpec = recipe.goals?.kdp ?? [...recipe.steps].reverse().find((s): s is Extract<Step, { op: 'kdpPrepare' | 'kdpColoring' }> => s.op === 'kdpPrepare' || s.op === 'kdpColoring');
    if (kdpSpec) {
      const spec = { binding: kdpSpec.binding, trim: kdpSpec.trim, bleed: kdpSpec.bleed, ink: kdpSpec.ink };
      const report = await core.kdpCheck(part.bytes, spec);
      kdp ??= report;
      for (const g of kdpGoals(report, spec, lang, kdpHints)) goals.push(parts.length > 1 ? { ...g, message: `${filename}: ${g.message}` } : g);
    }
  }

  return {
    outputs,
    bytes: outputs[0]!.bytes,
    filename: outputs[0]!.filename,
    pageCount: outputs[0]!.pageCount,
    byteLength: outputs[0]!.byteLength,
    goals,
    allGoalsMet: goals.every((g) => g.met),
    steps: p.steps,
    warnings: p.warnings,
    notes,
    // Every step of the recipe was flatten or sanitize and found nothing to change, on one document: the
    // result is a copy of the input (minus, on a signed PDF, its signature). Surfaces offer no copy then.
    unchanged: docs.length === 1 && recipe.steps.length > 0 && noop.count === recipe.steps.length,
    keptAnnotations: noop.kept,
    targetMissed: noop.missed > 0,
    barelyReduced: noop.barely > 0,
    ...(kdp ? { kdp } : {}),
  };
}

/** One goal line per KDP finding (warnings count as met), or one line saying the file is ready. */
export function kdpGoals(report: core.KdpReport, spec: core.KdpSpec, lang: Lang, hints: KdpHints = {}): GoalResult[] {
  const fix = hints.fix ?? t(lang, 'kdp.hint.fix');
  const pad = hints.pad ?? t(lang, 'kdp.hint.pad');
  const book = kdpBook(spec as { binding: string; trim: string; bleed?: boolean }, lang);
  if (!report.issues.length) return [{ goal: 'kdp', expected: spec, actual: true, met: true, message: `✓ ${t(lang, 'goal.kdpOk', { book })}` }];
  // A declared-only font says the visible text is all embedded; when another font is used without
  // being embedded, that would contradict the error next to it, so a shorter message is used.
  const usedMissing = report.issues.some((i) => i.code === 'KDP_FONTS_NOT_EMBEDDED');
  return report.issues.map((issue) => {
    const met = issue.severity === 'warning';
    const pages = issue.pages ? formatPages(issue.pages) : '';
    const key = issue.code === 'KDP_FONTS_DECLARED' && usedMissing ? 'kdp.KDP_FONTS_DECLARED_ONLY' : `kdp.${issue.code}`;
    const message = t(lang, key, { ...issue.details, list: pages, book, binding: t(lang, `kdp.binding.${spec.binding}`), ink: t(lang, `kdp.ink.${spec.ink ?? 'black-white'}`), fix, pad });
    return { goal: 'kdp', expected: spec, actual: issue, met, message: `${met ? '⚠' : '✗'} ${message}` };
  });
}

/** "1, 2, 3 y 7 más" style list, short enough for a status line. */
export function formatPages(pages: number[]): string {
  const shown = pages.slice(0, 12).join(', ');
  return pages.length > 12 ? `${shown}… (${pages.length})` : shown;
}

async function apply(
  step: Step,
  doc: Uint8Array | undefined,
  ctx: { byName: Map<string, Uint8Array>; pdfs: InputFile[]; images: InputFile[]; notes: string[]; noop?: { count: number; kept: number; missed: number; barely: number }; lost?: core.LinkReport; lang: Lang; goals?: Goals; fonts: core.FontSource; passwords: Map<string, string | undefined>; ocr?: EngineOptions['ocr']; wasmUrl?: string },
): Promise<Uint8Array> {
  const need = () => doc as Uint8Array;
  switch (step.op) {
    case 'merge': {
      const parts = step.files ? step.files.map((n) => ctx.byName.get(n)!) : ctx.pdfs.map((f) => f.bytes);
      // One PDF has nothing to join: keep it as it is, so later steps see (and report on) the file given,
      // its bookmarks, metadata and structure included, instead of a silently rewritten copy.
      if (parts.length === 1 && isPdf(parts[0]!)) return parts[0]!;
      return core.merge(parts, ctx.lost);
    }
    case 'unlock': return (await core.removeProtection(ctx.pdfs[0]!.bytes)).bytes; // inputs arrive unlocked
    case 'repair': {
      // Inputs arrive repaired (see repairInputs); with nothing to repair the file stays as it is.
      const bytes = ctx.pdfs[0]!.bytes;
      if (nothingToRepair.has(bytes) && ctx.noop) ctx.noop.count++;
      return bytes;
    }
    case 'fromImages': return core.imagesToPdf(step.files ? step.files.map((n) => ctx.byName.get(n)!) : ctx.images.map((f) => f.bytes), { pageSize: step.pageSize });
    case 'kdpColoring': {
      const { lang } = ctx;
      const images = step.files ? step.files.map((n) => ctx.byName.get(n)!) : ctx.images.map((f) => f.bytes);
      const { bytes, report } = await core.kdpColoringBook(images, { binding: step.binding, trim: step.trim, bleed: step.bleed, ink: step.ink }, { singleSided: step.singleSided, padToMinimum: step.padToMinimum });
      ctx.notes.push(t(lang, report.drawings.length === 1 ? 'note.kdpColoring1' : 'note.kdpColoring', { count: report.drawings.length, pages: report.pageCount, inside: report.margins.inside, outside: report.margins.outside }));
      if (report.added) ctx.notes.push(t(lang, report.added === 1 ? 'note.kdpAdded1' : 'note.kdpAdded', { count: report.added }));
      return bytes;
    }
    case 'select': return core.selectPages(need(), step.pages, ctx.lost);
    case 'remove': return core.removePages(need(), step.pages, ctx.lost);
    case 'rotate': return core.rotate(need(), step.angle, step.pages);
    case 'stampText': return core.stampText(need(), { ...step, text: step.text.replace('{date}', today()), fonts: ctx.fonts });
    case 'sign': return core.stampImage(need(), { image: ctx.byName.get(step.image)!, pages: step.pages, anchor: step.anchor, width: step.width, x: step.x, y: step.y });
    case 'watermark': return core.watermark(need(), step.text, { ...step, fonts: ctx.fonts });
    case 'numberPages': return core.numberPages(need(), { ...step, fonts: ctx.fonts });
    case 'stripMetadata': return core.stripMetadata(need());
    case 'setMetadata': return core.setMetadata(need(), step);
    case 'optimize': return core.optimize(need());
    case 'split': return need(); // applied after every other step, see run()
    case 'ocr': {
      const { lang } = ctx;
      const { bytes, report } = await makeSearchable(need(), { lang: step.language, force: step.force, assets: ctx.ocr?.assets, pageWords: ctx.ocr?.pageWords });
      if (report.pages.length) {
        ctx.notes.push(t(lang, 'note.ocr', { pages: report.pages.join(', '), words: report.words, confidence: Math.round(report.confidence * 100) }));
        ctx.notes.push(t(lang, 'note.ocrCheck'));
      } else if (!report.unreadable.length) ctx.notes.push(t(lang, 'note.ocrNone'));
      if (report.unreadable.length) ctx.notes.push(t(lang, 'note.ocrUnreadable', { pages: report.unreadable.join(', ') }));
      return bytes;
    }
    case 'redact': {
      const { lang } = ctx;
      const matches = step.terms?.length || step.patterns?.length ? await core.findText(need(), { terms: step.terms, patterns: step.patterns }) : [];
      const areas = [...matches.flatMap((m) => m.areas), ...(step.areas ?? [])];
      if (!areas.length) {
        ctx.notes.push(t(lang, 'note.redactNothing'));
        return need();
      }
      const { bytes, report } = await core.redact(need(), { areas });
      const pagesList = report.pages.join(', ');
      ctx.notes.push(t(lang, 'note.redact', { matches: matches.length, areas: step.areas?.length ?? 0, pages: pagesList }));
      ctx.notes.push(t(lang, 'note.redactChecked'));
      if (report.imagesPainted) ctx.notes.push(t(lang, 'note.redactImagesPainted', { count: report.imagesPainted }));
      if (report.imagesRemoved) ctx.notes.push(t(lang, 'note.redactImagesRemoved', { count: report.imagesRemoved }));
      if (report.structureRemoved) ctx.notes.push(t(lang, 'note.redactStructure'));
      return bytes;
    }
    case 'protect': {
      const out = await core.protect(need(), step);
      if (step.password) ctx.notes.push(t(ctx.lang, 'note.protected'));
      return out;
    }
    case 'signDigital': {
      const certificate = ctx.byName.get(step.certificate)!;
      const password = ctx.passwords.get(step.certificate) ?? '';
      const who = await readCertificateOnce(certificate, password);
      const res = await core.signWithCertificate(need(), {
        certificate,
        password,
        // Only a document signed as it is can still be protected; its own password opens it.
        openPassword: ctx.pdfs.length === 1 ? ctx.passwords.get(ctx.pdfs[0]!.name) : undefined,
        reason: step.reason,
        location: step.location,
        visible: step.visible === false ? false : {
          text: t(ctx.lang, 'visible.signed', { name: who.name, date: today() }),
          pages: step.pages,
          anchor: step.anchor,
          fonts: ctx.fonts,
        },
      });
      ctx.notes.push(t(ctx.lang, 'note.signed', { name: res.signer.name, issuer: res.signer.issuer, to: localDate(res.signer.validTo) }));
      if (!res.visible) ctx.notes.push(t(ctx.lang, 'note.signedInvisible'));
      return res.bytes;
    }
    case 'fillForm': {
      const { bytes, report } = await core.fillForm(need(), step.values, { flatten: step.flatten, fonts: ctx.fonts });
      ctx.notes.push(t(ctx.lang, `${report.flattened ? 'note.formFlattened' : 'note.formFilled'}${report.filled.length === 1 ? '1' : ''}`, { count: report.filled.length }));
      if (report.xfaRemoved) ctx.notes.push(t(ctx.lang, 'note.formXfaRemoved'));
      return bytes;
    }
    case 'crop': {
      const pt = (v: number | undefined) => (v === undefined ? undefined : (v * 72) / 25.4);
      const { bytes, report } = await core.crop(need(), {
        ...(step.auto ? { auto: true, padding: pt(step.padding ?? 3) } : { margins: { top: pt(step.margins?.top), right: pt(step.margins?.right), bottom: pt(step.margins?.bottom), left: pt(step.margins?.left) } }),
        pages: step.pages,
      });
      ctx.notes.push(report.cropped.length ? t(ctx.lang, 'note.crop', { list: formatPages(report.cropped) }) : t(ctx.lang, 'note.cropNothing'));
      if (report.blank.length) ctx.notes.push(t(ctx.lang, 'note.cropBlank', { list: formatPages(report.blank) }));
      if (report.unmeasured.length) ctx.notes.push(t(ctx.lang, 'note.cropUnmeasured', { list: formatPages(report.unmeasured) }));
      return bytes;
    }
    case 'removeBlank': {
      const { lang } = ctx;
      const found = await core.findBlankPages(need(), { pages: step.pages, maxInk: step.maxInk, wasmUrl: ctx.wasmUrl });
      const list = found.blank.map((b) => b.page);
      if (found.unmeasured.length) ctx.notes.push(t(lang, 'note.blankUnmeasured', { list: formatPages(found.unmeasured) }));
      if (!list.length) {
        ctx.notes.push(t(lang, 'note.blankNone'));
        if (ctx.noop) ctx.noop.count++;
        return need();
      }
      ctx.notes.push(t(lang, list.length === 1 ? 'note.blankRemoved1' : 'note.blankRemoved', { list: formatPages(list) }));
      return core.removePages(need(), list.join(','), ctx.lost);
    }
    case 'deskew': {
      const { lang } = ctx;
      const { bytes, report } = await core.deskew(need(), { pages: step.pages, maxAngle: step.maxAngle, wasmUrl: ctx.wasmUrl });
      if (report.straightened.length) {
        const list = report.straightened.map((s) => t(lang, 'note.deskewPage', { page: s.page, degrees: Math.abs(s.degrees).toFixed(1) })).join(', ');
        ctx.notes.push(t(lang, 'note.deskew', { list }));
      } else {
        ctx.notes.push(t(lang, report.skipped.length && !report.level.length ? 'note.deskewNoScans' : 'note.deskewNothing'));
        if (ctx.noop) ctx.noop.count++;
      }
      if (report.skipped.length && report.straightened.length + report.level.length) ctx.notes.push(t(lang, 'note.deskewSkipped', { list: formatPages(report.skipped) }));
      if (report.unmeasured.length) ctx.notes.push(t(lang, 'note.deskewUnmeasured', { list: formatPages(report.unmeasured) }));
      return bytes;
    }
    case 'flatten': {
      const { bytes, report } = await core.flatten(need(), { forms: step.forms, annotations: step.annotations });
      const changed = report.fields + report.annotations + report.removed > 0;
      const kept = report.kept.notes + report.kept.noAppearance;
      // "Nothing to flatten" would be wrong when annotations were there and were left on purpose.
      if (report.fields || report.annotations) ctx.notes.push(t(ctx.lang, 'note.flatten', { fields: report.fields, annotations: report.annotations }));
      else if (!kept) ctx.notes.push(t(ctx.lang, 'note.flattenNothing'));
      if (ctx.noop) ctx.noop.kept += kept;
      if (report.kept.notes) ctx.notes.push(t(ctx.lang, 'note.flattenKeptNotes', { count: report.kept.notes }));
      if (report.kept.noAppearance) ctx.notes.push(t(ctx.lang, 'note.flattenKeptNoAppearance', { count: report.kept.noAppearance }));
      if (!changed && ctx.noop) ctx.noop.count++;
      return bytes;
    }
    case 'sanitize': {
      const { lang } = ctx;
      const { bytes, report } = await core.sanitize(need(), { javascript: step.javascript, attachments: step.attachments, links: step.links });
      const what = [
        report.javascript ? t(lang, 'sanitize.javascript', { count: report.javascript }) : '',
        report.attachments ? t(lang, 'sanitize.attachments', { count: report.attachments }) : '',
        report.links ? t(lang, 'sanitize.links', { count: report.links }) : '',
      ].filter(Boolean);
      ctx.notes.push(what.length ? t(lang, 'note.sanitize', { what: what.length > 1 ? `${what.slice(0, -1).join(', ')}${t(lang, 'list.and')}${what.at(-1)}` : what[0] }) : t(lang, 'note.sanitizeNothing'));
      if (!what.length && ctx.noop) ctx.noop.count++;
      return bytes;
    }
    case 'kdpPrepare': {
      const { lang } = ctx;
      const { bytes, report } = await core.kdpPrepare(need(), { binding: step.binding, trim: step.trim, bleed: step.bleed, ink: step.ink }, { fitMargins: step.fitMargins, padToMinimum: step.padToMinimum });
      if (report.resized.length) ctx.notes.push(t(lang, 'note.kdpResized', { count: report.resized.length, trim: step.trim.replace(/\s+/g, '') }));
      const scaled = report.fitted.filter((f) => f.scale < 0.999);
      if (scaled.length) ctx.notes.push(t(lang, 'note.kdpScaled', { list: formatPages(scaled.map((f) => f.page)), percent: Math.round(Math.min(...scaled.map((f) => f.scale)) * 100) }));
      const moved = report.fitted.filter((f) => f.scale >= 0.999);
      if (moved.length) ctx.notes.push(t(lang, 'note.kdpMoved', { list: formatPages(moved.map((f) => f.page)) }));
      if (report.added) ctx.notes.push(t(lang, report.added === 1 ? 'note.kdpAdded1' : 'note.kdpAdded', { count: report.added }));
      const removed = [report.annotationsRemoved ? t(lang, 'kdp.removed.annotations', { count: report.annotationsRemoved }) : '', report.bookmarksRemoved ? t(lang, 'kdp.removed.bookmarks') : '', report.metadataRemoved ? t(lang, 'kdp.removed.metadata') : ''].filter(Boolean);
      if (removed.length) ctx.notes.push(t(lang, 'note.kdpRemoved', { what: removed.length > 1 ? `${removed.slice(0, -1).join(', ')}${t(lang, 'list.and')}${removed.at(-1)}` : removed[0] }));
      return bytes;
    }
    case 'compress': {
      // With no explicit level, aim for the recipe's size goal if there is one.
      const target = step.targetBytes ?? (step.level ? undefined : ctx.goals?.maxBytes);
      const { bytes, report } = await core.compress(need(), { level: step.level, targetBytes: target });
      const { lang } = ctx;
      if (report.level === 'none') {
        ctx.notes.push(t(lang, 'note.compressNone'));
        // The result is the input as it was. A missed size target still says so, with the file offered.
        if (ctx.noop && report.targetMet !== false) ctx.noop.count++;
      } else {
        ctx.notes.push(t(lang, 'note.compress', { before: formatBytes(report.before), after: formatBytes(report.after), level: t(lang, `level.${report.level}`), images: report.images.recompressed }));
        // Under 5 %: not a compression success, and the result says so instead of "Done".
        if (report.after > report.before * 0.95) {
          ctx.notes.push(t(lang, 'note.compressBarely'));
          if (ctx.noop) ctx.noop.barely++;
        }
      }
      if (report.images.skipped) ctx.notes.push(t(lang, 'note.compressImagesKept', { count: report.images.skipped }));
      if (report.targetMet === false) {
        ctx.notes.push(t(lang, 'note.targetMissed', { target: formatBytes(target!), after: formatBytes(bytes.byteLength) }));
        if (ctx.noop) ctx.noop.missed++;
      }
      return bytes;
    }
  }
}

/** Checks the result against the recipe goals and explains each outcome. */
export function verify(goals: Goals | undefined, bytes: Uint8Array, info: core.PdfInfo, lang: Lang = 'es'): GoalResult[] {
  if (!goals) return [];
  const out: GoalResult[] = [];
  const add = (goal: keyof Goals, expected: unknown, actual: unknown, met: boolean, fmt: ((v: unknown) => unknown) | null = (v) => v) =>
    out.push({ goal, expected, actual, met, message: `${met ? '✓' : '✗'} ${t(lang, `goal.${goal}`, { expected: fmt ? fmt(expected) : expected })}${fmt ? ` (${fmt(actual)})` : ''}` });
  if (goals.maxBytes !== undefined) add('maxBytes', goals.maxBytes, bytes.byteLength, bytes.byteLength <= goals.maxBytes, (v) => formatBytes(v as number));
  if (goals.pageCount !== undefined) add('pageCount', goals.pageCount, info.pageCount, info.pageCount === goals.pageCount);
  if (goals.maxPages !== undefined) add('maxPages', goals.maxPages, info.pageCount, info.pageCount <= goals.maxPages);
  if (goals.noMetadata) add('noMetadata', true, !info.hasMetadata, !info.hasMetadata, null);
  return out;
}

const isPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF
