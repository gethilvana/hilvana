import { useEffect, useState } from 'preact/hooks';
import type { BlankPagesReport } from '@hilvana/core';
import type { Lang } from '@hilvana/recipes';
import type { Engine } from './engine';
import type { Strings } from './i18n';
import { PageImage } from './options';
import { Check } from './security';
import type { Preview } from './thumbs';
import type { Options } from './tools';

type Set = <K extends keyof Options>(key: K, value: Options[K]) => void;

/**
 * Blank pages and slanted scans. The blank pages are looked for on the device as soon as the file is in,
 * and shown before anything is removed: each one can be kept with a tap.
 */
export function ScansPanel({ s, lang, engine, docId, preview, o, set }: {
  s: Strings;
  lang: Lang;
  engine: Engine;
  docId: string;
  preview?: Preview;
  o: Options;
  set: Set;
}) {
  const c = s.scans;
  const [report, setReport] = useState<BlankPagesReport | null>(null);
  const [state, setState] = useState<'looking' | 'done' | 'failed'>('looking');

  useEffect(() => {
    let live = true;
    setState('looking');
    set('scansChecked', null);
    set('scansRemove', []);
    engine.findBlanks(docId, lang).then((r) => {
      if (!live) return;
      setReport(r);
      setState('done');
      set('scansRemove', r.blank.map((b) => b.page));
      set('scansChecked', docId);
    }, () => {
      if (!live) return;
      setReport(null);
      setState('failed');
      set('scansChecked', docId);
    });
    return () => { live = false; };
  }, [docId]);

  const blank = report?.blank ?? [];
  const total = preview?.pageCount ?? report?.checked ?? 0;
  const toggle = (page: number) => {
    const removing = o.scansRemove.includes(page);
    if (!removing && o.scansRemove.length + 1 >= total) return; // a document needs at least one page
    set('scansRemove', removing ? o.scansRemove.filter((p) => p !== page) : [...o.scansRemove, page].sort((a, b) => a - b));
  };

  return (
    <div class="security scans">
      <div class="field-group">
        <Check label={c.blank} hint={c.blankHint} checked={o.scansBlank} onChange={(v) => set('scansBlank', v)} />
        <Check label={c.deskew} hint={c.deskewHint} checked={o.scansDeskew} onChange={(v) => set('scansDeskew', v)} />
      </div>

      {o.scansBlank && (
        <section class="scans-blank" aria-labelledby="scans-blank-title">
          <h3 id="scans-blank-title" class="visually-hidden">{c.blank}</h3>
          <p class="redact-status" role="status">
            {state === 'looking' ? c.looking : state === 'failed' ? c.failed : blank.length ? c.found(blank.length) : c.none}
          </p>
          {state === 'done' && blank.length > 0 && (
            <div class="grid-wrap">
              {total > 0 && <p class="grid-summary" aria-live="polite">{c.summary(o.scansRemove.length, total)}</p>}
              <ol class="grid">
                {blank.map(({ page }) => {
                  const removing = o.scansRemove.includes(page);
                  return (
                    <li key={page} class={`page ${removing ? 'is-removed' : ''}`}>
                      <button
                        type="button"
                        class="page-toggle"
                        aria-pressed={removing}
                        aria-label={`${s.grid.page(page)}, ${removing ? s.grid.removed : c.keep}`}
                        onClick={() => toggle(page)}
                      >
                        {preview ? <PageImage preview={preview} page={page} turn={0} /> : <span class="page-img" />}
                        {removing && <span class="page-flag">{s.grid.removed}</span>}
                      </button>
                      <span class="page-foot"><span class="page-num">{page}</span></span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
          {state === 'done' && report!.unmeasured.length > 0 && <p class="hint">{c.unmeasured(report!.unmeasured)}</p>}
        </section>
      )}
      <p class="hint">{c.hint}</p>
    </div>
  );
}
