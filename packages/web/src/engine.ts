import type { BlankPagesReport, CertificateInfo, CompressionEstimate, KdpSpec, TextMatch } from '@hilvana/core';
import type { PageWords } from '@hilvana/office';
import type { Raster } from './thumbs';
import type { Lang } from '@hilvana/recipes';
import type { CheckedPlan, FromWorker, KdpCheck, Output, ToWorker } from './protocol';

type Added = Extract<FromWorker, { type: 'added' }>;
/** `pending`: goals the result still misses (a KDP check that found errors, a size target not reached). */
/** `unchanged`: nothing to change, so no copy; `kept`: annotations flatten left as they were. */
export interface JobResult { outputs: Output[]; notes: string[]; warnings: string[]; pending?: number; unchanged?: boolean; kept?: number; scanned?: number[]; missed?: boolean; barely?: boolean }

/** Talks to the processing worker. Bytes are transferred, never copied through anything else. */
export class Engine {
  private _worker?: Worker;
  private added = new Map<string, (m: Added) => void>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private jobs = new Map<number, { resolve: (r: any) => void; reject: (e: Error) => void }>();
  private nextJob = 1;
  private heard = false;
  private broken = false;
  /** Shown on every pending file and job if the engine cannot start; the page sets it in its language. */
  brokenMessage = 'Hilvana was updated while this page was open. Reload the page and add the files again.';

