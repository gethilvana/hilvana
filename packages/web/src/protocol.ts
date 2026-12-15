import type { BlankPagesReport, CertificateInfo, CompressionEstimate, KdpReport, KdpSpec, PdfInfo, TextMatch } from '@hilvana/core';
import type { PageWords } from '@hilvana/office';
import type { Lang } from '@hilvana/recipes';

export type Kind = 'pdf' | 'word' | 'image' | 'certificate' | 'other';

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface Output {
  name: string;
  bytes: Uint8Array;
  pageCount: number;
  /** Set for images (PDF to images), Word documents (PDF to Word) and Excel workbooks (PDF to Excel, where pageCount counts sheets); PDFs leave it out. */
  type?: 'image/jpeg' | 'image/png' | typeof DOCX_TYPE | typeof XLSX_TYPE;
  width?: number;
  height?: number;
}

/** What KDP would say about a file, in the page's language. */
export interface KdpCheck {
  report: KdpReport;
  /** One line per finding: ✓ ready, ⚠ accepted with a caveat, ✗ to fix. */
  lines: { level: 'ok' | 'warning' | 'error'; text: string }[];
}

export type ToWorker =
  | { type: 'add'; id: string; name: string; bytes: Uint8Array; lang: Lang }
  | { type: 'remove'; id: string }
  | { type: 'unlock'; id: string; password: string; lang: Lang }
  /** Reads a file already added again (a Word file that failed offline, now that there is a connection). */
  | { type: 'retry'; id: string; lang: Lang }
  | { type: 'run'; job: number; recipe: unknown; files: { id: string; name: string; password?: string }[]; lang: Lang; ocrWords?: Record<number, PageWords> }
  | { type: 'ocrPage'; job: number; data: Uint8ClampedArray; width: number; height: number; toPage: [number, number, number, number, number, number]; dpi: number; language: 'spa' | 'eng'; lang: Lang }
  | { type: 'certificate'; job: number; id: string; password: string; lang: Lang }
  | { type: 'batch'; job: number; recipe: unknown; files: { id: string; name: string }[]; lang: Lang }
  | { type: 'describe'; job: number; recipe: unknown; lang: Lang }
  | { type: 'find'; job: number; id: string; terms: string[]; patterns: string[]; lang: Lang }
  | { type: 'kdpCheck'; job: number; id: string; spec: KdpSpec; lang: Lang }
  | { type: 'blanks'; job: number; id: string; lang: Lang }
  | { type: 'extractImages'; job: number; id: string; pages?: string; lang: Lang }
  /** `ocr`: words recognized on the scanned pages; the worker adds them as a text layer before converting. */
  | { type: 'toWord'; job: number; id: string; pages?: string; lang: Lang; ocr?: { words: Record<number, PageWords>; language: 'spa' | 'eng' } }
  | { type: 'toExcel'; job: number; id: string; pages?: string; sheets: 'page' | 'single'; text: boolean; decimal: 'auto' | ',' | '.'; lang: Lang; ocr?: { words: Record<number, PageWords>; language: 'spa' | 'eng' } }
  | { type: 'plan'; job: number; recipe: unknown; files: { id: string; name: string }[]; lang: Lang }
  /** Expected size at each compression level of a file already added; computed here, nothing is sent anywhere. */
  | { type: 'estimate'; job: number; id: string; lang: Lang };

/** A recipe checked against the real files, as the agent panel shows it. */
export interface CheckedPlan {
  ok: boolean;
  recipe?: unknown;
  steps: string[];
  destructiveSteps: number[];
  predictedPages?: number[];
  outputCount?: number;
  warnings: string[];
  issues: string[];
  /** The same issues in English, for the model's one retry. */
  issuesEn: string[];
}

export type FromWorker =
  /** `retryOnline`: the file could not be read for lack of a connection (Word fonts not downloaded yet); add it again when back online. */
  | { type: 'added'; id: string; kind: Kind; info?: PdfInfo; preview?: Uint8Array; warnings?: string[]; error?: string; needsPassword?: boolean; retryOnline?: boolean; lossy?: boolean; damaged?: boolean }
  | { type: 'done'; job: number; outputs: Output[]; notes: string[]; warnings: string[]; pending?: number; unchanged?: boolean; kept?: number; scanned?: number[]; missed?: boolean; barely?: boolean }
  | { type: 'certificate'; job: number; info: CertificateInfo }
  | { type: 'described'; job: number; steps: string[] }
  | { type: 'found'; job: number; matches: TextMatch[] }
  | { type: 'kdpReport'; job: number; check: KdpCheck }
  | { type: 'blanks'; job: number; report: BlankPagesReport }
  | { type: 'ocrWords'; job: number; words: PageWords }
  | { type: 'planned'; job: number; plan: CheckedPlan }
  | { type: 'estimated'; job: number; estimate: CompressionEstimate }
  | { type: 'failed'; job: number; error: string; code?: string };
