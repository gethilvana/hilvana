/// <reference lib="webworker" />
// All document processing happens here, off the main thread, with the same engine as the CLI and the MCP server.
// Nothing in this file can reach the network: the page's Content-Security-Policy only allows its own origin,
// and the only requests made are for the bundled open fonts.
import * as core from '@hilvana/core';
import { HilvanaError } from '@hilvana/core';
import { DocxError, fallbackTextFonts, placeWords, recognize, wordToPdf, type FontLoader, type OcrAssets } from '@hilvana/office';
import { Recipe, describeStep, plan, kdpGoals, kindOf, run, runBatch, RecipeError, t, wordWarning, type InputFile, type KdpHints, type Lang, type WordConverter } from '@hilvana/recipes';
import { DOCX_TYPE, XLSX_TYPE, type FromWorker, type KdpCheck, type ToWorker, type Output } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

// KDP findings name the fix as this page offers it (the CLI names kdpPrepare and --fix). Keep in step with i18n.ts.
const KDP_HINTS: Record<Lang, KdpHints> = {
  es: { fix: '«Preparar para KDP»', pad: 'la opción «Completar con páginas en blanco»' },
  en: { fix: '“Prepare for KDP”', pad: 'the “Add blank pages” option' },
};

/**
 * A font loader that notes when a font could not be fetched because there is no connection (the service
 * worker answers 503 for what it has not cached, or the fetch fails), as opposed to a file that does not exist.
 */
function loaderFor(state: { offline: boolean }): FontLoader {
  return async (family, file) => {
    // The worker script lives one folder below the site root, both in development and in the build.
    const res = await fetch(new URL(`../fonts/${family}/${file}`, self.location.href)).catch(() => undefined);
    if (!res || res.status === 503) { state.offline = true; return undefined; }
    if (!res.ok) return undefined;
    return new Uint8Array(await res.arrayBuffer());
  };
}
const fontLoader = loaderFor({ offline: false });

// The OCR engine and models come from this site, like the fonts (see scripts/copy-assets.mjs).
// Offline, before a language's first use, they are not cached yet: the fetch fails or the service
// worker answers 503. Either way the person is asked to connect once, in their language.
async function ocrFile(path: string): Promise<Uint8Array> {
  const res = await fetch(new URL(path, self.location.href)).catch(() => undefined);
  if (!res?.ok) throw new HilvanaError('OCR_ASSETS_UNAVAILABLE', { path, status: res?.status ?? 0 });
  return new Uint8Array(await res.arrayBuffer());
}
const ocrAssets: OcrAssets = {
  wasm: (simd) => ocrFile(`../ocr/tesseract-${__TESSERACT_VERSION__}/${simd ? 'tesseract-core.wasm' : 'tesseract-core-fallback.wasm'}`),
  model: (lang) => ocrFile(`../ocr/tessdata-${__TESSDATA_VERSION__}/${lang}.traineddata.gz`),
};

// pdf.js's JBIG2 and JPEG 2000 decoders come from this site, like the page previews'.
const pdfjsWasm = () => new URL('../pdfjs/wasm/', self.location.href).href;

let textFonts: Promise<Uint8Array[]> | undefined;
const loadTextFonts = () => (textFonts ??= fallbackTextFonts(fontLoader).catch((err) => { textFonts = undefined; throw err; }));

// Files stay here, by id, so each Word file is converted once and bytes cross threads once.
// `original` and `password` are kept for signing a protected, signed PDF as it is.
const files = new Map<string, { name: string; bytes: Uint8Array; original: Uint8Array; password?: string; protection?: core.Protection }>();
// Size estimates per file, so going back to "Compress" does not measure the same file twice.
const estimates = new Map<string, Promise<core.CompressionEstimate>>();
// Offline, before the fonts' first use, a conversion would fail or print letters as "?": it says to
// connect instead, so the same file converts fully once the fonts are here (QA, 7 December 2026, R13b).
const word: WordConverter = async (docx) => {
  const state = { offline: false };
  let res: Awaited<ReturnType<WordConverter>>;
  try {
    res = await wordToPdf(docx, { fonts: loaderFor(state) });
  } catch (err) {
    if (state.offline) throw new HilvanaError('WORD_FONTS_UNAVAILABLE');
    throw err;
  }
  if (state.offline && res.warnings.includes('MISSING_GLYPHS')) throw new HilvanaError('WORD_FONTS_UNAVAILABLE');
  return res;
};
const converted = new WeakMap<Uint8Array, ReturnType<WordConverter>>();
const convertOnce: WordConverter = (docx) => {
  let p = converted.get(docx);
  // A failed conversion is not kept: trying again (after reconnecting) converts anew.
  if (!p) converted.set(docx, (p = word(docx).catch((err) => { converted.delete(docx); throw err; })));
  return p;
};

