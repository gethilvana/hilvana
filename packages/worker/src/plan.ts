// POST /api/plan: turns a request into a recipe plan with Workers AI (docs/agente-integrado.md).
// The body carries the request and, per input, name (or alias), kind, pages, size, scanned and
// protected. Never document bytes. Nothing here is logged or stored except totals spent and counts.
import { ENGINE_REJECTION_PREFIX, PROMPT_VERSION, assistantHistoryText, readAnswer, systemPrompt, userMessage, type PlannerInput } from '@hilvana/recipes/planner';
import { MODELS, chooseModel, costOf, type ModelKey, type LicenseRecord, type Pool } from './budget.js';
import { KEY_PATTERN, LicenseError, fairUse, hashKey, polarValidate, sha256Hex, type LicenseCheck, type LicenseEnv } from './license.js';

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
  /** Monthly cap in USD for free plans (default 10). Each day may spend what is left over the days left. */
  BUDGET_USD?: string;
  /** Monthly cap in USD for plans paid with a license (default 10, the floor in docs/cobro.md). Raise it with last month's net income. */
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
  /**
   * The cheaper model gets this long. Both together stay under the browser's 45 s, so the person
   * never gives up on a plan that the Worker then counts.
   */
  saverTimeoutMs: 15_000,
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

class TimedOut extends Error {}
const timeout = (ms: number) => new Promise<never>((_, reject) => setTimeout(() => reject(new TimedOut('timeout')), ms));

/** Rough token count: about three characters per token, more than gpt-oss's tokenizer gives, on purpose. */
const tokens = (chars: number) => Math.ceil(chars / 3) + 50;

/**
 * The most one call can cost: the whole conversation as input and every output token allowed. It is
 * reserved before the model runs, so many calls at once cannot pass the cap between them.
 */
export function worstCase(model: ModelKey, body: PlanBody): number {
  const chars = systemPrompt().length + userMessage(body.request, body.inputs).length + body.history.reduce((n, t) => n + t.content.length, 0);
  return Math.min(1, costOf(model, tokens(chars), LIMITS.maxTokens));
}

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
/** The worst case set aside for one call, and the month and day it was counted in. */
interface Reservation { usd: number; month: string; day: string }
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
 * Looks a license up without spending a plan. Pro keys are asked to Polar at most once an hour (and
 * still work for a week if Polar cannot be reached); a pack is asked to Polar each time, for what
 * it has left.
 */
async function checkLicense(env: Env, budget: BudgetStub, key: string, fetcher: typeof fetch): Promise<LicenseCheck & { hash: string }> {
  if (!KEY_PATTERN.test(key)) throw new LicenseError('LICENSE_INVALID');
  const hash = await hashKey(key);
  const rec = await record(budget, hash);
  const now = Date.now();
  let check: LicenseCheck;
  const checkedAgo = typeof rec?.checkedAt === 'number' ? now - rec.checkedAt : Number.POSITIVE_INFINITY;
  if (rec?.kind === 'pro' && checkedAgo < LICENSE_FRESH_MS) {
    check = { kind: 'pro' };
  } else {
    try {
      check = await polarValidate(env, key, 0, fetcher);
    } catch (err) {
      if (err instanceof LicenseError && err.problem === 'LICENSE_CHECK' && rec?.kind === 'pro' && checkedAgo < LICENSE_GRACE_MS) check = { kind: 'pro' };
      else throw err;
    }
    if (check.kind !== rec?.kind || check.kind === 'pro') {
      try { await budget.fetch(`https://budget/license/${hash}`, { method: 'PUT', body: JSON.stringify({ kind: check.kind }) }); } catch { /* checked again next time */ }
    }
  }
  if (check.kind === 'pro') {
    const used = rec?.month === new Date().toISOString().slice(0, 7) ? rec.used ?? 0 : 0;
    check = { kind: 'pro', left: Math.max(0, fairUse(env) - used) };
  }
  return { ...check, hash };
}

/** A plan held for a license while the model answers: settled only when the answer is usable. */
interface Hold { kind: LicenseCheck['kind']; hash: string; left?: number; month?: string }

/**
 * Before the model is called. Pro counts the plan here, so two tabs cannot both take the last one
 * of the month, and gives it back if the answer fails (settlePlan). A pack only checks that it has a
 * plan left: Polar cannot give a plan back, so its plan is spent after a usable answer.
 */
async function holdPlan(env: Env, budget: BudgetStub, key: string, fetcher: typeof fetch): Promise<Hold> {
  const check = await checkLicense(env, budget, key, fetcher);
  if (check.kind === 'pack') {
    if (check.left === 0) throw new LicenseError('LICENSE_EMPTY');
    return { kind: 'pack', hash: check.hash };
  }
  const limit = fairUse(env);
  const res = await budget.fetch(`https://budget/use/${check.hash}`, { method: 'POST', body: JSON.stringify({ limit }) });
  if (res.status === 429) throw new LicenseError('FAIR_USE');
  if (!res.ok) throw new LicenseError('LICENSE_CHECK');
  const { month, used } = (await res.json()) as { month: string; used: number };
  return { kind: 'pro', hash: check.hash, month, left: limit - used };
}

