import { useEffect, useRef, useState } from 'preact/hooks';
import type { Strings } from './i18n';
import type { Preview } from './thumbs';
import type { Anchor, Options, PagesChoice } from './tools';
import { Check } from './security';

type Set = <K extends keyof Options>(key: K, value: Options[K]) => void;

let uid = 0;
const useId = () => useRef(`f${++uid}`).current;

function Field({ label, hint, children, id }: { label: string; hint?: preact.ComponentChildren; children: preact.ComponentChildren; id: string }) {
  return (
    <div class="field">
      <label for={id}>{label}</label>
      {children}
      {hint && <p class="hint" id={`${id}-hint`}>{hint}</p>}
    </div>
  );
}

export function Select<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const id = useId();
  return (
    <Field label={label} id={id}>
      <select id={id} value={String(value)} onChange={(e) => {
        const raw = e.currentTarget.value;
        const match = options.find(([v]) => String(v) === raw);
        if (match) onChange(match[0]);
      }}>
        {options.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}
      </select>
    </Field>
  );
}

function Text({ label, value, hint, onChange, placeholder }: { label: string; value: string; hint?: preact.ComponentChildren; onChange: (v: string) => void; placeholder?: string }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} id={id}>
      <input id={id} type="text" value={value} placeholder={placeholder} aria-describedby={hint ? `${id}-hint` : undefined} onInput={(e) => onChange(e.currentTarget.value)} />
    </Field>
  );
}

export function Range({ label, value, min, max, step, format, onChange }: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <Field label={`${label}: ${format(value)}`} id={id}>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onInput={(e) => onChange(Number(e.currentTarget.value))} />
    </Field>
  );
}

function PagesHint({ s }: { s: Strings }) {
  return <>{s.pagesHintLabel} {s.pagesHint.map((h, i) => <span key={h}>{i > 0 && ', '}<code>{h}</code></span>)}</>;
}

function PagesField({ s, value, onChange }: { s: Strings; value: PagesChoice; onChange: (v: PagesChoice) => void }) {
  const f = s.fields;
  return (
    <div class="field-group">
      <Select<PagesChoice['mode']> label={f.pages} value={value.mode} onChange={(mode) => onChange({ ...value, mode })}
        options={[['all', f.allPages], ['first', f.firstPage], ['last', f.lastPage], ['custom', f.custom]]} />
      {value.mode === 'custom' && <Text label={f.custom} value={value.custom} placeholder="1-3,5" hint={<PagesHint s={s} />} onChange={(custom) => onChange({ ...value, custom })} />}
    </div>
  );
}

function AnchorField({ s, value, onChange, allowCenter }: { s: Strings; value: Anchor; onChange: (v: Anchor) => void; allowCenter?: boolean }) {
  const anchors = (Object.keys(s.anchors) as Anchor[]).filter((a) => allowCenter || a !== 'center');
  return <Select<Anchor> label={s.fields.position} value={value} options={anchors.map((a) => [a, s.anchors[a]])} onChange={onChange} />;
}

