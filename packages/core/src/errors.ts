export type HilvanaErrorCode =
  | 'EMPTY_DOCUMENT'
  | 'INVALID_RANGE'
  | 'PAGE_OUT_OF_RANGE'
  | 'NO_INPUTS'
  | 'ENCRYPTED'
  | 'PASSWORD_REQUIRED'
  | 'WRONG_PASSWORD'
  | 'INVALID_CERTIFICATE'
  | 'WRONG_CERTIFICATE_PASSWORD'
  | 'CERTIFICATE_EXPIRED'
  | 'CERTIFICATE_NOT_YET_VALID'
  | 'INVALID_PDF'
  | 'UNSUPPORTED_IMAGE'
  | 'HEIC_NOT_SUPPORTED'
  | 'WOULD_REMOVE_ALL_PAGES'
  | 'INVALID_ARGUMENT'
  | 'UNSUPPORTED_CHARACTERS'
  | 'REDACTION_UNSUPPORTED'
  | 'REDACTION_INCOMPLETE'
  | 'KDP_TRIM_UNSUPPORTED'
  | 'FORM_NO_FIELDS'
  | 'FORM_UNKNOWN_FIELD'
  | 'FORM_SIGNATURE_FIELD'
  | 'FORM_READ_ONLY'
  | 'FORM_VALUE_TYPE'
  | 'FORM_TOO_LONG'
  | 'FORM_NOT_MULTILINE'
  | 'FORM_ONE_OPTION'
  | 'FORM_UNKNOWN_OPTION'
  | 'FORM_MIXED_SCRIPTS'
  | 'CROP_TOO_SMALL'
  /** A damaged PDF in which not a single page could be recovered. */
  | 'UNREPAIRABLE'
  /** The OCR engine or a language model could not be downloaded (offline, before its first use). */
  | 'OCR_ASSETS_UNAVAILABLE'
  /** The fonts for converting Word could not be downloaded (offline, before their first use). */
  | 'WORD_FONTS_UNAVAILABLE';

/** Error with a stable code so every surface (web, CLI, MCP) can localize it. */
export class HilvanaError extends Error {
  readonly code: HilvanaErrorCode;
  readonly details: Record<string, unknown>;

  constructor(code: HilvanaErrorCode, details: Record<string, unknown> = {}) {
    super(`${code} ${JSON.stringify(details)}`);
    this.name = 'HilvanaError';
    this.code = code;
    this.details = details;
  }
}
