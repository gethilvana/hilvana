#!/usr/bin/env node
// Live check of a deployed /api/plan: sends a few corpus cases and grades the answers with the
// agent harness. Usage (after npm run build):
//   HILVANA_TEST_KEY=… node scripts/agent-smoke.mjs https://pdf.jorgegrajales.dev [case ids…]
// With AGENT_ENABLED="test" in the Worker, only requests carrying the test key are answered.
import { corpus } from '../bench/agent/corpus.mjs';
import { grade } from '../bench/agent/grade.mjs';
import { PROMPT_VERSION } from '@hilvana/recipes';

if ((process.env.HTTPS_PROXY || process.env.https_proxy) && process.env.NODE_USE_ENV_PROXY !== '1') {
  const { spawnSync } = await import('node:child_process');
  process.exit(spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } }).status ?? 1);
}

const [base, ...ids] = process.argv.slice(2);
if (!base) throw new Error('Usage: node scripts/agent-smoke.mjs <base URL> [case ids…]');
const cases = ids.length ? corpus.filter((c) => ids.includes(c.id)) : corpus.filter((c) => ['merge-02', 'redact-05', 'protect-02', 'ask-01', 'unsupported-01'].includes(c.id));

let passed = 0;
for (const tc of cases) {
  const started = Date.now();
  const res = await fetch(new URL('/api/plan', base), {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: new URL(base).origin, ...(process.env.HILVANA_TEST_KEY ? { 'x-hilvana-test-key': process.env.HILVANA_TEST_KEY } : {}) },
    body: JSON.stringify({ request: tc.instruction, inputs: tc.inputs.map(({ password, ...i }) => i), promptVersion: PROMPT_VERSION }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { console.log(`✗ ${tc.id}: HTTP ${res.status} ${JSON.stringify(data)}`); continue; }
  const g = await grade(tc, data.answer);
  if (g.pass) passed++;
  console.log(`${g.pass ? '✓' : '✗'} ${tc.id} (${data.model}, ${((Date.now() - started) / 1000).toFixed(1)} s)${g.pass ? '' : ` [${g.reason}] ${g.message}\n    ${String(data.answer).slice(0, 300)}`}`);
}
console.log(`${passed}/${cases.length} right`);
process.exit(passed === cases.length ? 0 : 1);