/** Page thumbnails for arranging (remove, reorder) or choosing pages to rotate. */
export function PageGrid({ s, preview, mode, o, set }: { s: Strings; preview: Preview; mode: 'arrange' | 'rotate'; o: Options; set: Set }) {
  const total = preview.pageCount;
  const all = Array.from({ length: total }, (_, i) => i + 1);
  const [order, setOrder] = useState<number[]>(o.pagesOrder ? [...o.pagesOrder, ...all.filter((p) => !o.pagesOrder!.includes(p))] : all);
  const kept = o.pagesOrder ?? all;
  const removed = new globalThis.Set(order.filter((p) => !kept.includes(p)));
  const [dragging, setDragging] = useState<number | null>(null);
  // After a move with a button, the focus stays on the page just moved: on the same button, or on the
  // other one when it reached the end (a disabled button would drop the focus to the page body).
  const [refocus, setRefocus] = useState<{ page: number; dir: 'left' | 'right' } | null>(null);
  const [moved, setMoved] = useState('');
  const gridRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (!refocus) return;
    const at = (dir: string) => gridRef.current?.querySelector<HTMLButtonElement>(`[data-page="${refocus.page}"][data-move="${dir}"]`);
    const same = at(refocus.dir);
    (same && !same.disabled ? same : at(refocus.dir === 'left' ? 'right' : 'left') ?? same)?.focus();
    setRefocus(null);
  }, [refocus]);

  const commit = (nextOrder: number[], nextRemoved: globalThis.Set<number>) => {
    setOrder(nextOrder);
    const keep = nextOrder.filter((p) => !nextRemoved.has(p));
    set('pagesOrder', keep.length === total && keep.every((p, i) => p === i + 1) ? null : keep);
  };
  const move = (page: number, to: number) => {
    const next = order.filter((p) => p !== page);
    next.splice(Math.max(0, Math.min(to, next.length)), 0, page);
    commit(next, removed);
    setMoved(s.grid.moved(page, next.indexOf(page) + 1, next.length));
  };
  const moveWithButton = (page: number, to: number, dir: 'left' | 'right') => {
    move(page, to);
    setRefocus({ page, dir });
  };

  return (
    <div class="grid-wrap">
      <div class="grid-head">
        <p class="hint">{mode === 'arrange' ? s.grid.help : s.grid.rotateHelp}</p>
        {mode === 'arrange' && <p class="grid-summary" aria-live="polite">{s.grid.summary(total - removed.size, total)}</p>}
        {mode === 'arrange' && total === 1 && <p class="hint">{s.grid.onlyOne}</p>}
        {mode === 'arrange' && <p class="visually-hidden" aria-live="polite">{moved}</p>}
        {((mode === 'arrange' && o.pagesOrder) || (mode === 'rotate' && o.rotatePages.length > 0)) && (
          <button type="button" class="btn btn-quiet btn-small" onClick={() => {
            if (mode === 'arrange') { setOrder(all); set('pagesOrder', null); } else set('rotatePages', []);
          }}>{s.grid.restore}</button>
        )}
      </div>
      <ol class="grid" ref={gridRef}>
        {order.map((page, i) => {
          const isRemoved = mode === 'arrange' && removed.has(page);
          const isChosen = mode === 'rotate' && o.rotatePages.includes(page);
          const rotated = mode === 'rotate' && (isChosen || o.rotatePages.length === 0);
          return (
            <li
              key={page}
              class={`page ${isRemoved ? 'is-removed' : ''} ${isChosen ? 'is-chosen' : ''} ${dragging === page ? 'is-dragging' : ''}`}
              draggable={mode === 'arrange'}
              onDragStart={(e) => { setDragging(page); e.dataTransfer?.setData('text/plain', String(page)); }}
              onDragEnd={() => setDragging(null)}
              onDragOver={(e) => { if (dragging !== null) e.preventDefault(); }}
              onDrop={(e) => { e.preventDefault(); if (dragging !== null && dragging !== page) move(dragging, order.indexOf(page)); setDragging(null); }}
            >
              <button
                type="button"
                class="page-toggle"
                aria-pressed={mode === 'arrange' ? isRemoved : isChosen}
                aria-label={`${s.grid.page(page)}${isRemoved ? `, ${s.grid.removed}` : ''}${isChosen ? `, ${s.grid.selected}` : ''}`}
                onClick={() => {
                  if (mode === 'arrange') {
                    const next = new globalThis.Set(removed);
                    if (next.has(page)) next.delete(page); else next.add(page);
                    if (next.size === total) return; // a document needs at least one page
                    commit(order, next);
                  } else {
                    set('rotatePages', isChosen ? o.rotatePages.filter((p) => p !== page) : [...o.rotatePages, page]);
                  }
                }}
              >
                <PageImage preview={preview} page={page} turn={rotated ? o.angle : 0} fallbackLabel={s.grid.noPreview} />
                {isRemoved && <span class="page-flag">{s.grid.removed}</span>}
              </button>
              <span class="page-foot">
                {mode === 'arrange' && <button type="button" class="icon-btn icon-btn-small" disabled={i === 0} aria-label={s.grid.moveLeft(page)} data-page={page} data-move="left" onClick={() => moveWithButton(page, i - 1, 'left')}>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 3 5.5 8l5 5z" /></svg>
                </button>}
                <span class="page-num">{page}</span>
                {mode === 'arrange' && <button type="button" class="icon-btn icon-btn-small" disabled={i === order.length - 1} aria-label={s.grid.moveRight(page)} data-page={page} data-move="right" onClick={() => moveWithButton(page, i + 1, 'right')}>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3 10.5 8l-5 5z" /></svg>
                </button>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function PageImage({ preview, page, turn, fallbackLabel }: { preview: Preview; page: number; turn: number; fallbackLabel?: string }) {
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let live = true;
    const el = ref.current;
    if (!el) return;
    // Only draw pages as they scroll into view.
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        preview.page(page, 132).then((u) => { if (live) setUrl(u); }, () => { if (live) setFailed(true); });
      }
    }, { rootMargin: '200px' });
    io.observe(el);
    return () => { live = false; io.disconnect(); };
  }, [preview, page]);
  return (
    <span ref={ref} class={`page-img ${turn % 180 ? 'is-quarter' : ''}`} style={turn ? `--turn:${turn}deg` : undefined}>
      {url ? <img src={url} alt="" /> : failed ? <span class="page-fallback"><span class="visually-hidden">{fallbackLabel}</span></span> : null}
    </span>
  );
}

/** Draw a signature, or pick an image. Produces a transparent PNG trimmed to the ink. */
export function SignaturePad({ s, onChange }: { s: Strings; onChange: (png: Uint8Array | null) => void }) {
  const [mode, setMode] = useState<'draw' | 'upload'>('draw');
  const [uploaded, setUploaded] = useState<string>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const dirty = useRef(false);

  useEffect(() => {
    const c = canvas.current;
    if (!c || mode !== 'draw') return;
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 3);
    const rect = c.getBoundingClientRect();
    c.width = Math.round(rect.width * dpr);
    c.height = Math.round(rect.height * dpr);
    const ctx = c.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1c2f6b';
  }, [mode]);

  const point = (e: PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const exportPng = () => {
    const c = canvas.current!;
    const ctx = c.getContext('2d')!;
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]! > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return onChange(null);
    const pad = 6;
    const out = document.createElement('canvas');
    out.width = x1 - x0 + 1 + pad * 2;
    out.height = y1 - y0 + 1 + pad * 2;
    out.getContext('2d')!.drawImage(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1, pad, pad, x1 - x0 + 1, y1 - y0 + 1);
    out.toBlob((b) => b && b.arrayBuffer().then((buf) => onChange(new Uint8Array(buf))), 'image/png');
  };

  return (
    <div class="field signature">
      <div class="segmented" role="group" aria-label={s.signature.chosen}>
        <button type="button" aria-pressed={mode === 'draw'} onClick={() => { setMode('draw'); setUploaded(undefined); onChange(null); }}>{s.signature.draw}</button>
        <button type="button" aria-pressed={mode === 'upload'} onClick={() => { setMode('upload'); onChange(null); }}>{s.signature.upload}</button>
      </div>
      {mode === 'draw' ? (
        <>
          <canvas
            ref={canvas}
            class="signature-pad"
            role="img"
            aria-label={s.signature.canvas}
            onPointerDown={(e) => {
              const [x, y] = point(e);
              const ctx = canvas.current!.getContext('2d')!;
              canvas.current!.setPointerCapture(e.pointerId);
              drawing.current = true;
              ctx.beginPath();
              ctx.moveTo(x, y);
              ctx.lineTo(x + 0.1, y + 0.1);
              ctx.stroke();
            }}
            onPointerMove={(e) => {
              if (!drawing.current) return;
              const [x, y] = point(e);
              const ctx = canvas.current!.getContext('2d')!;
              ctx.lineTo(x, y);
              ctx.stroke();
              dirty.current = true;
            }}
            onPointerUp={() => { if (drawing.current) { drawing.current = false; exportPng(); } }}
          />
          <div class="signature-foot">
            <p class="hint">{s.signature.hint}</p>
            <button type="button" class="btn btn-quiet btn-small" onClick={() => {
              const c = canvas.current!;
              c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
              dirty.current = false;
              onChange(null);
            }}>{s.signature.clear}</button>
          </div>
        </>
      ) : (
        <div class="signature-upload">
          <input type="file" accept="image/png,image/jpeg" aria-label={s.signature.upload} onChange={async (e) => {
            const f = e.currentTarget.files?.[0];
            if (!f) return;
            const bytes = new Uint8Array(await f.arrayBuffer());
            if (uploaded) URL.revokeObjectURL(uploaded);
            setUploaded(URL.createObjectURL(f));
            onChange(bytes);
          }} />
          {uploaded && <img class="signature-preview" src={uploaded} alt={s.signature.chosen} />}
        </div>
      )}
    </div>
  );
}

