// The monthly spending cap of the integrated agent (docs/agente-integrado.md, section 4; decision
// D21). Cloudflare has no hard cap for Workers AI, so this counter is the only real protection:
// when it cannot answer, the agent does not call the model.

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

interface DurableState {
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<boolean>;
    list?<T>(opts: { prefix: string }): Promise<Map<string, T>>;
  };
}

/** What the counter keeps about a license: its SHA-256 (never the key), its kind, and plans this month. */
export interface LicenseRecord { kind: 'pro' | 'pack'; checkedAt: number; month?: string; used?: number }

/**
 * One Durable Object holds, per month, the total spent in each pool, and per day how many plans
 * were made (only counts: no request, person or address). Licenses are kept by hash.
 *   GET  /spent?pool=free|paid            → { month, spent }
 *   POST /charge { usd, pool, plan? }    → { month, spent }   (also counts one plan for the day, unless plan is false)
 *   GET  /license/<hash>                  → LicenseRecord | 404
 *   PUT  /license/<hash> { kind }         → records a successful check
 *   POST /use/<hash> { limit }            → { month, used } after counting one plan this month, 429 at the limit
 *   POST /unuse/<hash> { month }          → { used } after giving back a plan counted in that month (the answer failed)
 *   DELETE /license/<hash>                → forgets a license (the person asked, from the web)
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
    if (request.method === 'POST' && url.pathname === '/charge') {
      const { usd, pool: p, plan } = (await request.json()) as { usd?: unknown; pool?: unknown; plan?: unknown };
      if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0 || usd > 1) return new Response('bad charge', { status: 400 });
      const into: Pool = p === 'paid' ? 'paid' : 'free';
      // The object's input and output gates keep these reads and writes from interleaving with another charge.
      const spent = ((await store.get<number>(spentKey(into, month))) ?? 0) + usd;
      await store.put(spentKey(into, month), spent);
      // A call whose answer was unusable still cost money, but it is not a plan.
      if (plan === false) return Response.json({ month, spent });
      const dayKey = `plans:${dayOf(now)}:${into}`;
      await store.put(dayKey, ((await store.get<number>(dayKey)) ?? 0) + 1);
      return Response.json({ month, spent });
    }
    const lic = url.pathname.match(/^\/(license|use|unuse)\/([0-9a-f]{64})$/);
    if (lic) {
      const key = `license:${lic[2]}`;
      const rec = await store.get<LicenseRecord>(key);
      if (lic[1] === 'license' && request.method === 'GET') return rec ? Response.json(rec) : new Response('unknown', { status: 404 });
      if (lic[1] === 'license' && request.method === 'DELETE') {
        await store.delete(key);
        return new Response(null, { status: 204 });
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
      const days: Record<string, { free: number; paid: number; errors?: Record<string, number> }> = {};
      for (let i = 30; i >= 0; i--) {
        const d = dayOf(new Date(now.getTime() - i * 86_400_000));
        const errors = await store.get<Record<string, number>>(`errors:${d}`);
        days[d] = { free: (await store.get<number>(`plans:${d}:free`)) ?? 0, paid: (await store.get<number>(`plans:${d}:paid`)) ?? 0, ...(errors ? { errors } : {}) };
      }
      return Response.json({ month, days });
    }
    return new Response('not found', { status: 404 });
  }
}
