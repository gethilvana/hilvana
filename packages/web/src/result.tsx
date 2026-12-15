import { useEffect, useMemo, useState } from 'preact/hooks';
import { zipSync } from 'fflate';
import type { Strings } from './i18n';
import { DOCX_TYPE, XLSX_TYPE, type Output } from './protocol';
import { openPreview } from './thumbs';
import { formatSize } from './ui';

export interface Result {
  outputs: Output[];
  notes: string[];
  warnings: string[];
  recipe?: unknown;
  /** The recipe ran once per input file (Word batch). */
  recipeEach?: boolean;
  zipName?: string;
  /** Goals the result still misses: the title then says the file was made but fixes remain. */
  pending?: number;
  /** Nothing to change: no file was made, and the title says so. */
  unchanged?: boolean;
  /** A conversion found no eligible content and made no file. */
  noOutput?: boolean;
  /** Annotations flatten left as they were: the title then says so instead of "Done". */
  kept?: number;
  /** Files on the list were left out (damaged, not taken by this tool, Word without its fonts offline). */
  partial?: boolean;
  /** A Word file in the result printed some characters as "?". */
  lossy?: boolean;
  /** Compress: the file stayed above the size asked for. The file is still offered; the title says so. */
  missed?: boolean;
  /** Compress: the file came out less than 5 % smaller. */
  barely?: boolean;
  /** PDF to Word: scanned pages that came out as pictures, which OCR can turn into text. */
  ocrPages?: number[];
}

