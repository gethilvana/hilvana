import { useEffect, useState } from 'preact/hooks';
import type { Lang } from '@hilvana/recipes';
import type { Engine } from './engine';
import type { Strings } from './i18n';
import { Select } from './options';
import type { KdpCheck } from './protocol';
import { Check } from './security';
import { KDP_INKS, KDP_TRIMS, kdpSpec, type KdpBinding, type KdpInk, type Options } from './tools';

type Set = <K extends keyof Options>(key: K, value: Options[K]) => void;

/** The book's format, and what KDP would say about the file as it is, checked again whenever the format changes. */
export function KdpPanel({ s, lang, engine, docId, o, set }: {
  s: Strings;
  lang: Lang;
  engine: Engine;
  docId: string;
  o: Options;
  set: Set;
}) {
  const k = s.kdp;
  const [check, setCheck] = useState<KdpCheck | null>(null);
  const [state, setState] = useState<'checking' | 'done' | 'failed'>('checking');
  const spec = kdpSpec(o);
  const key = JSON.stringify([docId, spec, lang]);

  useEffect(() => {
    let live = true;
    setState('checking');
    engine.kdpCheck(docId, spec, lang)
      .then((c) => { if (live) { setCheck(c); setState('done'); } }, () => { if (live) { setCheck(null); setState('failed'); } });
    return () => { live = false; };
  }, [key]);

  const errors = check?.lines.filter((l) => l.level === 'error').length ?? 0;
  const r = check?.report;
  return (
    <div class="security kdp">
      <div class="field-group">
        <KdpFormat s={s} o={o} set={set} />
        {!o.kdpBleed && <Check label={k.fit} hint={k.fitHint} checked={o.kdpFit} onChange={(v) => set('kdpFit', v)} />}
        <Check label={k.pad} hint={k.padHint} checked={o.kdpPad} onChange={(v) => set('kdpPad', v)} />
      </div>

      <section class="kdp-report" aria-labelledby="kdp-report-title">
        <h2 id="kdp-report-title">{k.title}</h2>
        <p class="redact-status" role="status">
          {state === 'checking' ? k.checking : state === 'failed' ? k.failed : errors === 0 ? k.ready : k.toFix(errors)}
        </p>
        {state === 'done' && r && (
          <>
            <p class="hint">
              {k.facts(r.pageSize.width, r.pageSize.height, r.pageCount, r.pageRange.min, r.pageRange.max)}
              <br />
              {k.margins(r.margins.inside, r.margins.outside)}
            </p>
            {check!.lines.some((l) => l.level !== 'ok') && (
              <ul class="kdp-lines">
                {check!.lines.filter((l) => l.level !== 'ok').map((l, i) => (
                  <li key={i} class={`kdp-${l.level}`}>
                    <span class="kdp-mark" aria-hidden="true">{l.level === 'error' ? '✗' : '⚠'}</span>
                    <span class="visually-hidden">{l.level === 'error' ? s.kdp.errorLabel : s.kdp.warningLabel}</span>
                    {l.text}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
      <p class="hint">{k.how}</p>
    </div>
  );
}

/** The book's format as KDP names it: binding, trim size, ink and paper, bleed. Shared by "Prepare for KDP" and the coloring book. */
function KdpFormat({ s, o, set }: { s: Strings; o: Options; set: Set }) {
  const k = s.kdp;
  function setBinding(b: KdpBinding) {
    set('kdpBinding', b);
    // Hardcover comes in fewer sizes: keep the trim when it exists, otherwise take the closest common one.
    if (!KDP_TRIMS[b].includes(o.kdpTrim)) set('kdpTrim', b === 'hardcover' ? '8.25x11' : '8.5x11');
  }
  return (
    <>
      <Select<KdpBinding> label={k.binding} value={o.kdpBinding} onChange={setBinding} options={[['paperback', k.paperback], ['hardcover', k.hardcover]]} />
      <Select<string> label={k.trim} value={o.kdpTrim} onChange={(v) => set('kdpTrim', v)} options={KDP_TRIMS[o.kdpBinding].map((t) => [t, k.trimLabel(t)])} />
      <Select<KdpInk> label={k.ink} value={o.kdpInk} onChange={(v) => set('kdpInk', v)} options={KDP_INKS.map((i) => [i, k.inks[i]])} />
      <Check label={k.bleed} hint={k.bleedHint} checked={o.kdpBleed} onChange={(v) => set('kdpBleed', v)} />
    </>
  );
}

/** A coloring book interior from drawings: the book's format and how the drawings are laid out. The result is checked by the engine as goals.kdp. */
export function ColoringPanel({ s, o, set }: { s: Strings; o: Options; set: Set }) {
  const c = s.coloring;
  return (
    <div class="security kdp">
      <div class="field-group">
        <KdpFormat s={s} o={o} set={set} />
        <Check label={c.singleSided} hint={c.singleSidedHint} checked={o.coloringSingleSided} onChange={(v) => set('coloringSingleSided', v)} />
        <Check label={c.pad} hint={c.padHint} checked={o.coloringPad} onChange={(v) => set('coloringPad', v)} />
      </div>
      <p class="hint">{c.tip}</p>
      <p class="hint">{c.how} <a href={c.guideHref}>{c.guide}</a></p>
    </div>
  );
}
