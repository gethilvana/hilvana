// What the comparison needs to treat every engine the same way.

/**
 * Plain text from an engine's output. Some engines answer in Markdown or HTML (headings, tables,
 * emphasis, escapes); the Spanish scoring compares words and numbers, so the markup is taken out
 * and never counts for or against an engine. Text without markup comes back unchanged.
 */
export function plain(s) {
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d|table)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ') // images
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // links keep their words
    .replace(/^\s{0,3}#{1,6}\s+/gm, '') // headings
    .replace(/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/gm, '') // table rules
    .replace(/\|/g, ' ') // table cells
    .replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,;:]|$)/g, '$1$2') // emphasis
    .replace(/\\([\\`*_{}[\]()#+\-.!$|<>])/g, '$1') // escapes
    .replace(/^\s*[-*+]\s+/gm, '') // list bullets
    .replace(/`+/g, '');
}

/**
 * List prices per page, as published by each service on 11 Dec 2026, for the cost column.
 * Mistral: docs.mistral.ai pricing, OCR 4.1 USD 4 and OCR 3 (mistral-ocr-2512) USD 2 per 1000 pages.
 * Reducto: docs.reducto.ai credit usage, Parse r-1 USD 10 and r-1 mini USD 1 per 1000 pages.
 * The local engines cost only the machine they run on.
 */
export const PRICES = {
  // mistral-ocr-latest points at the newest model (OCR 4.1 when this was written), priced like it.
  mistral: (model = '') => (/2512|ocr-3/.test(model) ? 2 : 4) / 1000,
  reducto: (options = '') => (/mini/.test(options) ? 1 : 10) / 1000,
};
