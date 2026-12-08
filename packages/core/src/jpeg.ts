// JPEG encoding for compression. MozJPEG (WebAssembly, @jsquash/jpeg, Apache-2.0 with IJG/BSD
// code) writes files about a third the size of jpeg-js at the same quality setting: optimized
// Huffman tables, progressive scans, tuned quantization and 4:2:0 chroma. jpeg-js stays as the
// fallback when WebAssembly cannot load. Both run on this device; nothing is sent anywhere.
import jpeg from 'jpeg-js';

export interface EncodedJpeg {
  data: Uint8Array;
  /** 1 for a grayscale JPEG, 3 for color. */
  components: 1 | 3;
  encoder: 'mozjpeg' | 'jpeg-js';
}

type MozEncode = (image: { data: Uint8ClampedArray; width: number; height: number }, options: Record<string, unknown>) => Promise<ArrayBuffer>;

let moz: Promise<MozEncode | null> | undefined;
let forceFallback = false;

/** Tests and benchmarks can compare encoders. */
export function useJpegJs(on: boolean) { forceFallback = on; }

const isNode = typeof process === 'object' && typeof process.versions === 'object' && !!process.versions.node;

async function loadMoz(): Promise<MozEncode | null> {
  try {
    const mod = await import('@jsquash/jpeg/encode.js');
    if (isNode) {
      // In Node the Emscripten loader would fetch the .wasm over the network; read it from disk instead.
      const [{ readFile }, { createRequire }] = await Promise.all([import('node:fs/promises'), import('node:module')]);
      // A bundled server (the Claude plugin) ships its files in one folder, HILVANA_ASSETS.
      const assets = process.env.HILVANA_ASSETS;
      const wasmPath = assets ? `${assets}/jsquash/mozjpeg_enc.wasm` : createRequire(import.meta.url).resolve('@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm');
      await mod.init(await WebAssembly.compile(await readFile(wasmPath)));
    }
    return mod.default as unknown as MozEncode;
  } catch {
    return null;
  }
}

/**
 * Encodes 8-bit samples (1 channel gray or 3 channels RGB) as JPEG at `quality` (1–100).
 * Gray stays gray with MozJPEG; jpeg-js can only write color, so its gray images come back with 3 components.
 */
export async function encodeJpegBest(px: Uint8Array, width: number, height: number, channels: 1 | 3, quality: number): Promise<EncodedJpeg> {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, n = width * height; i < n; i++) {
    const o = i * 4;
    if (channels === 1) { const g = px[i]!; rgba[o] = g; rgba[o + 1] = g; rgba[o + 2] = g; }
    else { rgba[o] = px[i * 3]!; rgba[o + 1] = px[i * 3 + 1]!; rgba[o + 2] = px[i * 3 + 2]!; }
    rgba[o + 3] = 255;
  }
  if (!forceFallback) {
    moz ??= loadMoz();
    const encode = await moz;
    if (encode) {
      try {
        const out = await encode({ data: rgba, width, height }, {
          quality,
          // 1 = grayscale, 3 = YCbCr (MozJpegColorSpace).
          color_space: channels === 1 ? 1 : 3,
        });
        return { data: new Uint8Array(out), components: channels, encoder: 'mozjpeg' };
      } catch {
        // fall through to jpeg-js
      }
    }
  }
  return { data: encodeJpeg(new Uint8Array(rgba.buffer), width, height, quality), components: 3, encoder: 'jpeg-js' };
}

/**
 * jpeg-js returns a Node Buffer whenever a CommonJS `module` exists, which bundlers define in browsers
 * too, where Buffer does not exist (D22). Lend it the one method it calls, only for this synchronous call.
 */
export function encodeJpeg(rgba: Uint8Array, width: number, height: number, quality: number): Uint8Array {
  const g = globalThis as { Buffer?: unknown };
  const lend = typeof g.Buffer === 'undefined';
  if (lend) g.Buffer = { from: (bytes: ArrayLike<number>) => Uint8Array.from(bytes) };
  try {
    return new Uint8Array(jpeg.encode({ data: rgba, width, height }, quality).data);
  } finally {
    if (lend) delete g.Buffer;
  }
}
