/**
 * "Delete this browser's data" (PRIVACY.md, "Tus datos y cómo borrarlos"): everything Hilvana keeps in
 * this browser's localStorage, all under the "hilvana." prefix. When a license key is saved, the
 * Worker is first asked to drop its cached check of the key. The month's plan count stays. If the
 * Worker cannot be reached, the key stays
 * so the person can try again, and the rest is deleted anyway.
 */
import { useState } from 'preact/hooks';
import { storage, testKey } from './agent-switch';
import { licenseKey } from './license';
import type { Strings } from './i18n';

const PREFIX = 'hilvana.';
const LICENSE_STORE = 'hilvana.license';

/** The keys Hilvana keeps in this browser. */
export function storedKeys(): string[] {
  const s = storage();
  if (!s) return [];
  const keys: string[] = [];
  try {
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k?.startsWith(PREFIX)) keys.push(k);
    }
  } catch { /* storage unavailable */ }
  return keys;
}

/** Asks this site to forget a license. True when it did, or had nothing to forget. */
export async function forgetLicenseRemotely(key: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const headers: Record<string, string> = { 'x-hilvana-license': key };
  const test = testKey();
  if (test) headers['x-hilvana-test-key'] = test;
  try {
    const res = await fetcher('./api/license', { method: 'DELETE', headers });
    // 204 from the Worker; 400: the key was never valid, so nothing about it is kept.
    return res.ok || res.status === 400;
  } catch {
    return false;
  }
}

type State = { step: 'idle' } | { step: 'confirm' } | { step: 'working' } | { step: 'done'; count: number; keptLicense: boolean };

export function BrowserData({ s }: { s: Strings }) {
  const d = s.browserData;
  const [state, setState] = useState<State>({ step: 'idle' });
  const keys = storedKeys();

  const erase = async () => {
    setState({ step: 'working' });
    const key = licenseKey();
    const forgotten = key ? await forgetLicenseRemotely(key) : true;
    let count = 0;
    for (const k of storedKeys()) {
      if (k === LICENSE_STORE && !forgotten) continue;
      try { storage()?.removeItem(k); count++; } catch { /* already gone */ }
    }
    setState({ step: 'done', count, keptLicense: !forgotten });
  };

  return (
    <section class="browser-data" aria-labelledby="browser-data-h">
      <h3 id="browser-data-h">{d.title}</h3>
      <p>{d.body}</p>
      {state.step === 'done' ? null : keys.length === 0 ? (
        <p class="hint">{d.empty}</p>
      ) : state.step === 'confirm' || state.step === 'working' ? (
        <div class="browser-data-confirm" role="group" aria-label={d.confirmLabel}>
          <p>{d.confirm}</p>
          <div class="actions">
            <button type="button" class="btn btn-small btn-danger" disabled={state.step === 'working'} onClick={erase}>{d.confirmYes}</button>
            <button type="button" class="btn btn-small btn-quiet" disabled={state.step === 'working'} onClick={() => setState({ step: 'idle' })}>{d.cancel}</button>
          </div>
        </div>
      ) : (
        <button type="button" class="btn btn-small btn-quiet" onClick={() => setState({ step: 'confirm' })}>{d.delete}</button>
      )}
      <p class="browser-data-status" role="status">
        {state.step === 'done' && (state.keptLicense ? d.keptLicense : d.done(state.count))}
      </p>
      <p class="hint">{d.contact} <a class="link" href="mailto:jorge@jorgegrajales.dev">jorge@jorgegrajales.dev</a></p>
    </section>
  );
}
