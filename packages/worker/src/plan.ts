// POST /api/plan: turns a request into a recipe plan with Workers AI (docs/agente-integrado.md).
// The body carries the request and, per input, name (or alias), kind, pages, size, scanned and
// protected. Never document bytes. Nothing here is logged or stored except the monthly total spent.
import { PROMPT_VERSION, systemPrompt, userMessage, type PlannerInput } from '@hilvana/recipes/planner';
import { MODELS, chooseModel, costOf, type ModelKey, type LicenseRecord, type Pool } from './budget.js';
import { KEY_PATTERN, LicenseError, fairUse, hashKey, polarValidate, type LicenseCheck, type LicenseEnv } from './license.js';

export interface Env extends LicenseEnv {
  AI: { run(model: string, input: Record<string, unknown>): Promise<unknown> };
  BUDGET: { idFromName(name: string): unknown; get(id: unknown): { fetch(input: string, init?: RequestInit): Promise<Response> } };
  PLAN_LIMIT?: { limit(opts: { key: string }): Promise<{ success: boolean }> };
  /**
   * "true" turns the agent on. "test" answers only requests with the header x-hilvana-test-key
   * equal to the AGENT_TEST_KEY secret (live checks before the web uses it). Anything else answers
   * 404, as if the endpoint did not exist.
   */
  AGENT_ENABLED?: string;
  AGENT_TEST_KEY?: string;
  /** Monthly cap in USD for free plans (default 10). */
  BUDGET_USD?: string;
  /** Monthly cap in USD for plans paid with a license (default 20). Raise it with last month's net income. */
  PAID_BUDGET_USD?: string;
  /** Fraction of the cap where the router moves to the cheaper model (default 0.8). */
  SWITCH_AT?: string;
}

export const LIMITS = {
  bodyBytes: 32_000,
  requestChars: 500,
  inputs: 50,
  nameChars: 200,
  /** Earlier turns: the model's question and the person's reply, or a rejected answer and the engine's issues. */
  history: 4,
  historyChars: 2_000,
  /** The main model gets this long before the cheaper one is tried once. */
  mainTimeoutMs: 20_000,
  maxTokens: 4_000,
};

const SECURITY_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: SECURITY_HEADERS });
const fail = (status: number, error: string) => json({ error }, status);

const KINDS = new Set(['pdf', 'word', 'image', 'certificate']);

type Turn = { role: 'assistant' | 'user'; content: string };
export interface PlanBody { request: string; inputs: PlannerInput[]; promptVersion: number; history: Turn[] }

/** Checks the body field by field and keeps only what the planner may see. */
export function readBody(raw: unknown): PlanBody | string {
  if (!raw || typeof raw !== 'object') return 'body';
  const b = raw as Record<string, unknown>;
  if (typeof b.request !== 'string' || !b.request.trim() || b.request.length > LIMITS.requestChars) return 'request';
  if (typeof b.promptVersion !== 'number') return 'promptVersion';
  if (!Array.isArray(b.inputs) || b.inputs.length === 0 || b.inputs.length > LIMITS.inputs) return 'inputs';
  const inputs: PlannerInput[] = [];
  for (const raw of b.inputs) {
    const i = raw as Record<string, unknown>;
    if (!i || typeof i.name !== 'string' || !i.name || i.name.length > LIMITS.nameChars || !KINDS.has(i.kind as string)) return 'inputs';
    const okNumber = (v: unknown, max: number) => v === undefined || (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max);
    if (!okNumber(i.pages, 100_000) || !okNumber(i.sizeKB, 10_000_000)) return 'inputs';
    if (i.scanned !== undefined && typeof i.scanned !== 'boolean') return 'inputs';
    if (i.protected !== undefined && i.protected !== 'permissions' && i.protected !== 'password') return 'inputs';
    inputs.push({
      name: i.name,
      kind: i.kind as PlannerInput['kind'],
      ...(i.pages !== undefined ? { pages: i.pages as number } : {}),
      ...(i.sizeKB !== undefined ? { sizeKB: i.sizeKB as number } : {}),
      ...(i.scanned ? { scanned: true } : {}),
      ...(i.protected ? { protected: i.protected as 'permissions' | 'password' } : {}),
    });
  }
  const history: Turn[] = [];
  if (b.history !== undefined) {
    if (!Array.isArray(b.history) || b.history.length > LIMITS.history) return 'history';
    for (const t of b.history as Record<string, unknown>[]) {
      if (!t || (t.role !== 'assistant' && t.role !== 'user') || typeof t.content !== 'string' || !t.content || t.content.length > LIMITS.historyChars) return 'history';
      history.push({ role: t.role, content: t.content });
    }
  }
  return { request: b.request.trim(), inputs, promptVersion: b.promptVersion, history };
}

