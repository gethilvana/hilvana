// Text helpers shared by the benchmarks: text of a PDF as a reader would join it, and the OCR
// scores (word F1 as a bag, exact numbers, character errors). bench/run.mjs and bench/ocr/run.mjs
// use the same functions, so a figure means the same thing in both reports.
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
export async function pdfText(bytes, maxPages = Infinity) {
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, useSystemFonts: false });
  try {
    const doc = await task.promise;
    const pages = [];
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
      // Join text pieces as a reader would: no space between pieces that touch on the same line
      // (a word drawn with two fonts is one word), a space for a gap, a line break otherwise.
      const items = (await (await doc.getPage(i)).getTextContent()).items.filter((x) => x.transform);
      let text = '';
      items.forEach((it, k) => {
        text += it.str ?? '';
        const next = items[k + 1];
        if (!next) return;
        const h = it.height || Math.hypot(it.transform[2], it.transform[3]) || 10;
        const sameLine = Math.abs(next.transform[5] - it.transform[5]) < h * 0.5;
        const gap = next.transform[4] - (it.transform[4] + (it.width ?? 0));
        text += it.hasEOL || !sameLine ? '\n' : gap > h * 0.15 ? ' ' : '';
      });
      pages.push(text);
    }
    return { pageCount: doc.numPages, text: pages.join('\n') };
  } finally {
    await task.destroy();
  }
}
export const norm = (s) => s.normalize('NFC').replace(/\s+/g, ' ').trim();
export const tokens = (s) => (s.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []);

export function lev(a, b) {
  const m = a.length, n = b.length;
  let prev = new Uint32Array(n + 1).map((_, j) => j);
  let cur = new Uint32Array(n + 1);
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}
export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
export const median = (xs) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); const k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
export const pct = (x) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)} %` : '—');
export const secs = (ms) => (!Number.isFinite(ms) ? '—' : ms < 1000 ? `${Math.max(1, Math.round(ms))} ms` : `${(ms / 1000).toFixed(2)} s`);
export async function timed(fn) { const t = performance.now(); const v = await fn(); return [v, performance.now() - t]; }

/**
 * OCR quality against the exact text. Words are compared as a bag (F1), because OCR may read a
 * table column by column: the words are right even when their order differs from the source.
 * Numbers must be read exactly. The character error rate is reported for letters (prose), where
 * the reading order is unambiguous.
 */
export function ocrScore(found, truthLines, prose) {
  const truth = norm(truthLines.join(' '));
  const got = norm(found);
  const strip = (w) => w.replace(/^[^\p{L}\p{N}$-]+|[^\p{L}\p{N}]+$/gu, '');
  const tw = truth.split(' ').map(strip).filter(Boolean), gw = got.split(' ').map(strip).filter(Boolean);
  const bag = new Map();
  for (const w of tw) bag.set(w, (bag.get(w) ?? 0) + 1);
  let hit = 0;
  for (const w of gw) { const n = bag.get(w) ?? 0; if (n) { hit++; bag.set(w, n - 1); } }
  const precision = gw.length ? hit / gw.length : 0, rec = tw.length ? hit / tw.length : 0;
  const numbers = tw.filter((w) => /\d/.test(w));
  const gotSet = new Set(gw);
  return {
    words: precision + rec ? (2 * precision * rec) / (precision + rec) : 0,
    numbers: numbers.length ? numbers.filter((w) => gotSet.has(w)).length / numbers.length : 1,
    cer: prose ? lev(got, truth) / truth.length : undefined,
  };
}
