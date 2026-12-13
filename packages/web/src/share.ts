// Sharing a recipe as a link. The recipe travels in the address's fragment (after "#"), which the
// browser never sends to the server; only the marker "?r=1" reaches it, so the site can count visits
// that come from shared recipes without learning what they do. Nothing is uploaded, and the link never
// carries a file, a file name or a secret.

import type { SavedRecipe } from './saved';

type Recipe = SavedRecipe['recipe'];

/** Fragment that opens a shared recipe: #/recipes/<payload>. */
export const SHARE_HASH = '#/recipes/';
/** Query marker the server can count. It says only that the visit came from a shared recipe. */
export const SHARE_MARKER = 'r=1';
/** Longest link we hand out: some chat apps and browsers cut longer ones. */
export const MAX_LINK = 8000;
/** Longest payload we read from an address, before decoding anything. */
export const MAX_PAYLOAD = 12000;
/** The name a shared signature step asks for: never the sharer's own image name. */
export const SIGNATURE_NAME = 'firma.png';

/** Why a recipe cannot go in a link. */
export type ShareProblem =
  | 'secret' // a certificate or a password
  | 'form' // the values typed into a form
  | 'terms' // the words or numbers a redaction removes
  | 'long'; // the link would be too long

/** What in this recipe must not travel in a link, if anything. */
export function shareProblem(recipe: Recipe): Exclude<ShareProblem, 'long'> | undefined {
  for (const s of recipe.steps) {
    if (s.op === 'signDigital') return 'secret';
    if (s.op === 'protect' && s.password !== undefined) return 'secret';
    if (s.op === 'fillForm') return 'form';
    if (s.op === 'redact' && Array.isArray(s.terms) && s.terms.length) return 'terms';
  }
  return undefined;
}

/**
 * The copy of a recipe that goes in a link: its name, steps, output and goals, without the files
 * it was made with (merge, image and coloring-book steps take the files added, in order) and with the signature
 * image under a neutral name. Free text the person wrote (a stamp, a watermark) stays: it is part
 * of the recipe, and the share dialog shows it before the link is copied.
 */
export function shareable(recipe: Recipe): Recipe {
  const steps = recipe.steps.map((s) => {
    if ((s.op === 'merge' || s.op === 'fromImages' || s.op === 'kdpColoring') && 'files' in s) {
      const { files: _files, ...rest } = s;
      return rest;
    }
    if (s.op === 'sign') return { ...s, image: SIGNATURE_NAME };
    return s;
  });
  const out: Recipe = { version: 1, steps };
  if (typeof recipe.name === 'string' && recipe.name.trim()) out.name = recipe.name.trim().slice(0, 120);
  if (recipe.output) out.output = recipe.output;
  if (recipe.goals) out.goals = recipe.goals;
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array | undefined {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return undefined;
  try {
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return undefined;
  }
}

/** The payload for a recipe: its shareable copy as JSON, in URL-safe base64. */
export function encodeRecipe(recipe: Recipe): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(shareable(recipe))));
}

/**
 * Reads a payload back. Returns a plain object with a steps array, or undefined for anything else.
 * This only parses: the schema check (strict, in the engine) and shareProblem() decide if it is usable.
 */
export function decodeRecipe(payload: string): Recipe | undefined {
  if (!payload || payload.length > MAX_PAYLOAD) return undefined;
  const bytes = fromBase64Url(payload);
  if (!bytes) return undefined;
  try {
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const r = value as Recipe;
    if (r.version !== 1 || !Array.isArray(r.steps) || !r.steps.every((s) => s && typeof s === 'object' && typeof s.op === 'string')) return undefined;
    return r;
  } catch {
    return undefined;
  }
}

/**
 * The link for a recipe, on the app's own address (`base` is origin + path, no query or fragment).
 * Returns the problem instead when the recipe cannot be shared.
 */
export function shareLink(base: string, recipe: Recipe): { link: string } | { problem: ShareProblem } {
  const problem = shareProblem(recipe);
  if (problem) return { problem };
  const link = `${base}?${SHARE_MARKER}${SHARE_HASH}${encodeRecipe(recipe)}`;
  return link.length > MAX_LINK ? { problem: 'long' } : { link };
}

/** The payload in an address's fragment, if it opens a shared recipe. */
export function payloadFromHash(hash: string): string | undefined {
  return hash.startsWith(SHARE_HASH) && hash.length > SHARE_HASH.length ? hash.slice(SHARE_HASH.length) : undefined;
}

/**
 * The address to keep once a shared recipe is read: without the "r" marker, and on the recipes tool
 * instead of the payload. Other parameters and fragments stay as they were.
 */
export function addressWithoutShare(pathname: string, search: string, hash: string): string {
  const params = new URLSearchParams(search);
  params.delete('r');
  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ''}${payloadFromHash(hash) ? '#/recipes' : hash}`;
}