  /** The engine (~1.4 MB) only loads when the first file is added. */
  private get worker(): Worker {
    if (this._worker) return this._worker;
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<FromWorker>) => { this.heard = true; this.receive(e.data); };
    // A worker that fails before saying anything never loaded: typically a tab opened before a
    // deploy asking for a script the site no longer has. Fail everything waiting, instead of
    // leaving files "Reading…" forever.
    w.onerror = (e) => {
      if (this.heard) return;
      e.preventDefault();
      this.fail();
    };
    return (this._worker = w);
  }

  private fail() {
    this.broken = true;
    for (const [id, resolve] of this.added) resolve({ type: 'added', id, kind: 'other', error: this.brokenMessage });
    this.added.clear();
    for (const job of this.jobs.values()) job.reject(Object.assign(new Error(this.brokenMessage), { code: 'ENGINE_UNAVAILABLE' }));
    this.jobs.clear();
  }

  private receive(m: FromWorker) {
    if (m.type === 'added') {
      this.added.get(m.id)?.(m);
      this.added.delete(m.id);
      return;
    }
    const job = this.jobs.get(m.job);
    this.jobs.delete(m.job);
    if (!job) return;
    if (m.type === 'done') job.resolve({ outputs: m.outputs, notes: m.notes, warnings: m.warnings, pending: m.pending ?? 0, unchanged: !!m.unchanged, kept: m.kept ?? 0, scanned: m.scanned ?? [], missed: !!m.missed, barely: !!m.barely });
    else if (m.type === 'certificate') job.resolve(m.info);
    else if (m.type === 'described') job.resolve(m.steps);
    else if (m.type === 'found') job.resolve(m.matches);
    else if (m.type === 'kdpReport') job.resolve(m.check);
    else if (m.type === 'blanks') job.resolve(m.report);
    else if (m.type === 'ocrWords') job.resolve(m.words);
    else if (m.type === 'planned') job.resolve(m.plan);
    else if (m.type === 'estimated') job.resolve(m.estimate);
    else job.reject(Object.assign(new Error(m.error), { code: m.code }));
  }

  private send(msg: ToWorker, transfer: Transferable[] = []) {
    this.worker.postMessage(msg, transfer);
    // Anything sent after the engine failed to start answers at once, with the same message.
    if (this.broken) queueMicrotask(() => this.fail());
  }

  add(id: string, name: string, bytes: Uint8Array, lang: Lang): Promise<Added> {
    return new Promise((resolve) => {
      this.added.set(id, resolve);
      this.send({ type: 'add', id, name, bytes, lang }, [bytes.buffer]);
    });
  }

  /** Opens a password-protected PDF already added under `id`. The password stays in this browser. */
  /** Reads a file already added under `id` again. */
  retry(id: string, lang: Lang): Promise<Added> {
    return new Promise((resolve) => {
      this.added.set(id, resolve);
      this.send({ type: 'retry', id, lang });
    });
  }

  unlock(id: string, password: string, lang: Lang): Promise<Added> {
    return new Promise((resolve) => {
      this.added.set(id, resolve);
      this.send({ type: 'unlock', id, password, lang });
    });
  }

  remove(id: string) {
    if (this._worker) this.send({ type: 'remove', id });
  }

  private job<T = JobResult>(build: (job: number) => ToWorker): Promise<T> {
    const job = this.nextJob++;
    return new Promise((resolve, reject) => {
      this.jobs.set(job, { resolve, reject });
      this.send(build(job));
    });
  }

  /** Passwords in `files` (certificates) are used inside the worker only, never stored. */
  run(recipe: unknown, files: { id: string; name: string; password?: string }[], lang: Lang, ocrWords?: Record<number, PageWords>) {
    return this.job((job) => ({ type: 'run', job, recipe, files, lang, ocrWords }));
  }

  /** Recognizes the words of one page drawn by the page itself; the pixels are moved, not copied. */
  ocrPage(r: Raster, language: 'spa' | 'eng', lang: Lang) {
    const job = this.nextJob++;
    return new Promise<PageWords>((resolve, reject) => {
      this.jobs.set(job, { resolve, reject });
      this.send({ type: 'ocrPage', job, data: r.data, width: r.width, height: r.height, toPage: r.toPage, dpi: r.dpi, language, lang }, [r.data.buffer]);
    });
  }

  /** Runs the recipe on each document separately; documents that fail are reported in `warnings`. */
  batch(recipe: unknown, files: { id: string; name: string }[], lang: Lang) {
    return this.job((job) => ({ type: 'batch', job, recipe, files, lang }));
  }

  /** Finds text to redact in a file already added under `id`. */
  find(id: string, terms: string[], patterns: string[], lang: Lang) {
    return this.job<TextMatch[]>((job) => ({ type: 'find', job, id, terms, patterns, lang }));
  }

  /** Checks a file already added under `id` against KDP's requirements for a book. */
  kdpCheck(id: string, spec: KdpSpec, lang: Lang) {
    return this.job<KdpCheck>((job) => ({ type: 'kdpCheck', job, id, spec, lang }));
  }

  /** Finds the blank pages of a file already added under `id`, to show them before any is removed. */
  findBlanks(id: string, lang: Lang) {
    return this.job<BlankPagesReport>((job) => ({ type: 'blanks', job, id, lang }));
  }

  /** Converts a PDF already added under `id` to a Word document. */
  toWord(id: string, pages: string | undefined, lang: Lang, ocr?: { words: Record<number, PageWords>; language: 'spa' | 'eng' }) {
    return this.job((job) => ({ type: 'toWord', job, id, pages, lang, ocr }));
  }

  /** Converts the tables of a PDF already added under `id` to an Excel workbook. */
  toExcel(id: string, pages: string | undefined, layout: { sheets: 'page' | 'single'; text: boolean; decimal: 'auto' | ',' | '.' }, lang: Lang, ocr?: { words: Record<number, PageWords>; language: 'spa' | 'eng' }) {
    return this.job((job) => ({ type: 'toExcel', job, id, pages, ...layout, lang, ocr }));
  }

  /** Extracts the images embedded in a file already added under `id`. */
  extractImages(id: string, pages: string | undefined, lang: Lang) {
    return this.job<{ outputs: Output[]; notes: string[]; warnings: string[] }>((job) => ({ type: 'extractImages', job, id, pages, lang }));
  }

  /** Checks a recipe against files already added (the agent's answer), without running it. */
  plan(recipe: unknown, files: { id: string; name: string }[], lang: Lang) {
    return this.job<CheckedPlan>((job) => ({ type: 'plan', job, recipe, files, lang }));
  }

  /** Expected size at each compression level of a PDF already added under `id`. */
  estimate(id: string, lang: Lang) {
    return this.job<CompressionEstimate>((job) => ({ type: 'estimate', job, id, lang }));
  }

  /** Validates a recipe and describes its steps, without any file. */
  describe(recipe: unknown, lang: Lang) {
    return this.job<string[]>((job) => ({ type: 'describe', job, recipe, lang }));
  }

  /** Opens a certificate already added under `id`, to show who will sign. */
  certificate(id: string, password: string, lang: Lang) {
    return this.job<CertificateInfo>((job) => ({ type: 'certificate', job, id, password, lang }));
  }
}