/**
 * After the model. With a usable answer a pack spends its plan in Polar now (Polar refuses past
 * what was bought, so a pack never gives more than it holds). Without one, a Pro plan is given back.
 */
async function settlePlan(env: Env, budget: BudgetStub, key: string, hold: Hold, usable: boolean, fetcher: typeof fetch): Promise<LicenseCheck> {
  if (hold.kind === 'pack') {
    if (!usable) return { kind: 'pack' };
    const spent = await polarValidate(env, key, 1, fetcher);
    return { kind: 'pack', ...(spent.left !== undefined ? { left: spent.left } : {}) };
  }
  if (usable) return { kind: 'pro', left: hold.left };
  return { kind: 'pro', left: await giveBack(env, budget, hold) };
}

/** Gives back a Pro plan held for an answer that failed. Returns the plans left after it. */
async function giveBack(env: Env, budget: BudgetStub, hold: Hold): Promise<number | undefined> {
  try {
    const res = await budget.fetch(`https://budget/unuse/${hold.hash}`, { method: 'POST', body: JSON.stringify({ month: hold.month }) });
    if (res.ok) return Math.max(0, fairUse(env) - ((await res.json()) as { used: number }).used);
  } catch { /* the plan stays counted: rare, and it never charges money */ }
  return hold.left;
}

const licenseFail = (err: unknown) => {
  const problem = err instanceof LicenseError ? err.problem : 'LICENSE_CHECK';
  return fail(LICENSE_STATUS[problem] ?? 503, problem);
};

/**
 * The assistant turn of an engine rejection, when this call is the page's one automatic correction.
 * A follow-up question does not use that prefix, so it stays a plan. Anything that is not a recipe
 * (a garbled answer the page asks about again) stays a plan too: the first call was not one.
 */
function retrySource(body: PlanBody): string | null {
  const h = body.history;
  if (h.length < 2) return null;
  const asst = h[h.length - 2]!;
  const user = h[h.length - 1]!;
  if (asst.role !== 'assistant' || user.role !== 'user') return null;
  if (!user.content.startsWith(ENGINE_REJECTION_PREFIX)) return null;
  if (asst.content.length > LIMITS.historyChars) return null;
  if (readAnswer(asst.content).kind !== 'recipe') return null;
  return asst.content;
}

/** Takes the one free correction armed for this recipe. A forged history does not match, and a second try does not either. */
async function claimRetry(budget: BudgetStub, hash: string, retryOf: string): Promise<boolean> {
  try {
    const res = await budget.fetch(`https://budget/retry/${hash}`, { method: 'POST', body: JSON.stringify({ retryOf }) });
    return res.ok && ((await res.json()) as { ok?: boolean }).ok === true;
  } catch { return false; }
}

/** POST /api/license: checks a key the person pasted, without spending a plan. */
export async function handleLicense(request: Request, env: Env, fetcher: typeof fetch = fetch): Promise<Response> {
  const closed = gate(request, env, 'POST');
  if (closed) return closed;
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  if (env.PLAN_LIMIT && !(await env.PLAN_LIMIT.limit({ key: ip })).success) return fail(429, 'RATE_LIMITED');
  const key = request.headers.get('x-hilvana-license') ?? '';
  try {
    const { kind, left } = await checkLicense(env, env.BUDGET.get(env.BUDGET.idFromName('global')), key, fetcher);
    return json({ kind, left });
  } catch (err) {
    return licenseFail(err);
  }
}