export function ToolOptions({ s, tool, o, set }: { s: Strings; tool: string; o: Options; set: Set }) {
  const f = s.fields;
  switch (tool) {
    case 'rotate':
      return <Select<90 | 180 | 270> label={f.angle} value={o.angle} onChange={(v) => set('angle', v)} options={[[90, s.angles[90]], [180, s.angles[180]], [270, s.angles[270]]]} />;
    case 'split':
      return (
        <div class="field-group">
          <Select<'each' | 'ranges'> label={f.splitMode} value={o.splitMode} onChange={(v) => set('splitMode', v)} options={[['each', s.split.each], ['ranges', s.split.ranges]]} />
          {o.splitMode === 'ranges' && <Text label={f.ranges} value={o.ranges} placeholder="1-3; 4-last" hint={f.rangesHint} onChange={(v) => set('ranges', v)} />}
        </div>
      );
    case 'ocr':
      return (
        <div class="field-group">
          <Select<Options['ocrLanguage']> label={s.ocr.language} value={o.ocrLanguage} onChange={(v) => set('ocrLanguage', v)} options={[['spa', s.ocr.spa], ['eng', s.ocr.eng]]} />
          <p class="hint">{s.ocr.hint}</p>
        </div>
      );
    case 'images':
      return <Select<Options['pageSize']> label={f.pageSize} value={o.pageSize} onChange={(v) => set('pageSize', v)} options={[['image', s.pageSizes.image], ['a4', s.pageSizes.a4], ['letter', s.pageSizes.letter]]} />;
    case 'sign':
      return (
        <div class="field-group">
          <PagesField s={s} value={o.signPages} onChange={(v) => set('signPages', v)} />
          {/* Dragging the signature on the preview gives an exact spot; picking a corner goes back to it. */}
          <Select<Anchor | 'exact'> label={f.position} value={o.signAt ? 'exact' : o.signAnchor}
            options={[...(o.signAt ? [['exact', s.place.exact] as [Anchor | 'exact', string]] : []), ...(Object.keys(s.anchors) as Anchor[]).map((a) => [a, s.anchors[a]] as [Anchor | 'exact', string])]}
            onChange={(v) => { if (v !== 'exact') { set('signAnchor', v); set('signAt', null); } }} />
          <Range label={f.width} value={o.signWidth} min={40} max={400} step={10} format={(v) => `${v} pt`} onChange={(v) => set('signWidth', v)} />
        </div>
      );
    case 'stamp':
      return (
        <div class="field-group">
          <Text label={f.text} value={o.stampText} hint={s.stampHint} onChange={(v) => set('stampText', v)} />
          <PagesField s={s} value={o.stampPages} onChange={(v) => set('stampPages', v)} />
          <AnchorField s={s} value={o.stampAnchor} onChange={(v) => set('stampAnchor', v)} allowCenter />
          <Range label={f.size} value={o.stampSize} min={7} max={36} step={1} format={(v) => `${v} pt`} onChange={(v) => set('stampSize', v)} />
        </div>
      );
    case 'number':
      return (
        <div class="field-group">
          <Text label={f.format} value={o.numberFormat} hint={s.numberHint} onChange={(v) => set('numberFormat', v)} />
          <AnchorField s={s} value={o.numberAnchor} onChange={(v) => set('numberAnchor', v)} />
        </div>
      );
    case 'watermark':
      return (
        <div class="field-group">
          <Text label={f.text} value={o.watermarkText} onChange={(v) => set('watermarkText', v)} />
          <Range label={f.opacity} value={o.watermarkOpacity} min={0.05} max={0.6} step={0.05} format={(v) => `${Math.round(v * 100)} %`} onChange={(v) => set('watermarkOpacity', v)} />
        </div>
      );
    case 'toimages':
      return (
        <div class="field-group">
          <Select<Options['imgFormat']> label={s.toimages.format} value={o.imgFormat} onChange={(v) => set('imgFormat', v)} options={[['jpg', s.toimages.jpg], ['png', s.toimages.png]]} />
          <Select<Options['imgDpi']> label={s.toimages.dpi} value={o.imgDpi} onChange={(v) => set('imgDpi', v)} options={[[72, s.toimages.dpi72], [150, s.toimages.dpi150], [300, s.toimages.dpi300]]} />
          <PagesField s={s} value={o.imgPages} onChange={(v) => set('imgPages', v)} />
          <p class="hint">{s.toimages.hint}</p>
        </div>
      );
    case 'toword':
      return (
        <div class="field-group">
          <PagesField s={s} value={o.wordPages} onChange={(v) => set('wordPages', v)} />
          <p class="hint">{s.toword.hint}</p>
        </div>
      );
    case 'toexcel':
      return (
        <div class="field-group">
          <PagesField s={s} value={o.excelPages} onChange={(v) => set('excelPages', v)} />
          <Select<Options['excelSheets']> label={s.toexcel.sheets} value={o.excelSheets} onChange={(v) => set('excelSheets', v)} options={[['page', s.toexcel.perPage], ['single', s.toexcel.single]]} />
          <Check label={s.toexcel.text} checked={o.excelText} onChange={(v) => set('excelText', v)} />
          <Select<Options['excelDecimal']> label={s.toexcel.decimal} value={o.excelDecimal} onChange={(v) => set('excelDecimal', v)} options={[['auto', s.toexcel.decimalAuto], [',', s.toexcel.decimalComma], ['.', s.toexcel.decimalDot]]} />
          <p class="hint">{s.toexcel.hint}</p>
        </div>
      );
    case 'extract':
      return (
        <div class="field-group">
          <PagesField s={s} value={o.extractPages} onChange={(v) => set('extractPages', v)} />
          <p class="hint">{s.extract.hint}</p>
        </div>
      );
    case 'crop': {
      const c = s.crop;
      const mm = (v: number) => `${v} mm`;
      return (
        <div class="field-group">
          <Select<Options['cropMode']> label={c.mode} value={o.cropMode} onChange={(v) => set('cropMode', v)} options={[['auto', c.auto], ['margins', c.margins]]} />
          {o.cropMode === 'margins' && (<>
            <Range label={c.top} value={o.cropTop} min={0} max={60} step={1} format={mm} onChange={(v) => set('cropTop', v)} />
            <Range label={c.right} value={o.cropRight} min={0} max={60} step={1} format={mm} onChange={(v) => set('cropRight', v)} />
            <Range label={c.bottom} value={o.cropBottom} min={0} max={60} step={1} format={mm} onChange={(v) => set('cropBottom', v)} />
            <Range label={c.left} value={o.cropLeft} min={0} max={60} step={1} format={mm} onChange={(v) => set('cropLeft', v)} />
          </>)}
          <PagesField s={s} value={o.cropPages} onChange={(v) => set('cropPages', v)} />
          <p class="hint">{c.hint}</p>
        </div>
      );
    }
    case 'flatten':
      return (
        <div class="field-group">
          <Check label={s.flatten.forms} checked={o.flattenForms} onChange={(v) => set('flattenForms', v)} />
          <Check label={s.flatten.annotations} checked={o.flattenAnnotations} onChange={(v) => set('flattenAnnotations', v)} />
          <p class="hint">{s.flatten.hint}</p>
        </div>
      );
    case 'sanitize':
      return (
        <div class="field-group">
          <Check label={s.sanitize.javascript} checked={o.sanitizeJs} onChange={(v) => set('sanitizeJs', v)} />
          <Check label={s.sanitize.attachments} checked={o.sanitizeFiles} onChange={(v) => set('sanitizeFiles', v)} />
          <Check label={s.sanitize.links} checked={o.sanitizeLinks} onChange={(v) => set('sanitizeLinks', v)} />
          <p class="hint">{s.sanitize.hint}</p>
        </div>
      );
    // The compress tool's options live in CompressPanel, next to the size each level would give.
    default:
      return null;
  }
}