/** The text of a Workers AI answer. The binding's output shape for gpt-oss is not documented, so several are read. */
export function answerText(out: unknown): string {
  const o = out as Record<string, any> | string | undefined;
  if (typeof o === 'string') return o;
  if (!o || typeof o !== 'object') return '';
  const fromChoices = o.choices?.[0]?.message?.content;
  if (typeof fromChoices === 'string') return fromChoices;
  if (typeof o.response === 'string') return o.response;
  if (o.response && typeof o.response === 'object') return JSON.stringify(o.response);
  if (typeof o.output_text === 'string') return o.output_text;
  if (Array.isArray(o.output)) {
    const texts = o.output.flatMap((item: any) => (item?.type === 'message' && Array.isArray(item.content) ? item.content : []))
      .filter((c: any) => typeof c?.text === 'string').map((c: any) => c.text);
    if (texts.length) return texts.join('');
  }
  return '';
}

/** Tokens used, from whichever usage fields the answer carries. Missing usage counts as the measured average, to stay on the safe side. */
export function usageOf(out: unknown): { input: number; output: number } {
  const u = (out as Record<string, any> | undefined)?.usage ?? {};
  const input = Number(u.prompt_tokens ?? u.input_tokens);
  const output = Number(u.completion_tokens ?? u.output_tokens);
  return { input: Number.isFinite(input) ? input : 4_000, output: Number.isFinite(output) ? output : 500 };
}

const timeout = (ms: number) => new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));

async function ask(env: Env, model: ModelKey, body: PlanBody, ms?: number) {
  const call = env.AI.run(MODELS[model].id, {
    messages: [
      { role: 'system', content: systemPrompt() },
      { role: 'user', content: userMessage(body.request, body.inputs) },
      ...body.history,
    ],
    // As measured by the harness (bench/agent): deterministic, JSON only, room for reasoning.
    temperature: 0,
    max_tokens: LIMITS.maxTokens,
    response_format: { type: 'json_object' },
  });
  return ms ? Promise.race([call, timeout(ms)]) : call;
}

/** Gate shared by every agent endpoint: on, or test mode with the test key; same origin only. */
function gate(request: Request, env: Env, method: string): Response | null {
  const testing = env.AGENT_ENABLED === 'test' && !!env.AGENT_TEST_KEY && request.headers.get('x-hilvana-test-key') === env.AGENT_TEST_KEY;
  if (env.AGENT_ENABLED !== 'true' && !testing) return fail(404, 'NOT_FOUND');
  if (request.method !== method) return fail(405, 'METHOD');
  // Only the web app on this same origin may ask (other sites cannot spend the budget from a browser).
  const origin = request.headers.get('origin');
  if (!origin || origin !== new URL(request.url).origin) return fail(403, 'ORIGIN');
  return null;
}

type BudgetStub = ReturnType<Env['BUDGET']['get']>;
const LICENSE_FRESH_MS = 60 * 60 * 1000;
const LICENSE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
const LICENSE_STATUS: Record<string, number> = { LICENSE_INVALID: 402, LICENSE_EMPTY: 402, FAIR_USE: 429, LICENSE_CHECK: 503 };

async function record(budget: BudgetStub, hash: string): Promise<LicenseRecord | null> {
  try {
    const res = await budget.fetch(`https://budget/license/${hash}`);
    return res.ok ? ((await res.json()) as LicenseRecord) : null;
  } catch { return null; }
}

