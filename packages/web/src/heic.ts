/**
 * Turns a HEIC or AVIF photo into a JPEG in the page, with the decoders the browser already has.
 *
 * 1. The browser's own image decoder (Safari reads HEIC; every current browser reads AVIF).
 * 2. WebCodecs: heif.ts finds the HEVC tiles and the system's HEVC decoder draws each one
 *    (Chrome and Edge, where the computer or phone decodes HEVC in hardware).
 *
 * Nothing leaves the device, and Hilvana ships no HEVC decoder: no LGPL code, no patent licence.
 */
import { HeifError, readHeif, type HeifImage, type Transform } from './heif';

export { isHeif } from './heif';

/** Why a photo could not be converted, for the message the person sees. */
export type HeicProblem = 'NO_DECODER' | 'HEIF_UNSUPPORTED' | 'HEIF_DAMAGED';

export class HeicError extends Error {
  readonly problem: HeicProblem;
  constructor(problem: HeicProblem, message: string) {
    super(message);
    this.name = 'HeicError';
    this.problem = problem;
  }
}

const JPEG_QUALITY = 0.92;

/** Decodes the photo and returns it as a JPEG, turned and cropped as the camera meant it. */
export async function heicToJpeg(bytes: Uint8Array): Promise<Blob> {
  let info: HeifImage;
  try {
    info = readHeif(bytes);
  } catch (err) {
    if (err instanceof HeifError) throw new HeicError(err.code === 'HEIF_UNSUPPORTED' ? 'HEIF_UNSUPPORTED' : 'HEIF_DAMAGED', err.message);
    throw err;
  }
  const native = await decodeNatively(bytes, info.codec === 'av01' ? 'image/avif' : 'image/heic');
  if (native) return toJpeg(native);
  if (info.codec !== 'hvc1') throw new HeicError('NO_DECODER', 'This browser cannot decode AVIF');
  return toJpeg(applyTransforms(await decodeTiles(info), info.transforms));
}

/** The browser's own decoder, which already applies the file's rotation, mirror and crop. */
async function decodeNatively(bytes: Uint8Array, type: string): Promise<HTMLCanvasElement | null> {
  if (typeof Image === 'undefined') return null;
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) return null;
    const canvas = blank(img.naturalWidth, img.naturalHeight);
    canvas.getContext('2d')!.drawImage(img, 0, 0);
    return canvas;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** HEVC Main decoders also decode Main Still Picture streams, which some encoders label separately. */
function codecCandidates(codec: string): string[] {
  const parts = codec.split('.');
  const main = [parts[0], '1', '6', ...parts.slice(3)].join('.');
  return main === codec ? [codec] : [codec, main];
}

async function decoderConfig(info: HeifImage): Promise<VideoDecoderConfig> {
  if (typeof VideoDecoder === 'undefined') throw new HeicError('NO_DECODER', 'This browser has no WebCodecs');
  const tile = info.tiles[0]!;
  for (const codec of codecCandidates(tile.config.codec)) {
    const config: VideoDecoderConfig = { codec, description: tile.config.record, codedWidth: tile.width, codedHeight: tile.height, optimizeForLatency: true };
    try {
      if ((await VideoDecoder.isConfigSupported(config)).supported) return config;
    } catch { /* an unknown codec string throws in some browsers; try the next */ }
  }
  throw new HeicError('NO_DECODER', `This device cannot decode ${tile.config.codec}`);
}

/** Decodes every tile with the system's HEVC decoder and puts them together. */
async function decodeTiles(info: HeifImage): Promise<HTMLCanvasElement> {
  const config = await decoderConfig(info);
  const canvas = blank(info.width, info.height);
  const ctx = canvas.getContext('2d')!;
  const tw = info.tiles[0]!.width, th = info.tiles[0]!.height;
  let next = 0;
  let failure: unknown;
  const decoder = new VideoDecoder({
    output: (frame) => {
      const i = next++;
      try {
        ctx.drawImage(frame, (i % info.columns) * tw, Math.floor(i / info.columns) * th, tw, th);
      } finally {
        frame.close();
      }
    },
    error: (err) => { failure = err; },
  });
  try {
    decoder.configure(config);
    // Each tile is a separate intra picture. Feeding them in small batches keeps hardware
    // decoders, which hold only a few frames, from stalling on a 48-tile photo.
    for (let i = 0; i < info.tiles.length; i++) {
      decoder.decode(new EncodedVideoChunk({ type: 'key', timestamp: i, data: info.tiles[i]!.data }));
      if (i % 8 === 7) await decoder.flush();
    }
    await decoder.flush();
  } catch (err) {
    failure ??= err;
  } finally {
    if (decoder.state !== 'closed') decoder.close();
  }
  if (failure || next !== info.tiles.length) throw new HeicError('NO_DECODER', `The HEVC decoder failed: ${String(failure ?? 'missing tiles')}`);
  return canvas;
}

/** Crop, quarter turns and mirror, in the order the file lists them. */
export function applyTransforms(source: HTMLCanvasElement, transforms: Transform[]): HTMLCanvasElement {
  let current = source;
  for (const t of transforms) {
    const w = current.width, h = current.height;
    let out: HTMLCanvasElement;
    if (t.type === 'crop') {
      out = blank(t.width, t.height);
      out.getContext('2d')!.drawImage(current, t.x, t.y, t.width, t.height, 0, 0, t.width, t.height);
    } else if (t.type === 'rotate') {
      out = t.turns === 2 ? blank(w, h) : blank(h, w);
      const ctx = out.getContext('2d')!;
      // Counter-clockwise: one turn puts the top edge on the left.
      if (t.turns === 1) ctx.setTransform(0, -1, 1, 0, 0, w);
      else if (t.turns === 2) ctx.setTransform(-1, 0, 0, -1, w, h);
      else ctx.setTransform(0, 1, -1, 0, h, 0);
      ctx.drawImage(current, 0, 0);
    } else {
      out = blank(w, h);
      const ctx = out.getContext('2d')!;
      if (t.direction === 'horizontal') ctx.setTransform(-1, 0, 0, 1, w, 0);
      else ctx.setTransform(1, 0, 0, -1, 0, h);
      ctx.drawImage(current, 0, 0);
    }
    if (current !== source) { current.width = 0; current.height = 0; }
    current = out;
  }
  return current;
}

function blank(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  // JPEG has no transparency; photos with an alpha plane land on white, like the PDF page.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  return canvas;
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      canvas.width = 0;
      canvas.height = 0;
      if (blob) resolve(blob);
      else reject(new HeicError('HEIF_DAMAGED', 'Could not encode the photo as JPEG'));
    }, 'image/jpeg', JPEG_QUALITY);
  });
}
