// The spending caps of the integrated agent (docs/agente-integrado.md, section 4; decision D21, and the daily
// share Jorge chose on 11 December 2026). Cloudflare has no hard cap for Workers AI, so this counter is the only real protection:
// when it cannot answer, the agent does not call the model. Each call reserves its worst-case cost
// before the model runs, and the reservation is settled with the real cost afterwards.

/** Models the router can pick, with Workers AI prices in USD per million tokens (input, output). */
export const MODELS = {
  main: { id: '@cf/openai/gpt-oss-120b', name: 'gpt-oss-120b', price: [0.35, 0.75] },
  saver: { id: '@cf/openai/gpt-oss-20b', name: 'gpt-oss-20b', price: [0.2, 0.3] },
} as const;
export type ModelKey = keyof typeof MODELS;

/** 120b below `switchAt` of the cap, 20b up to the cap, then paused until next month. */
export function chooseModel(spent: number, cap: number, switchAt: number): ModelKey | 'paused' {
  if (!(cap > 0) || spent >= cap) return 'paused';
  return spent < cap * switchAt ? 'main' : 'saver';
}

/** Cost of one call. The daily free Neurons are not subtracted: the counter errs on the safe side. */
export function costOf(model: ModelKey, inputTokens: number, outputTokens: number): number {
  const [pin, pout] = MODELS[model].price;
  return (Math.max(0, inputTokens) * pin + Math.max(0, outputTokens) * pout) / 1e6;
}

/** "2026-11": the month the spending counts toward, in UTC. */
export const monthOf = (date: Date) => date.toISOString().slice(0, 7);

/** Free plans and plans paid with a license draw on separate caps: running out of the free one never stops a customer. */
export type Pool = 'free' | 'paid';
const spentKey = (pool: Pool, month: string) => (pool === 'free' ? `spent:${month}` : `spent:paid:${month}`);

/** "2026-11-28": the day plans are counted under, in UTC. */
export const dayOf = (date: Date) => date.toISOString().slice(0, 10);

/** Days left in the month, today included (UTC). */
export function daysLeft(date: Date): number {
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  return last - date.getUTCDate() + 1;
}

/**
 * Today's share of the free pool (Jorge's choice, 11 December 2026: "acumulable"): what was left of the month when the day
 * began, split evenly over the days left. A day that spends less leaves more for the days after;
 * a burst can only take today's share, so the free assistant comes back tomorrow.
 */
export function dailyAllowance(cap: number, spentMonth: number, spentToday: number, date: Date): number {
  if (!(cap > 0)) return 0;
  return Math.max(0, cap - (spentMonth - spentToday)) / daysLeft(date);
}

/** Workers AI failing in a row: after `failures` failed calls the agent stops calling it for `coolMs`. */
export const BREAKER = { failures: 5, coolMs: 60_000 };
interface BreakerState { failures: number; openUntil: number }

const SPENT_TODAY = (day: string) => `spent:day:${day}`;
const MONTH = /^\d{4}-\d{2}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const usdOk = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

interface DurableState {
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<boolean>;
    list?<T>(opts: { prefix: string }): Promise<Map<string, T>>;
  };
}

/**
 * What the counter keeps about a license: its SHA-256 (never the key), its kind, and plans this month.
 * `checkedAt` is the cached Polar check. Deleting this browser's data drops it and keeps `used`,
 * so the same key cannot start the month over. `retryOf` is the one free correction of a recipe.
 */
export interface LicenseRecord { kind: 'pro' | 'pack'; checkedAt?: number; month?: string; used?: number; retryOf?: string }

/**
 * One Durable Object holds, per month, the total spent in each pool, per day what the free pool
 * spent and how many plans were made (only counts: no request, person or address). Licenses are
 * kept by hash.
 *   GET  /spent?pool=free|paid            → { month, spent }
 *   POST /reserve { usd, pool, cap }      → { month, day } after adding usd to the pool (and, for
 *                                            free, to today); 409 { limit: 'month'|'day'|'breaker' }
 *   POST /charge { usd, pool, plan?, reserved?, month?, day?, failed? }
 *                                         → { month, spent }: adds usd minus what was reserved, in the
 *                                           reservation's month and day. Counts one plan for the day,
 *                                           unless plan is false or the call failed. A failed call
 *                                           counts toward the breaker; any answer resets it.
 *   GET  /license/<hash>                  → LicenseRecord | 404
 *   PUT  /license/<hash> { kind }         → records a successful check
 *   POST /use/<hash> { limit }            → { month, used } after counting one plan this month, 429 at the limit
 *   POST /unuse/<hash> { month }          → { used } after giving back a plan counted in that month (the answer failed)
 *   POST /arm/<hash> { retryOf }          → remembers one recipe the engine may correct for free
 *   POST /retry/<hash> { retryOf }        → { ok } and forgets that recipe, once
 *   DELETE /license/<hash>                → drops the cached Polar check; keeps the month's count
 *   POST /error { code }                  → counts one error of that kind today (no request, no person)
 *   GET  /stats                           → plans per day and pool, and errors per day and kind, last 31 days
 */