/**
 * Checks a license before a plan. Pro keys are asked to Polar at most once an hour (and still work
 * for a week if Polar cannot be reached); a pack spends one of its plans in Polar right here, so two
 * tabs can never use more than was bought.
 */
async function checkLicense(env: Env, budget: BudgetStub, key: string, spend: boolean, fetcher: typeof fetch): Promise<LicenseCheck & { hash: string }> {
  if (!KEY_PATTERN.test(key)) throw new LicenseError('LICENSE_INVALID');
  const hash = await hashKey(key);
  const rec = await record(budget, hash);
  const now = Date.now();
  let check: LicenseCheck;
  if (rec?.kind === 'pro' && now - rec.checkedAt < LICENSE_FRESH_MS) {
    check = { kind: 'pro' };
  } else {
    try {
      check = await polarValidate(env, key, spend && rec?.kind === 'pack' ? 1 : 0, fetcher);
      // A key seen for the first time that turns out to be a pack: spend its plan now.
      if (spend && check.kind === 'pack' && rec?.kind !== 'pack') check = await polarValidate(env, key, 1, fetcher);
    } catch (err) {
      if (err instanceof LicenseError && err.problem === 'LICENSE_CHECK' && rec?.kind === 'pro' && now - rec.checkedAt < LICENSE_GRACE_MS) check = { kind: 'pro' };
      else throw err;
    }
    if (check.kind !== rec?.kind || check.kind === 'pro') {
      try { await budget.fetch(`https://budget/license/${hash}`, { method: 'PUT', body: JSON.stringify({ kind: check.kind }) }); } catch { /* checked again next time */ }
    }
  }
  if (check.kind === 'pro') {
    const limit = fairUse(env);
    if (spend) {
      const res = await budget.fetch(`https://budget/use/${hash}`, { method: 'POST', body: JSON.stringify({ limit }) });
      if (res.status === 429) throw new LicenseError('FAIR_USE');
      if (!res.ok) throw new LicenseError('LICENSE_CHECK');
      check = { kind: 'pro', left: limit - ((await res.json()) as { used: number }).used };
    } else {
      const used = rec?.month === new Date().toISOString().slice(0, 7) ? rec.used ?? 0 : 0;
      check = { kind: 'pro', left: Math.max(0, limit - used) };
    }
  }
  return { ...check, hash };
}

const licenseFail = (err: unknown) => {
  const problem = err instanceof LicenseError ? err.problem : 'LICENSE_CHECK';
  return fail(LICENSE_STATUS[problem] ?? 503, problem);
};

/** POST /api/license: checks a key the person pasted, without spending a plan. */
export async function handleLicense(request: Request, env: Env, fetcher: typeof fetch = fetch): Promise<Response> {
  const closed = gate(request, env, 'POST');
  if (closed) return closed;
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  if (env.PLAN_LIMIT && !(await env.PLAN_LIMIT.limit({ key: ip })).success) return fail(429, 'RATE_LIMITED');
  const key = request.headers.get('x-hilvana-license') ?? '';
  try {
    const { kind, left } = await checkLicense(env, env.BUDGET.get(env.BUDGET.idFromName('global')), key, false, fetcher);
    return json({ kind, left });
  } catch (err) {
    return licenseFail(err);
  }
}

/**
 * DELETE /api/license: forgets the license whose key comes in the header (its fingerprint, kind and
 * this month's count), when the person deletes this browser's data. Works whether or not the
 * assistant is open, since it only removes. Holding the key is the proof it is theirs.
 */
