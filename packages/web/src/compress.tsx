import { useEffect, useState } from 'preact/hooks';
import type { Lang } from '@hilvana/recipes';
import type { CompressionEstimate } from '@hilvana/core';
import type { Engine } from './engine';
import type { Strings } from './i18n';
import { Range, Select } from './options';
import type { Options } from './tools';
import { formatSize } from './ui';

type Set = <K extends keyof Options>(key: K, value: Options[K]) => void;
type Level = Exclude<Options['level'], 'target'>;

const MB = 1024 * 1024;

/**
 * The compression level, with the size each level would give the file next to its name.
 * The sizes are worked out in the browser's own worker, from the same code that compresses,
 * so choosing a level no longer means compressing once just to see what it gives.
 */
export function CompressPanel({ s, lang, engine, docId, o, set }: {
  s: Strings;
  lang: Lang;
  engine: Engine;
  docId: string;
  o: Options;
  set: Set;
}) {
  const e = s.estimate;
  const [estimate, setEstimate] = useState<CompressionEstimate | null>(null);
  const [state, setState] = useState<'checking' | 'done' | 'failed'>('checking');

  useEffect(() => {
    let live = true;
    setState('checking');
    setEstimate(null);
    engine.estimate(docId, lang)
      .then((r) => { if (live) { setEstimate(r); setState('done'); } }, () => { if (live) setState('failed'); });
    return () => { live = false; };
  }, [docId]);

  const label = (level: Level) => {
    const name = s.levels[level];
    if (!estimate) return name;
    const size = estimate.levels[level];
    const saved = Math.round((1 - size / estimate.before) * 100);
    return saved < 1 ? e.same(name) : e.option(name, formatSize(size), saved);
  };
  const levels: Level[] = ['balanced', 'strong', 'max', 'lossless'];
  const smallest = estimate ? Math.min(...levels.map((l) => estimate.levels[l])) : undefined;
  const unreachable = o.level === 'target' && smallest !== undefined && o.targetMB * MB < smallest;

  return (
    <div class="field-group">
      <Select<Options['level']> label={s.fields.level} value={o.level} onChange={(v) => set('level', v)}
        options={[...levels.map((l): [Options['level'], string] => [l, label(l)]), ['target', s.levels.target]]} />
      {o.level === 'target' && <Range label={s.fields.target} value={o.targetMB} min={0.5} max={20} step={0.5} format={(v) => `${v} MB`} onChange={(v) => set('targetMB', v)} />}
      <p class="hint" role="status">
        {state === 'checking' ? e.checking
          : state === 'failed' ? e.failed
          : estimate && (
            <>
              {e.before(formatSize(estimate.before))}{' '}
              {estimate.images.eligible === 0 ? e.noImages : estimate.exact ? e.exact : e.sampled}
              {unreachable && <>{' '}{e.unreachable(formatSize(smallest!))}</>}
            </>
          )}
      </p>
    </div>
  );
}