export class Budget {
  constructor(private readonly state: DurableState, _env?: unknown, private readonly now: () => Date = () => new Date()) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = this.now();
    const month = monthOf(now);
    const store = this.state.storage;
    const pool: Pool = url.searchParams.get('pool') === 'paid' ? 'paid' : 'free';
    if (request.method === 'GET' && url.pathname === '/spent') {
      return Response.json({ month, spent: (await store.get<number>(spentKey(pool, month))) ?? 0 });
    }
    if (request.method === 'POST' && url.pathname === '/reserve') {
      const { usd, pool: p, cap } = (await request.json()) as { usd?: unknown; pool?: unknown; cap?: unknown };
      if (!usdOk(usd) || typeof cap !== 'number' || !Number.isFinite(cap)) return new Response('bad reserve', { status: 400 });
      const into: Pool = p === 'paid' ? 'paid' : 'free';
      // The object's input and output gates keep these reads and writes from interleaving with another call.
      const breaker = (await store.get<BreakerState>('breaker')) ?? { failures: 0, openUntil: 0 };
      if (breaker.openUntil > now.getTime()) return Response.json({ limit: 'breaker' }, { status: 409 });
      const spent = (await store.get<number>(spentKey(into, month))) ?? 0;
      if (spent + usd > cap) return Response.json({ limit: 'month' }, { status: 409 });
      const day = dayOf(now);
      if (into === 'free') {
        const today = (await store.get<number>(SPENT_TODAY(day))) ?? 0;
        if (today + usd > dailyAllowance(cap, spent, today, now)) return Response.json({ limit: 'day' }, { status: 409 });
        await store.put(SPENT_TODAY(day), today + usd);
      }
      await store.put(spentKey(into, month), spent + usd);
      return Response.json({ month, day });
    }
    if (request.method === 'POST' && url.pathname === '/charge') {
      const b = (await request.json()) as { usd?: unknown; pool?: unknown; plan?: unknown; reserved?: unknown; month?: unknown; day?: unknown; failed?: unknown };
      if (!usdOk(b.usd) || (b.reserved !== undefined && !usdOk(b.reserved))) return new Response('bad charge', { status: 400 });
      const into: Pool = b.pool === 'paid' ? 'paid' : 'free';
      // Settle in the month and day the reservation was made in, so a call across midnight is not lost.
      const inMonth = typeof b.month === 'string' && MONTH.test(b.month) ? b.month : month;
      const inDay = typeof b.day === 'string' && DAY.test(b.day) ? b.day : dayOf(now);
      const delta = b.usd - ((b.reserved as number | undefined) ?? 0);
      const spent = Math.max(0, ((await store.get<number>(spentKey(into, inMonth))) ?? 0) + delta);
      await store.put(spentKey(into, inMonth), spent);
      if (into === 'free') await store.put(SPENT_TODAY(inDay), Math.max(0, ((await store.get<number>(SPENT_TODAY(inDay))) ?? 0) + delta));
      const breaker = (await store.get<BreakerState>('breaker')) ?? { failures: 0, openUntil: 0 };
      if (b.failed === true) {
        // Opens after BREAKER.failures failed calls in a row. Once it closes again, one more failure
        // reopens it at once; one answer resets the count.
        const failures = breaker.failures + 1;
        const open = failures >= BREAKER.failures;
        await store.put('breaker', { failures: open ? BREAKER.failures - 1 : failures, openUntil: open ? now.getTime() + BREAKER.coolMs : breaker.openUntil });
        return Response.json({ month: inMonth, spent });
      }
      if (breaker.failures > 0) await store.put('breaker', { failures: 0, openUntil: 0 });
      // A call whose answer was unusable still cost money, but it is not a plan.
      if (b.plan === false) return Response.json({ month: inMonth, spent });
      const dayKey = `plans:${dayOf(now)}:${into}`;
      await store.put(dayKey, ((await store.get<number>(dayKey)) ?? 0) + 1);
      return Response.json({ month: inMonth, spent });
    }
    const lic = url.pathname.match(/^\/(license|use|unuse|arm|retry)\/([0-9a-f]{64})$/);
    if (lic) {
      const key = `license:${lic[2]}`;
      const rec = await store.get<LicenseRecord>(key);
      const retryOf = async () => {
        const { retryOf: token } = (await request.json()) as { retryOf?: unknown };
        return typeof token === 'string' && /^[0-9a-f]{64}$/.test(token) ? token : null;
      };
      if (lic[1] === 'license' && request.method === 'GET') return rec ? Response.json(rec) : new Response('unknown', { status: 404 });
      if (lic[1] === 'license' && request.method === 'DELETE') {
        // The hash is the key the count is stored under. Dropping it would let the same key start
        // the month over. What can go is the cached check, not the plans already used.
        if (!rec) return new Response(null, { status: 204 });
        const kept: LicenseRecord = { kind: rec.kind };
        if (rec.month !== undefined) kept.month = rec.month;
        if (rec.used !== undefined) kept.used = rec.used;
        if (rec.retryOf) kept.retryOf = rec.retryOf;
        await store.put(key, kept);
        return new Response(null, { status: 204 });
      }
      if (lic[1] === 'arm' && request.method === 'POST') {
        const token = await retryOf();
        if (!token) return new Response('bad retry', { status: 400 });
        if (!rec) return new Response('unknown', { status: 404 });
        await store.put(key, { ...rec, retryOf: token });
        return new Response(null, { status: 204 });
      }
      if (lic[1] === 'retry' && request.method === 'POST') {
        const token = await retryOf();
        if (!token) return new Response('bad retry', { status: 400 });
        if (!rec || rec.retryOf !== token) return Response.json({ ok: false });
        const next: LicenseRecord = { ...rec };
        delete next.retryOf;
        await store.put(key, next);
        return Response.json({ ok: true });
      }
      if (lic[1] === 'license' && request.method === 'PUT') {
        const { kind } = (await request.json()) as { kind?: unknown };
        if (kind !== 'pro' && kind !== 'pack') return new Response('bad kind', { status: 400 });
        await store.put(key, { ...rec, kind, checkedAt: now.getTime() });
        return new Response(null, { status: 204 });
      }
      if (lic[1] === 'use' && request.method === 'POST') {
        const { limit } = (await request.json()) as { limit?: unknown };
        if (typeof limit !== 'number' || !(limit > 0)) return new Response('bad limit', { status: 400 });
        const used = rec?.month === month ? rec.used ?? 0 : 0;
        if (used >= limit) return Response.json({ used }, { status: 429 });
        await store.put(key, { kind: rec?.kind ?? 'pro', checkedAt: rec?.checkedAt ?? 0, month, used: used + 1 });
        return Response.json({ month, used: used + 1 });
      }
      if (lic[1] === 'unuse' && request.method === 'POST') {
        // Only a plan counted this same month is given back: a reservation from last month already
        // ended with the month, and a count never goes below zero.
        const { month: reserved } = (await request.json()) as { month?: unknown };
        if (typeof reserved !== 'string') return new Response('bad month', { status: 400 });
        if (!rec || rec.month !== month || reserved !== month || !(rec.used! > 0)) return Response.json({ used: rec?.month === month ? rec.used ?? 0 : 0 });
        await store.put(key, { ...rec, used: rec.used! - 1 });
        return Response.json({ used: rec.used! - 1 });
      }
    }
    if (request.method === 'POST' && url.pathname === '/error') {
      const { code } = (await request.json()) as { code?: unknown };
      // Only a short stable code: never a message, which could carry part of a request.
      if (typeof code !== 'string' || !/^[A-Z][A-Z0-9_]{1,39}$/.test(code)) return new Response('bad code', { status: 400 });
      const key = `errors:${dayOf(now)}`;
      const today = (await store.get<Record<string, number>>(key)) ?? {};
      today[code] = (today[code] ?? 0) + 1;
      await store.put(key, today);
      return new Response(null, { status: 204 });
    }
    if (request.method === 'GET' && url.pathname === '/stats') {
      const days: Record<string, { free: number; paid: number; spentFree?: number; errors?: Record<string, number> }> = {};
      for (let i = 30; i >= 0; i--) {
        const d = dayOf(new Date(now.getTime() - i * 86_400_000));
        const errors = await store.get<Record<string, number>>(`errors:${d}`);
        const spentFree = await store.get<number>(SPENT_TODAY(d));
        days[d] = {
          free: (await store.get<number>(`plans:${d}:free`)) ?? 0,
          paid: (await store.get<number>(`plans:${d}:paid`)) ?? 0,
          ...(spentFree !== undefined ? { spentFree } : {}),
          ...(errors ? { errors } : {}),
        };
      }
      return Response.json({ month, days });
    }
    return new Response('not found', { status: 404 });
  }
}