/**
 * DELETE /api/license: drops the cached Polar check for the key in the header, when the person
 * deletes this browser's data. The month's plan count stays, so the same key cannot start over.
 * Works whether or not the assistant is open. Holding the key is the proof it is theirs.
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
  const cap = Number((pool === 'paid' ? env.PAID_BUDGET_USD : env.BUDGET_USD) ?? '10');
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

  /** Reserves a call's worst case, or says why it cannot be made: month or day spent, or the model failing in a row. */
  const reserve = async (m: ModelKey): Promise<Reservation | Response> => {
    const usd = worstCase(m, body);
    try {
      const res = await budget.fetch('https://budget/reserve', { method: 'POST', body: JSON.stringify({ usd, pool, cap }) });
      if (res.status === 409) {
        const { limit } = (await res.json()) as { limit?: string };
        return fail(503, limit === 'day' ? 'BUDGET_DAY' : limit === 'month' ? 'BUDGET' : 'UNAVAILABLE');
      }
      if (!res.ok) throw new Error(String(res.status));
      return { usd, ...((await res.json()) as { month: string; day: string }) };
    } catch {
      return fail(503, 'UNAVAILABLE');
    }
  };
  /** Settles a reservation with what the call cost. Never throws: a lost settle keeps the reservation, which counts more, never less. */
  const settle = async (r: Reservation, usd: number, extra: { plan?: false; failed?: true }) => {
    try {
      await budget.fetch('https://budget/charge', { method: 'POST', body: JSON.stringify({ usd, reserved: r.usd, month: r.month, day: r.day, pool, ...extra }) });
    } catch { /* the reservation stays counted */ }
  };
  /**
   * A call that took too long is still running in Workers AI and is billed, so its reservation is
   * kept; a call that failed at once is released. Either way it counts toward the breaker.
   */
  const settleFailure = (r: Reservation, err: unknown) => settle(r, err instanceof TimedOut ? r.usd : 0, { failed: true });

  let reservation = await reserve(model);
  if (reservation instanceof Response) return reservation;

  // A license is checked (and a plan held) only once the agent can answer.
  // The page's one correction of a rejected recipe is not a plan: Pro does not count it, and a pack
  // does not spend it, including when that plan was the last one of the month.
  let hold: Hold | undefined;
  let freeRetry = false;
  let retryLicense: LicenseCheck | undefined;
  const source = retrySource(body);
  if (key) {
    try {
      // The usual call checks the license once, inside holdPlan. A correction checks first, and
      // only holds a plan when this is not the one free retry of the recipe just counted.
      if (source) {
        const check = await checkLicense(env, budget, key, fetcher);
        if (await claimRetry(budget, check.hash, await sha256Hex(source))) {
          freeRetry = true;
          retryLicense = { kind: check.kind, ...(check.left !== undefined ? { left: check.left } : {}) };
        }
      }
      if (!freeRetry) hold = await holdPlan(env, budget, key, fetcher);
    } catch (err) {
      await settle(reservation, 0, { plan: false });
      return licenseFail(err);
    }
  } else if (source) {
    // No license to bind the correction to. The browser guide is the free meter; stats follow the same shape.
    freeRetry = true;
  }

  let out: unknown;
  try {
    out = await ask(env, model, body, model === 'main' ? LIMITS.mainTimeoutMs : LIMITS.saverTimeoutMs);
  } catch (err) {
    await settleFailure(reservation, err);
    let refused: Response | undefined;
    if (model === 'main') {
      model = 'saver';
      const second = await reserve(model);
      if (second instanceof Response) refused = second;
      else {
        reservation = second;
        try { out = await ask(env, model, body, LIMITS.saverTimeoutMs); } catch (err2) { await settleFailure(second, err2); out = undefined; }
      }
    }
    if (out === undefined) {
      // No answer, no plan: the one held for the license goes back.
      if (hold?.kind === 'pro') await giveBack(env, budget, hold);
      return refused ?? fail(503, 'UNAVAILABLE');
    }
  }

  const answer = answerText(out);
  // An empty or malformed answer still goes to the page, which asks again with what was wrong,
  // but it is not a plan: only an answer the page can read is charged to the license.
  const parsed = readAnswer(answer);
  const usable = parsed.kind !== 'error';
  // A pack's plan is counted only after Polar accepts it. If another tab took the last one, the
  // cost stays in the pool and /api/stats does not call it a delivered plan.
  const countNow = usable && !freeRetry && hold?.kind !== 'pack';
  const usage = usageOf(out);
  await settle(reservation, Math.min(1, costOf(model, usage.input, usage.output)), countNow ? {} : { plan: false });
  let license: LicenseCheck | undefined = retryLicense;
  if (key && hold && !freeRetry) {
    try {
      license = await settlePlan(env, budget, key, hold, usable, fetcher);
    } catch (err) {
      // A pack whose last plan another tab took meanwhile, or Polar unreachable: the answer is not given.
      return licenseFail(err);
    }
    if (usable && hold.kind === 'pack') {
      try {
        await budget.fetch('https://budget/charge', { method: 'POST', body: JSON.stringify({ usd: 0, pool, month: reservation.month, day: reservation.day }) });
      } catch { /* Polar already counted the plan; the daily stat is the smaller loss */ }
    }
  }
  // One free correction, armed only for a recipe that itself counted. The correction does not arm another.
  if (usable && !freeRetry && hold && parsed.kind === 'recipe') {
    const text = assistantHistoryText(answer);
    if (text.length <= LIMITS.historyChars) {
      try {
        await budget.fetch(`https://budget/arm/${hold.hash}`, { method: 'POST', body: JSON.stringify({ retryOf: await sha256Hex(text) }) });
      } catch { /* a missed arm means the correction counts; it never makes an extra free plan */ }
    }
  }
  return json({ answer, model: MODELS[model].name, promptVersion: PROMPT_VERSION, ...(license ? { license: { kind: license.kind, ...(license.left !== undefined ? { left: license.left } : {}) } } : {}) });
}