export async function handleForget(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'DELETE') return fail(405, 'METHOD');
  const origin = request.headers.get('origin');
  if (!origin || origin !== new URL(request.url).origin) return fail(403, 'ORIGIN');
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  if (env.PLAN_LIMIT && !(await env.PLAN_LIMIT.limit({ key: ip })).success) return fail(429, 'RATE_LIMITED');
  const key = request.headers.get('x-hilvana-license') ?? '';
  if (!KEY_PATTERN.test(key)) return fail(400, 'LICENSE_INVALID');
  const res = await env.BUDGET.get(env.BUDGET.idFromName('global')).fetch(`https://budget/license/${await hashKey(key)}`, { method: 'DELETE' });
  return res.ok ? new Response(null, { status: 204, headers: SECURITY_HEADERS }) : fail(503, 'FORGET');
}

/** GET /api/stats: plans per day (counts only), for the owner, with the test key. */
export async function handleStats(request: Request, env: Env): Promise<Response> {
  if (!env.AGENT_TEST_KEY || request.headers.get('x-hilvana-test-key') !== env.AGENT_TEST_KEY) return fail(404, 'NOT_FOUND');
  const res = await env.BUDGET.get(env.BUDGET.idFromName('global')).fetch('https://budget/stats');
  return json(await res.json());
}

export async function handlePlan(request: Request, env: Env, fetcher: typeof fetch = fetch): Promise<Response> {
  const closed = gate(request, env, 'POST');
  if (closed) return closed;

  const length = Number(request.headers.get('content-length') ?? '0');
  if (length > LIMITS.bodyBytes) return fail(413, 'TOO_LARGE');
  const text = await request.text();
  if (text.length > LIMITS.bodyBytes) return fail(413, 'TOO_LARGE');
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return fail(400, 'BAD_JSON'); }
  const body = readBody(raw);
  if (typeof body === 'string') return fail(400, `BAD_${body.toUpperCase()}`);
  // An old tab with another contract must reload instead of using a prompt that was not measured.
  if (body.promptVersion !== PROMPT_VERSION) return json({ error: 'PROMPT_VERSION', promptVersion: PROMPT_VERSION }, 409);

  // Per address, in Cloudflare's memory only (D20); the address is never stored or logged here.
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  if (env.PLAN_LIMIT && !(await env.PLAN_LIMIT.limit({ key: ip })).success) return fail(429, 'RATE_LIMITED');

  const budget = env.BUDGET.get(env.BUDGET.idFromName('global'));
  const key = request.headers.get('x-hilvana-license');
  const pool: Pool = key ? 'paid' : 'free';
  const cap = Number((pool === 'paid' ? env.PAID_BUDGET_USD : env.BUDGET_USD) ?? (pool === 'paid' ? '20' : '10'));
  const switchAt = Number(env.SWITCH_AT ?? '0.8');
  let spent: number;
  try {
    const res = await budget.fetch(`https://budget/spent?pool=${pool}`);
    if (!res.ok) throw new Error(String(res.status));
    spent = ((await res.json()) as { spent: number }).spent;
  } catch {
    return fail(503, 'UNAVAILABLE'); // without a working counter the agent never spends
  }
  let model = chooseModel(spent, cap, switchAt);
  if (model === 'paused') return fail(503, 'BUDGET');

  // A license is checked (and a plan counted) only once the agent can answer.
  let license: LicenseCheck | undefined;
  if (key) {
    try {
      const { kind, left } = await checkLicense(env, budget, key, true, fetcher);
      license = { kind, ...(left !== undefined ? { left } : {}) };
    } catch (err) {
      return licenseFail(err);
    }
  }

  let out: unknown;
  try {
    out = await ask(env, model, body, model === 'main' ? LIMITS.mainTimeoutMs : undefined);
  } catch {
    if (model !== 'main') return fail(503, 'UNAVAILABLE');
    model = 'saver';
    try { out = await ask(env, model, body); } catch { return fail(503, 'UNAVAILABLE'); }
  }

  const usage = usageOf(out);
  try {
    await budget.fetch('https://budget/charge', { method: 'POST', body: JSON.stringify({ usd: costOf(model, usage.input, usage.output), pool }) });
  } catch {
    // The answer was already paid for; a lost charge is caught by the Cloudflare billing alert.
  }
  return json({ answer: answerText(out), model: MODELS[model].name, promptVersion: PROMPT_VERSION, ...(license ? { license } : {}) });
}
