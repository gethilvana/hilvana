/**
 * A license bought on Polar, kept only in this browser (docs/cobro.md). No accounts: the key goes
 * with each plan to this site's /api/plan, which checks it with Polar and keeps only its hash and a
 * monthly count.
 */
import { storage, testKey } from './agent-switch';

const STORE = 'hilvana.license';

export type LicenseKind = 'pro' | 'pack';
export interface LicenseStatus { kind: LicenseKind; left?: number }
export type LicenseProblem = 'LICENSE_INVALID' | 'LICENSE_EMPTY' | 'LICENSE_CHECK' | 'FAIR_USE' | 'RATE_LIMITED' | 'OFFLINE';

export function licenseKey(): string | null {
  try { return storage()?.getItem(STORE) || null; } catch { return null; }
}

export function saveLicense(key: string) {
  try { storage()?.setItem(STORE, key.trim()); } catch { /* private mode: kept for this visit only by the panel */ }
}

export function forgetLicense() {
  try { storage()?.removeItem(STORE); } catch { /* nothing kept */ }
}

/** Polar keys: letters, digits and dashes. Checked here so a typo never leaves the page. */
export const looksLikeKey = (key: string) => /^[A-Za-z0-9][A-Za-z0-9_-]{7,99}$/.test(key.trim());

/** Asks this site whether a key is valid, without spending a plan. */
export async function checkLicense(key: string, fetcher: typeof fetch = fetch): Promise<LicenseStatus | LicenseProblem> {
  const headers: Record<string, string> = { 'x-hilvana-license': key.trim() };
  const test = testKey();
  if (test) headers['x-hilvana-test-key'] = test;
  let res: Response;
  try {
    res = await fetcher('./api/license', { method: 'POST', headers, credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch {
    return 'OFFLINE';
  }
  let body: Record<string, unknown> = {};
  try { body = await res.json(); } catch { /* handled below */ }
  if (res.ok && (body.kind === 'pro' || body.kind === 'pack')) return { kind: body.kind, ...(typeof body.left === 'number' ? { left: body.left } : {}) };
  const error = String(body.error ?? '');
  if (error === 'LICENSE_INVALID' || error === 'LICENSE_EMPTY' || error === 'FAIR_USE' || error === 'RATE_LIMITED') return error;
  return 'LICENSE_CHECK';
}