function useObjectUrl(bytes: Uint8Array, type: string) {
  const url = useMemo(() => URL.createObjectURL(new Blob([bytes as BlobPart], { type })), [bytes, type]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return url;
}

/**
 * Phones and tablets get the system share sheet ("Save to Files", AirDrop, Mail...). On iPhone and
 * iPad a download link often does nothing, above all when Hilvana runs from the home screen.
 */
function canShareFiles(): boolean {
  try {
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function'
      && matchMedia('(pointer: coarse)').matches
      && navigator.canShare({ files: [new File([new Uint8Array(1)], 'x.pdf', { type: 'application/pdf' })] });
  } catch { return false; }
}

function ShareButton({ s, bytes, name, type, primary }: { s: Strings; bytes: Uint8Array; name: string; type: string; primary?: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <button type="button" class={`btn ${primary ? 'btn-primary' : 'btn-thread'} btn-share`} onClick={async () => {
        setFailed(false);
        try {
          await navigator.share({ files: [new File([bytes as BlobPart], name, { type })] });
        } catch (err) {
          // Closing the sheet is not a failure.
          if ((err as DOMException)?.name !== 'AbortError') setFailed(true);
        }
      }}>{s.result.share}</button>
      {failed && <span class="file-error" role="alert">{s.result.shareFailed}</span>}
    </>
  );
}

function OutputRow({ s, out, share, only }: { s: Strings; out: Output; share: boolean; only: boolean }) {
  const url = useObjectUrl(out.bytes, out.type ?? 'application/pdf');
  const [thumb, setThumb] = useState<string>();
  useEffect(() => {
    if (out.type === DOCX_TYPE || out.type === XLSX_TYPE) return; // no preview for Word and Excel files
    if (out.type) { setThumb(url); return; } // an image is its own thumbnail
    let live = true;
    let destroy: (() => void) | undefined;
    // Previews are optional: if the result goes away while one is still drawing, pdf.js cancels it.
    openPreview(out.bytes.slice())
      .then(async (p) => {
        if (!live) return p.destroy();
        destroy = p.destroy;
        const u = await p.page(1, 64);
        if (live) setThumb(u);
      })
      .catch(() => undefined);
    return () => { live = false; destroy?.(); };
  }, [out.bytes]);
  return (
    <li class="file output">
      <span class="thumb">{thumb ? <img src={thumb} alt="" /> : <span class="thumb-blank" />}</span>
      <div class="file-main">
        <span class="file-name">{out.name}</span>
        <span class="file-meta">{[out.type === XLSX_TYPE ? s.result.sheets(out.pageCount) : out.type && out.type !== DOCX_TYPE ? s.result.pixels(out.width ?? 0, out.height ?? 0) : s.result.pages(out.pageCount), formatSize(out.bytes.byteLength)].join(', ')}</span>
      </div>
      <div class="output-actions">
        {share && <ShareButton s={s} bytes={out.bytes} name={out.name} type={out.type ?? 'application/pdf'} primary={only} />}
        <a class={`btn ${share ? 'btn-quiet' : only ? 'btn-primary' : 'btn-thread'} btn-download`} href={url} download={out.name}>{s.result.download}</a>
      </div>
    </li>
  );
}

function ZipLink({ s, outputs, name, share }: { s: Strings; outputs: Output[]; name: string; share: boolean }) {
  const zip = useMemo(() => zipSync(Object.fromEntries(outputs.map((o) => [o.name, [o.bytes, { level: 0 }] as [Uint8Array, { level: 0 }]]))), [outputs]);
  const url = useObjectUrl(zip, 'application/zip');
  return (
    <div class="output-actions">
      {share && <ShareButton s={s} bytes={zip} name={name} type="application/zip" primary />}
      <a class={`btn ${share ? 'btn-quiet' : 'btn-primary'} btn-download`} href={url} download={name}>{s.result.downloadZip}</a>
    </div>
  );
}

/** Save the recipe of this result for later, in this browser, under a name the person chooses. */
function SaveRecipe({ s, defaultName, onSave }: { s: Strings; defaultName: string; onSave: (name: string) => boolean }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(defaultName);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  if (status?.ok) return <p class="hint" role="status">{status.text}</p>;
  if (!open) return <button type="button" class="btn btn-quiet" onClick={() => setOpen(true)}>{s.saved.save}</button>;
  return (
    <form class="save-recipe" onSubmit={(e) => {
      e.preventDefault();
      if (!name.trim()) return;
      const ok = onSave(name.trim());
      setStatus({ ok, text: ok ? s.saved.savedOk(name.trim()) : s.saved.saveFailed });
    }}>
      <label for="recipe-name">{s.saved.saveName}</label>
      <div class="file-password-row">
        <input id="recipe-name" type="text" maxLength={120} value={name} onInput={(e) => setName(e.currentTarget.value)} />
        <button type="submit" class="btn btn-thread btn-small" disabled={!name.trim()}>{s.saved.saveAction}</button>
      </div>
      {status && !status.ok && <p class="file-error" role="alert">{status.text}</p>}
    </form>
  );
}

export function ResultPanel({ s, result, onReset, save, onOcr }: {
  s: Strings;
  result: Result;
  onReset: () => void;
  /** Recognize the text of the scanned pages and convert again (PDF to Word). */
  onOcr?: () => void;
  /** Offered when the recipe can be saved; `blocked` explains why it cannot. */
  save?: { defaultName: string; onSave: (name: string) => boolean } | { blocked: true };
}) {
  const [copied, setCopied] = useState(false);
  const share = useMemo(canShareFiles, []);
  const json = result.recipe ? JSON.stringify(result.recipe, null, 2) : '';
  return (
    <section class="result" aria-labelledby="result-title" tabIndex={-1} id="result">
      <h2 id="result-title">{result.noOutput ? s.result.titleNoOutput : result.unchanged ? s.result.titleUnchanged : result.partial ? s.result.titlePartial : result.lossy ? s.result.titleLossy : result.missed ? s.result.titleMissed : result.barely ? s.result.titleBarely : result.pending ? s.result.titlePending : result.kept ? s.result.titleKept : s.result.title}</h2>
      <ol class="files">{result.outputs.map((o) => <OutputRow key={o.name} s={s} out={o} share={share} only={result.outputs.length === 1} />)}</ol>
      {result.outputs.length > 1 && <ZipLink s={s} outputs={result.outputs} name={result.zipName ?? 'hilvana.zip'} share={share} />}
      {result.notes.length > 0 && <ul class="notes">{result.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      {result.warnings.length > 0 && (
        <ul class="notes notes-warn">{result.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
      )}
      {onOcr && <p><button type="button" class="btn btn-thread" onClick={onOcr}>{s.result.ocrAgain}</button></p>}
      {json && (
        <details class="recipe">
          <summary>{s.result.recipe}</summary>
          <p class="hint">{(result.recipeEach ? s.result.recipeEachHint : s.result.recipeHint).split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}</p>
          <pre><code>{json}</code></pre>
          <button type="button" class="btn btn-quiet btn-small" onClick={async () => {
            try { await navigator.clipboard.writeText(json); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ }
          }}>{copied ? s.result.copied : s.result.copy}</button>
        </details>
      )}
      <div class="result-more">
        {save && ('blocked' in save ? <p class="hint">{s.saved.cannotSave}</p> : <SaveRecipe s={s} defaultName={save.defaultName} onSave={save.onSave} />)}
        <button type="button" class="btn btn-quiet" onClick={onReset}>{s.result.again}</button>
      </div>
    </section>
  );
}
