import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Strings } from './i18n';
import type { Preview } from './thumbs';
import type { Anchor, Options, PagesChoice } from './tools';

/** Same limits as the engine: 36 pt margins for corners, width between these bounds. */
const MARGIN = 36;
export const MIN_SIGN_WIDTH = 40;
export const MAX_SIGN_WIDTH = 400;

type Box = { x: number; y: number; width: number; height: number };

/** The page the preview shows: the first page the signature goes on. */
export function previewPage(pages: PagesChoice, pageCount: number): number {
  if (pages.mode === 'last') return pageCount;
  if (pages.mode !== 'custom') return 1;
  const first = pages.custom.trim().match(/^(last(?:-(\d+))?|\d+)/);
  if (!first) return 1;
  const n = first[1]!.startsWith('last') ? pageCount - Number(first[2] ?? 0) : Number(first[1]);
  return Math.min(Math.max(1, n), pageCount);
}

/** Where the engine would put the signature, in points from the bottom-left of the visible page (core's position()). */
export function signatureBox(o: Pick<Options, 'signAnchor' | 'signWidth' | 'signAt'>, page: { width: number; height: number }, aspect: number): Box {
  const exact = !!o.signAt;
  const width = Math.min(o.signWidth, page.width - 2 * (exact ? 0 : MARGIN));
  const height = width * aspect;
  if (o.signAt) return { ...o.signAt, width, height };
  const W = page.width, H = page.height, m = MARGIN;
  const at: Record<Anchor, [number, number]> = {
    'top-left': [m, H - m - height],
    'top-right': [W - m - width, H - m - height],
    'top-center': [(W - width) / 2, H - m - height],
    'bottom-left': [m, m],
    'bottom-center': [(W - width) / 2, m],
    'bottom-right': [W - m - width, m],
    center: [(W - width) / 2, (H - height) / 2],
  };
  const [x, y] = at[o.signAnchor];
  return { x, y, width, height };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
const round = (v: number) => Math.round(v * 10) / 10;

/**
 * The page the signature goes on, with the signature on top: drag it to the exact spot, drag its
 * corner to resize it. Arrow keys move it, + and − resize it. The spot is stored in points, as the
 * recipe and the engine use it.
 */
export function SignPlacer({ s, preview, pageCount, signature, o, set }: {
  s: Strings;
  preview: Preview;
  pageCount: number;
  signature: Uint8Array | null;
  o: Options;
  set: <K extends keyof Options>(key: K, value: Options[K]) => void;
}) {
  const p = s.place;
  const n = previewPage(o.signPages, pageCount);
  const [page, setPage] = useState<{ n: number; url: string; width: number; height: number } | null>(null);
  const [aspect, setAspect] = useState(1 / 3);
  const frame = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(0); // the page's width on screen, in CSS pixels
  const sigUrl = useMemo(() => (signature ? URL.createObjectURL(new Blob([signature as BlobPart], { type: 'image/png' })) : null), [signature]);
  useEffect(() => () => { if (sigUrl) URL.revokeObjectURL(sigUrl); }, [sigUrl]);

  useEffect(() => {
    if (!sigUrl) return setAspect(1 / 3);
    const img = new Image();
    img.onload = () => { if (img.naturalWidth) setAspect(img.naturalHeight / img.naturalWidth); };
    img.src = sigUrl;
  }, [sigUrl]);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const g = await preview.geometry(n);
        const url = await preview.page(n, 520);
        if (live) setPage({ n, url, width: g.width, height: g.height });
      } catch { /* the preview is optional: anchors still work */ }
    })();
    return () => { live = false; };
  }, [preview, n]);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => setShown(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [page]);

  if (!page) return null;
  const box = signatureBox(o, page, aspect);
  const scale = shown ? shown / page.width : 0; // CSS pixels per point

  /** Stores a new box, kept inside the page. */
  function place(next: Box) {
    const width = clamp(next.width, MIN_SIGN_WIDTH, Math.min(MAX_SIGN_WIDTH, page!.width));
    const height = width * aspect;
    set('signWidth', Math.round(width));
    set('signAt', { x: round(clamp(next.x, 0, page!.width - width)), y: round(clamp(next.y, 0, page!.height - height)) });
  }

  /** Follows a pointer from where it went down; `apply` gets the movement in points. */
  function follow(e: PointerEvent, apply: (dx: number, dy: number) => void) {
    if (!scale) return;
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture?.(e.pointerId);
    const x0 = e.clientX, y0 = e.clientY;
    const move = (ev: PointerEvent) => apply((ev.clientX - x0) / scale, -(ev.clientY - y0) / scale);
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }

  const start = box;
  const mm = (pt: number) => Math.round((pt * 25.4) / 72);
  const where = p.where(mm(box.x), mm(page.height - box.y - box.height), mm(box.width));

  return (
    <div class="field sign-place">
      <span class="field-label" id="sign-place-label">{p.title(page.n)}</span>
      <div class="sign-page" ref={frame} style={{ aspectRatio: `${page.width} / ${page.height}` }}>
        <img src={page.url} alt="" draggable={false} />
        {scale > 0 && (
          <div
            class="sign-box"
            role="slider"
            tabIndex={0}
            aria-labelledby="sign-place-label"
            aria-describedby="sign-place-hint"
            aria-valuetext={where}
            aria-valuenow={Math.round(box.x)}
            aria-valuemin={0}
            aria-valuemax={Math.round(page.width - box.width)}
            style={{ left: `${box.x * scale}px`, top: `${(page.height - box.y - box.height) * scale}px`, width: `${box.width * scale}px`, height: `${box.height * scale}px` }}
            onPointerDown={(e) => {
              const from = { ...start };
              follow(e as unknown as PointerEvent, (dx, dy) => place({ ...from, x: from.x + dx, y: from.y + dy }));
            }}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 20 : 2;
              const moves: Record<string, [number, number, number]> = {
                ArrowLeft: [-step, 0, 0], ArrowRight: [step, 0, 0], ArrowUp: [0, step, 0], ArrowDown: [0, -step, 0],
                '+': [0, 0, 10], '=': [0, 0, 10], '-': [0, 0, -10], '_': [0, 0, -10],
              };
              const m = moves[e.key];
              if (!m) return;
              e.preventDefault();
              const width = box.width + m[2];
              // Resizing keeps the top-left corner in place.
              place({ x: box.x + m[0], y: box.y + m[1] + (box.height - width * aspect), width, height: 0 });
            }}
          >
            {sigUrl ? <img src={sigUrl} alt="" draggable={false} /> : <span class="sign-box-empty">{p.yourSignature}</span>}
            <span
              class="sign-handle"
              aria-hidden="true"
              onPointerDown={(e) => {
                const from = { ...start };
                const top = from.y + from.height;
                follow(e as unknown as PointerEvent, (dx) => {
                  const width = clamp(from.width + dx, MIN_SIGN_WIDTH, MAX_SIGN_WIDTH);
                  place({ x: from.x, y: top - width * aspect, width, height: 0 });
                });
              }}
            />
          </div>
        )}
      </div>
      <p class="hint" id="sign-place-hint">{p.hint}{o.signPages.mode !== 'last' && o.signPages.mode !== 'first' ? ` ${p.samePlace}` : ''}</p>
      <p class="hint" aria-live="polite">{where}</p>
    </div>
  );
}
