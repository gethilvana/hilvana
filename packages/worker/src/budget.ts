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

interface DurableState {
  storage: { get<T>(key: string): Promise<T | undefined>; put(key: string, value: unknown): Promise<void> };
}

/**
 * One Durable Object holds the total spent per month (only totals: no request, person or address).
 * GET /spent → { month, spent }. POST /charge { usd } → { month, spent }.
 */
export class Budget {
  constructor(private readonly state: DurableState, _env?: unknown, private readonly now: () => Date = () => new Date()) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const month = monthOf(this.now());
    const key = `spent:${month}`;
    if (request.method === 'GET' && url.pathname === '/spent') {
      return Response.json({ month, spent: (await this.state.storage.get<number>(key)) ?? 0 });
    }
    if (request.method === 'POST' && url.pathname === '/charge') {
      const { usd } = (await request.json()) as { usd?: unknown };
      if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0 || usd > 1) return new Response('bad charge', { status: 400 });
      // The object's input and output gates keep this read and write from interleaving with another charge.
      const spent = ((await this.state.storage.get<number>(key)) ?? 0) + usd;
      await this.state.storage.put(key, spent);
      return Response.json({ month, spent });
    }
    return new Response('not found', { status: 404 });
  }
}