function message(err: unknown, lang: Lang, name = ''): string {
  if (err instanceof RecipeError) return err.issues.map((i) => i.message).join(' ');
  if (err instanceof HilvanaError) return t(lang, err.code, err.details);
  if (err instanceof DocxError) return t(lang, err.code, { name });
  return String((err as Error)?.message ?? err);
}

/** "%PDF-" within the first kilobyte: what readers accept, and what a broken download or a mail gateway leaves. */
function pdfHeaderNear(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length - 5, 1024);
  for (let i = 1; i < end; i++) {
    if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) return true;
  }
  return false;
}

async function repairable(bytes: Uint8Array): Promise<boolean> {
  try {
    return (await core.repair(bytes)).report.repaired;
  } catch {
    return false;
  }
}

function post(msg: FromWorker, transfer: Transferable[] = []) {
  self.postMessage(msg, transfer);
}

async function handle(msg: ToWorker): Promise<void> {
  switch (msg.type) {
    case 'unlock':
    case 'retry':
    case 'add': {
      if (msg.type === 'add') files.set(msg.id, { name: msg.name, bytes: msg.bytes, original: msg.bytes });
      estimates.delete(msg.id);
      const file = files.get(msg.id);
      if (!file) return;
      // A PDF with something before its header is still a PDF, only a damaged one.
      const kind = kindOf(file.bytes) === 'other' && pdfHeaderNear(file.bytes) ? 'pdf' : kindOf(file.bytes);
      try {
        if (kind === 'pdf') {
          // Protected PDFs are unlocked here, once; the worker keeps the unlocked copy, so recipes
          // never need the password again. Files with only usage restrictions open on their own.
          const password = msg.type === 'unlock' ? msg.password : '';
          const open = await core.unlock(file.original, password);
          file.bytes = open.bytes;
          file.protection = open.protection;
          file.password = password || undefined;
          const info = { ...(await core.inspect(open.bytes)), protection: open.protection };
          // Copy for previews: the worker keeps its own bytes.
          const preview = open.bytes.slice();
          return post({ type: 'added', id: msg.id, kind, info, preview }, [preview.buffer]);
        }
        if (kind === 'word') {
          const res = await convertOnce(file.bytes);
          const info = await core.inspect(res.pdf);
          const preview = res.pdf.slice();
          return post({ type: 'added', id: msg.id, kind, info, preview, warnings: res.warnings.map((w) => wordWarning(msg.lang, w, res.missingChars, res.missing)), ...(res.warnings.includes('MISSING_GLYPHS') ? { lossy: true } : {}) }, [preview.buffer]);
        }
        return post({ type: 'added', id: msg.id, kind });
      } catch (err) {
        const needsPassword = err instanceof HilvanaError && (err.code === 'PASSWORD_REQUIRED' || err.code === 'WRONG_PASSWORD');
        const retryOnline = err instanceof HilvanaError && err.code === 'WORD_FONTS_UNAVAILABLE';
        // A PDF that does not open is offered to "Repair PDF" when the repair can recover pages from it.
        if (kind === 'pdf' && !needsPassword && await repairable(file.original)) {
          return post({ type: 'added', id: msg.id, kind, error: t(msg.lang, 'DAMAGED_PDF', { name: file.name }), damaged: true });
        }
        return post({ type: 'added', id: msg.id, kind, error: message(err, msg.lang, file.name), needsPassword, ...(retryOnline ? { retryOnline } : {}) });
      }
    }
    case 'remove':
      files.delete(msg.id);
      estimates.delete(msg.id);
      return;
    case 'estimate': {
      try {
        const file = files.get(msg.id);
        if (!file) throw new Error('missing file');
        let p = estimates.get(msg.id);
        if (!p) {
          // A Word file is estimated on the PDF it converts to, the one compression would get.
          const pdf = kindOf(file.bytes) === 'word' ? convertOnce(file.bytes).then((r) => r.pdf) : Promise.resolve(file.bytes);
          estimates.set(msg.id, (p = pdf.then((b) => core.estimateCompression(b))));
          p.catch(() => estimates.delete(msg.id));
        }
        return post({ type: 'estimated', job: msg.job, estimate: await p });
      } catch (err) {
        return post({ type: 'failed', job: msg.job, error: message(err, msg.lang) });
      }
    }
    case 'run': {
      try {
        // The engine gets each file as it arrived (with its password), so it can say what protection
        // it removed, or sign a protected, signed PDF as it is. Unlocking again is cached by bytes.
        const inputs: InputFile[] = msg.files.map((f) => {
          const file = files.get(f.id)!;
          return { name: f.name, bytes: file.original, password: f.password ?? file.password };
        });
        const provided = msg.ocrWords;
        const res = await run(msg.recipe, inputs, {
          lang: msg.lang, word: convertOnce, textFonts: loadTextFonts, confirmed: true, kdpHints: KDP_HINTS[msg.lang],
          ocr: { assets: ocrAssets, pageWords: async (page) => provided?.[page] }, wasmUrl: pdfjsWasm(),
        });
        // Nothing to flatten or clean: no copy (on a signed PDF it would only lose the signature).
        if (res.unchanged) return post({ type: 'done', job: msg.job, outputs: [], notes: [...res.notes, t(msg.lang, 'note.unchanged')], warnings: [], unchanged: true });
        const outputs: Output[] = res.outputs.map((o) => ({ name: o.filename, bytes: o.bytes, pageCount: o.pageCount }));
        const unmet = res.goals.filter((g) => !g.met);
        return post({ type: 'done', job: msg.job, outputs, notes: [...res.notes, ...unmet.map((g) => g.message)], warnings: res.warnings, pending: unmet.length, kept: res.keptAnnotations, missed: res.targetMissed, barely: res.barelyReduced }, outputs.map((o) => o.bytes.buffer));
      } catch (err) {
        return post({ type: 'failed', job: msg.job, error: message(err, msg.lang) });
      }
    }
    case 'batch': {
      try {
        const inputs: InputFile[] = msg.files.map((f) => {
          const file = files.get(f.id)!;
          return { name: f.name, bytes: file.original, password: file.password };
        });
        const res = await runBatch(msg.recipe, inputs, { lang: msg.lang, kdpHints: KDP_HINTS[msg.lang], word: convertOnce, textFonts: loadTextFonts, confirmed: true, ocr: { assets: ocrAssets }, wasmUrl: pdfjsWasm() });
        const outputs: Output[] = res.outputs.map((o) => ({ name: o.filename, bytes: o.bytes, pageCount: o.pageCount }));
        const done = res.items.filter((i) => i.result);
        const same = done.filter((i) => i.result!.unchanged);
        const notes = [
          t(msg.lang, 'batch.done', { ok: res.succeeded, total: res.items.length }),
          ...same.map((i) => `${i.input}: ${t(msg.lang, 'note.unchanged')}`),
          ...done.flatMap((i) => i.result!.goals.filter((g) => !g.met).map((g) => `${i.input}: ${g.message}`)),
        ];
        const warnings = [...res.items.flatMap((i) => (i.issues ?? []).map((x) => x.message)), ...new Set(done.flatMap((i) => i.result!.warnings))];
        const kept = done.reduce((n, i) => n + i.result!.keptAnnotations, 0);
        if (!outputs.length && same.length && same.length === done.length) return post({ type: 'done', job: msg.job, outputs, notes, warnings, unchanged: true });
        if (!outputs.length) return post({ type: 'failed', job: msg.job, error: warnings.join(' ') });
        const pending = done.reduce((n, i) => n + i.result!.goals.filter((g) => !g.met).length, 0);
        return post({ type: 'done', job: msg.job, outputs, notes, warnings, pending, kept, missed: done.some((i) => i.result!.targetMissed), barely: done.some((i) => i.result!.barelyReduced) }, outputs.map((o) => o.bytes.buffer));
      } catch (err) {
        return post({ type: 'failed', job: msg.job, error: message(err, msg.lang) });
      }
    }
    case 'ocrPage': {
      try {
        const words = await recognize({ data: msg.data, width: msg.width, height: msg.height }, { lang: msg.language, assets: ocrAssets, dpi: msg.dpi });
        return post({ type: 'ocrWords', job: msg.job, words: placeWords(words, msg.toPage) });
      } catch (err) {
        return post({ type: 'failed', job: msg.job, error: message(err, msg.lang) });
      }
    }
    case 'find': {
      try {
        const file = files.get(msg.id);
        if (!file) return post({ type: 'found', job: msg.job, matches: [] });
        const pdf = kindOf(file.bytes) === 'word' ? (await convertOnce(file.bytes)).pdf : file.bytes;
        const matches = await core.findText(pdf, { terms: msg.terms, patterns: msg.patterns as core.RedactPattern[] });
        return post({ type: 'found', job: msg.job, matches });
      } catch (err) {
        return post({ type: 'failed', job: msg.job, error: message(err, msg.lang) });
      }
    }
    case 'kdpCheck': {
      try {
        const file = files.get(msg.id);
        if (!file) return post({ type: 'failed', job: msg.job, error: 'missing file' });
        const pdf = kindOf(file.bytes) === 'word' ? (await convertOnce(file.bytes)).pdf : file.bytes;
        const report = await core.kdpCheck(pdf, msg.spec);
        const lines: KdpCheck['lines'] = kdpGoals(report, msg.spec, msg.lang, KDP_HINTS[msg.lang]).map((g) => ({
          level: g.met ? (g.actual === true ? 'ok' : 'warning') : 'error',
          text: g.message.replace(/^[✓⚠✗]\s*/, ''),
        }));
        return post({ type: 'kdpReport', job: msg.job, check: { report, lines } });
      } catch (err) {
        return post({ type: 'failed', job: msg.job, error: message(err, msg.lang) });
      }
    }
    case 'blanks': {
      try {
        const file = files.get(msg.id);
        if (!file) return post({ type: 'failed', job: msg.job, error: 'missing file' });
        const pdf = kindOf(file.bytes) === 'word' ? (await convertOnce(file.bytes)).pdf : file.bytes;
        return post({ type: 'blanks', job: msg.job, report: await core.findBlankPages(pdf, { wasmUrl: pdfjsWasm() }) });
      } catch (err) {
        return post({ type: 'failed', job: msg.job, error: message(err, msg.lang) });
      }
    }
    case 'extractImages': {
      try {
        const file = files.get(msg.id);
        if (!file) return post({ type: 'failed', job: msg.job, error: 'missing file' });
        const report = await core.extractImages(file.bytes, { pages: msg.pages, wasmUrl: pdfjsWasm() });
        const stem = file.name.replace(/\.[^.]+$/, '');
        const outputs: Output[] = report.images.map((img) => ({
          name: msg.lang === 'es' ? `${stem}-pagina-${img.page}-imagen-${img.index}.${img.format}` : `${stem}-page-${img.page}-image-${img.index}.${img.format}`,
          bytes: img.bytes, pageCount: 1, type: img.format === 'jpg' ? 'image/jpeg' : 'image/png', width: img.width, height: img.height,
        }));
        const notes = [t(msg.lang, !outputs.length ? 'note.extractNone' : outputs.length === 1 ? 'note.extract1' : 'note.extract', { count: outputs.length })];
        const warnings = [
          ...(report.small ? [t(msg.lang, 'note.extractSmallWeb', { count: report.small })] : []),
          ...(report.unreadable ? [t(msg.lang, 'note.extractUnreadable', { count: report.unreadable })] : []),
        ];
        return post({ type: 'done', job: msg.job, outputs, notes, warnings }, outputs.map((o) => o.bytes.buffer));
      } catch (err) {
        return post({ type: 'failed', job: msg.job, error: message(err, msg.lang) });
      }
    }
    case 'toWord':
    case 'toExcel': {
      try {
        const file = files.get(msg.id);
        if (!file) return post({ type: 'failed', job: msg.job, error: 'missing file' });
        const stem = file.name.replace(/\.[^.]+$/, '');
        // Recognize first: the same OCR step as the OCR tool, with the words read on the page side.
        let source = file.bytes;
        const ocrNotes: string[] = [];
        if (msg.ocr) {
          const words = msg.ocr.words;
          const res = await run({ version: 1, steps: [{ op: 'ocr', language: msg.ocr.language }] }, [{ name: file.name, bytes: file.original, password: file.password }], {
            lang: msg.lang, confirmed: true, ocr: { assets: ocrAssets, pageWords: async (page) => words[page] },
          });
          source = res.bytes;
          ocrNotes.push(...res.notes);
        }
        const recognizedPages = msg.ocr ? Object.keys(msg.ocr.words).map(Number) : undefined;
        if (msg.type === 'toExcel') {
          const { bytes, report } = await core.pdfToExcel(source, { pages: msg.pages, title: stem, recognizedPages, wasmUrl: pdfjsWasm(), sheets: msg.sheets, text: msg.text, decimal: msg.decimal, lang: msg.lang });
          const noTables = msg.text === false && report.tables === 0;
          const outputs: Output[] = noTables ? [] : [{ name: `${stem}.xlsx`, bytes, pageCount: Math.max(1, report.sheets), type: XLSX_TYPE }];
          const notes = [
            ...ocrNotes,
            ...(!noTables ? [t(msg.lang, 'note.toExcel', { sheets: report.sheets, tables: report.tables, numbers: report.numbers })] : []),
            ...(report.decimal && report.numbers ? [t(msg.lang, 'note.toExcelDecimal', { mark: report.decimal, example: report.decimal === ',' ? '1.234,56' : '1,234.56' })] : []),
            ...(!report.tables && report.rows ? [t(msg.lang, 'note.toExcelNoTables')] : []),
            ...(report.repeatedHeaders ? [t(msg.lang, 'note.toExcelHeaders', { count: report.repeatedHeaders })] : []),
          ];
          const warnings = [
            ...(noTables ? [t(msg.lang, 'note.toExcelTablesOnlyEmpty')] : []),
            ...(report.scannedPages.length ? [t(msg.lang, msg.ocr ? 'note.toExcelStillScanned' : 'note.toExcelScannedWeb', { pages: report.scannedPages.join(', ') })] : []),
            ...(report.unreadablePages.length ? [t(msg.lang, 'note.toExcelUnreadable', { pages: report.unreadablePages.join(', ') })] : []),
          ];
          return post({ type: 'done', job: msg.job, outputs, notes, warnings, scanned: report.scannedPages }, noTables ? [] : [bytes.buffer]);
        }
        const { bytes, report } = await core.pdfToWord(source, { pages: msg.pages, title: stem, recognizedPages, wasmUrl: pdfjsWasm() });
        const outputs: Output[] = [{ name: `${stem}.docx`, bytes, pageCount: report.pages, type: DOCX_TYPE }];
        const notes = [...ocrNotes, t(msg.lang, 'note.toWord', { paragraphs: report.paragraphs, tables: report.tables, images: report.images })];
        const warnings = [
          ...(report.scannedPages.length ? [t(msg.lang, msg.ocr ? 'note.toWordStillScanned' : 'note.toWordScannedWeb', { pages: report.scannedPages.join(', ') })] : []),
          ...(report.unreadablePages.length ? [t(msg.lang, 'note.toWordUnreadable', { pages: report.unreadablePages.join(', ') })] : []),
        ];
        return post({ type: 'done', job: msg.job, outputs, notes, warnings, scanned: report.scannedPages }, [bytes.buffer]);
      } catch (err) {
        return post({ type: 'failed', job: msg.job, error: message(err, msg.lang) });
      }
    }
    case 'plan': {
      try {
        const inputs: InputFile[] = msg.files.map((f) => {
          const file = files.get(f.id)!;
          return { name: f.name, bytes: file.original, password: file.password };
        });
        const opts = { word: convertOnce, kdpHints: KDP_HINTS[msg.lang], wasmUrl: pdfjsWasm() };
        const p = await plan(msg.recipe, inputs, { ...opts, lang: msg.lang });
        const en = p.ok ? [] : msg.lang === 'en' ? p.issues : (await plan(msg.recipe, inputs, { ...opts, lang: 'en' })).issues;
        return post({ type: 'planned', job: msg.job, plan: {
          ok: p.ok, recipe: p.recipe, steps: p.steps, destructiveSteps: p.destructiveSteps, predictedPages: p.predictedPages,
          outputCount: p.outputCount, warnings: p.warnings, issues: p.issues.map((i) => i.message), issuesEn: en.map((i) => i.message),
        } });
      } catch (err) {
        return post({ type: 'failed', job: msg.job, error: message(err, msg.lang) });
      }
    }
    case 'describe': {
      const parsed = Recipe.safeParse(msg.recipe);
      if (!parsed.success) {
        const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
        return post({ type: 'failed', job: msg.job, error: t(msg.lang, 'SCHEMA', { issues }) });
      }
      return post({ type: 'described', job: msg.job, steps: parsed.data.steps.map((st) => describeStep(st, msg.lang)) });
    }
    case 'certificate': {
      // The certificate and its password stay in this worker; only who signs goes back to the page.
      try {
        const info = await core.readCertificate(files.get(msg.id)!.bytes, msg.password);
        return post({ type: 'certificate', job: msg.job, info });
      } catch (err) {
        return post({ type: 'failed', job: msg.job, error: message(err, msg.lang), code: err instanceof HilvanaError ? err.code : undefined });
      }
    }
  }
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  void handle(e.data);
};
