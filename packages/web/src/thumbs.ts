// Page previews drawn with pdf.js, entirely in the browser. Only used for looking at pages:
// every change to a document goes through the Hilvana engine in the worker.
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

const assets = (dir: string) => new URL(`pdfjs/${dir}/`, document.baseURI).href;

/** A page's size in points and conversions between view and PDF coordinates (view: scale 1, y down). */
export interface PageGeometry {
  width: number;
  height: number;
  toPdf(x: number, y: number): [number, number];
  toView(x: number, y: number): [number, number];
}

/** A page drawn for OCR: RGBA pixels and the matrix from pixels (y down) to the page (PDF points). */
export interface Raster {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  toPage: [number, number, number, number, number, number];
  dpi: number;
}

export interface Preview {
  pageCount: number;
  geometry(n: number): Promise<PageGeometry>;
  /** Characters a reader would extract from the page (spaces excluded). */
  textLength(n: number): Promise<number>;
  /** The page drawn at up to `dpi`, never wider or taller than `maxSide` pixels. */
  raster(n: number, dpi?: number, maxSide?: number): Promise<Raster>;
  /** The page as a JPEG or PNG file at `dpi` (up to `maxSide` pixels a side), on a white background, with no metadata. */
  /** `dpi`: the resolution used, lower than asked when the page hit `maxSide`. */
  image(n: number, dpi: number, type: 'image/jpeg' | 'image/png', maxSide?: number): Promise<{ bytes: Uint8Array; width: number; height: number; dpi: number }>;
  /** Object URL of a PNG of the page, at roughly `width` CSS pixels. */
  page(n: number, width: number): Promise<string>;
  destroy(): void;
}

// One page at a time keeps memory flat on phones, even with long documents.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task);
  queue = next.catch(() => undefined);
  return next;
}

export async function openPreview(bytes: Uint8Array): Promise<Preview> {
  const task = getDocument({
    data: bytes,
    cMapUrl: assets('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: assets('standard_fonts'),
    wasmUrl: assets('wasm'),
    iccUrl: assets('iccs'),
    enableXfa: false,
  });
  const doc: PDFDocumentProxy = await task.promise;
  const urls = new Map<string, Promise<string>>();
  return {
    pageCount: doc.numPages,
    async textLength(n) {
      const items = (await (await doc.getPage(n)).getTextContent()).items as { str?: string }[];
      return items.reduce((s, it) => s + (it.str ?? '').replace(/\s/g, '').length, 0);
    },
    raster(n, dpi = 200, maxSide = 2400) {
      return serial(async () => {
        const page = await doc.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(dpi / 72, maxSide / Math.max(base.width, base.height));
        const vp = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, viewport: vp }).promise;
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        page.cleanup();
        const [e, f] = vp.convertToPdfPoint(0, 0) as [number, number];
        const [ax, ay] = vp.convertToPdfPoint(1, 0) as [number, number];
        const [cx, cy] = vp.convertToPdfPoint(0, 1) as [number, number];
        canvas.width = canvas.height = 0; // free the memory now, phones are tight
        return { data: img.data, width: img.width, height: img.height, toPage: [ax - e, ay - f, cx - e, cy - f, e, f], dpi: scale * 72 };
      });
    },
    image(n, dpi, type, maxSide = 6000) {
      return serial(async () => {
        const page = await doc.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(dpi / 72, maxSide / Math.max(base.width, base.height));
        const vp = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#fff'; // JPEG has no transparency, and a PNG page should look like paper too
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, viewport: vp }).promise;
        page.cleanup();
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
        const out = { width: canvas.width, height: canvas.height };
        canvas.width = canvas.height = 0; // free the memory now, phones are tight
        if (!blob) throw new Error('The browser could not encode the image.');
        // The resolution actually used: lower than asked when the page hit the size limit.
        return { bytes: new Uint8Array(await blob.arrayBuffer()), ...out, dpi: Math.round(scale * 72) };
      });
    },
    async geometry(n) {
      const vp = (await doc.getPage(n)).getViewport({ scale: 1 });
      return {
        width: vp.width,
        height: vp.height,
        toPdf: (x, y) => vp.convertToPdfPoint(x, y) as [number, number],
        toView: (x, y) => vp.convertToViewportPoint(x, y) as [number, number],
      };
    },
    page(n, width) {
      const key = `${n}@${width}`;
      let url = urls.get(key);
      if (!url) {
        url = serial(async () => {
          const page = await doc.getPage(n);
          const base = page.getViewport({ scale: 1 });
          const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
          // A huge page (or a zero-size one) must not allocate a giant canvas for a thumbnail.
          const scale = Math.min((width * dpr) / Math.max(base.width, 1), 800 / Math.max(base.width, base.height, 1));
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.ceil(viewport.width));
          canvas.height = Math.max(1, Math.ceil(viewport.height));
          const task = page.render({ canvas, viewport });
          // A single enormous image can keep the worker busy indefinitely. Stop and let the page show
          // a plain sheet instead, so arranging and saving are not stuck on the preview (HIL-03).
          let timer: ReturnType<typeof setTimeout> | undefined;
          const rendered = task.promise;
          rendered.catch(() => undefined); // cancel() rejects this promise
          const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              try { task.cancel(); } catch { /* already finished */ }
              reject(new Error('preview-timeout'));
            }, 5000);
          });
          try {
            await Promise.race([rendered, timeout]);
          } finally {
            clearTimeout(timer);
          }
          const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png'));
          page.cleanup();
          return URL.createObjectURL(blob);
        });
        urls.set(key, url);
      }
      return url;
    },
    destroy() {
      for (const u of urls.values()) void u.then((x) => URL.revokeObjectURL(x), () => undefined);
      urls.clear();
      // Let a page that is drawing finish first, so pdf.js does not report a cancelled render.
      void queue.then(() => task.destroy()).catch(() => undefined);
    },
  };
}
