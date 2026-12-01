/**
 * Decision D32: the engine runs with the network blocked. A child Node process preloads
 * scripts/deny-net.mjs (every socket, DNS lookup, http request and fetch throws) and runs a recipe for
 * each capability: Word, merge and stamps, image and certificate signatures, MozJPEG compression,
 * OCR with the bundled models, redaction, protection, split and KDP. Requires `npm run build`.
 */
import { describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));

describe('no network', { timeout: 180_000 }, () => {
  it('every capability works with the network blocked, and nothing tries to connect', async () => {
    const out = await new Promise<string>((resolve, reject) =>
      execFile(process.execPath, ['--import', './scripts/deny-net.mjs', 'scripts/no-network-check.mjs'], { cwd: root, maxBuffer: 1 << 24 }, (err, stdout, stderr) =>
        err ? reject(new Error(`${err.message}\n${stderr}`)) : resolve(stdout)));
    const report = JSON.parse(out.trim().split('\n').at(-1)!) as { blocked: boolean; attempts: string[]; results: Record<string, { ok: boolean; error?: string }> };
    expect(report.blocked).toBe(true); // the guard itself works
    expect(report.attempts).toEqual(['fetch']); // only that control call
    const failed = Object.entries(report.results).filter(([, r]) => !r.ok);
    expect(failed).toEqual([]);
    expect(Object.keys(report.results).length).toBeGreaterThanOrEqual(13);
  });
});
