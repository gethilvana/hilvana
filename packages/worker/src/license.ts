// Licenses sold through Polar (docs/cobro.md). No accounts: buying gives a key, the browser keeps
// it and sends it with each plan. This Worker checks it with Polar's public validation endpoint and
// keeps only its SHA-256 and a monthly count; never the key, the buyer's name or e-mail.
//
// Two kinds, told apart by how Polar set up the key:
// - Pro (subscription): no usage limit in Polar; fair use of FAIR_USE_PLANS a month, counted here.
// - Plan pack: Polar's own usage limit (limit_usage); each plan adds one to Polar's count.

export interface LicenseEnv {
  /** Polar organization that sells the licenses; without it, licenses are not accepted. */
  POLAR_ORG_ID?: string;
  /** https://api.polar.sh, or https://sandbox-api.polar.sh while testing. */
  POLAR_API?: string;
  /** Plans a month included in Pro (default 500). */
  FAIR_USE_PLANS?: string;
}

export type LicenseKind = 'pro' | 'pack';

/** What Polar said about a key, reduced to what the agent needs. */
export interface LicenseCheck { kind: LicenseKind; left?: number }

export type LicenseProblem = 'LICENSE_INVALID' | 'LICENSE_EMPTY' | 'LICENSE_CHECK' | 'FAIR_USE';

export class LicenseError extends Error {
  constructor(readonly problem: LicenseProblem) { super(problem); }
}

/** Polar keys are UUID-like; anything else is refused before reaching Polar. */
export const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{7,99}$/;

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashKey(key: string): Promise<string> {
  return sha256Hex(`hilvana-license:${key}`);
}

const POLAR_TIMEOUT_MS = 8_000;

/**
 * Asks Polar whether the key is valid. With `increment`, Polar adds one to the key's usage and
 * refuses (400) when that would pass its limit.
 */
export async function polarValidate(env: LicenseEnv, key: string, increment = 0, fetcher: typeof fetch = fetch): Promise<LicenseCheck> {
  if (!env.POLAR_ORG_ID) throw new LicenseError('LICENSE_INVALID');
  const base = (env.POLAR_API || 'https://api.polar.sh').replace(/\/$/, '');
  let res: Response;
  try {
    res = await fetcher(`${base}/v1/customer-portal/license-keys/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key, organization_id: env.POLAR_ORG_ID, ...(increment ? { increment_usage: increment } : {}) }),
      signal: AbortSignal.timeout(POLAR_TIMEOUT_MS),
    });
  } catch {
    throw new LicenseError('LICENSE_CHECK');
  }
  if (res.status === 404 || res.status === 422) throw new LicenseError('LICENSE_INVALID');
  if (res.status === 400) throw new LicenseError('LICENSE_EMPTY');
  if (!res.ok) throw new LicenseError('LICENSE_CHECK');
  let body: { status?: unknown; usage?: unknown; limit_usage?: unknown };
  try { body = await res.json(); } catch { throw new LicenseError('LICENSE_CHECK'); }
  if (body.status !== 'granted') throw new LicenseError('LICENSE_INVALID');
  if (typeof body.limit_usage === 'number') {
    const left = Math.max(0, body.limit_usage - (typeof body.usage === 'number' ? body.usage : 0));
    return { kind: 'pack', left };
  }
  return { kind: 'pro' };
}

export const fairUse = (env: LicenseEnv) => {
  const n = Number(env.FAIR_USE_PLANS ?? '500');
  return Number.isFinite(n) && n > 0 ? n : 500;
};
