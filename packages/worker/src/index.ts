// The Cloudflare Worker behind pdf.jorgegrajales.dev. Static files are served by Cloudflare
// directly; only /api/* reaches this code (assets.run_worker_first in wrangler.jsonc).
import { handleForget, handleLicense, handlePlan, handleStats, json, type Env } from './plan.js';

export { Budget } from './budget.js';

type Ctx = { waitUntil(p: Promise<unknown>): void };

/**
 * Counts one server error of a kind for today, so the owner can see when something breaks
 * (GET /api/stats). Only the stable code is kept: never the request, the address or a message.
 */
function countError(env: Env, code: string, ctx?: Ctx) {
  const done = env.BUDGET.get(env.BUDGET.idFromName('global'))
    .fetch('https://budget/error', { method: 'POST', body: JSON.stringify({ code }) })
    .then(() => undefined, () => undefined);
  if (ctx) ctx.waitUntil(done);
  return done;
}

/**
 * GET /api/health: for an outside uptime monitor. Answers 200 when the Worker runs and its storage
 * answers, 503 otherwise. Says nothing else.
 */
async function health(env: Env): Promise<Response> {
  try {
    const res = await env.BUDGET.get(env.BUDGET.idFromName('global')).fetch('https://budget/spent?pool=free');
    if (res.ok) return json({ ok: true });
  } catch { /* storage unreachable */ }
  return json({ ok: false }, 503);
}

async function route(request: Request, env: Env & { ASSETS?: { fetch(request: Request): Promise<Response> } }): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === '/api/plan') return handlePlan(request, env);
  if (pathname === '/api/license') return request.method === 'DELETE' ? handleForget(request, env) : handleLicense(request, env);
  if (pathname === '/api/stats') return handleStats(request, env);
  if (pathname === '/api/health') return health(env);
  if (pathname.startsWith('/api/')) return json({ error: 'NOT_FOUND' }, 404);
  return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
}

export default {
  async fetch(request: Request, env: Env & { ASSETS?: { fetch(request: Request): Promise<Response> } }, ctx?: Ctx): Promise<Response> {
    let res: Response;
    try {
      res = await route(request, env);
    } catch {
      await countError(env, 'EXCEPTION', ctx);
      return json({ error: 'INTERNAL' }, 500);
    }
    // Health checks report on themselves; counting them would only echo the monitor.
    if (res.status >= 500 && new URL(request.url).pathname.startsWith('/api/') && !request.url.endsWith('/api/health')) {
      let code = `HTTP_${res.status}`;
      try {
        const body = (await res.clone().json()) as { error?: unknown };
        if (typeof body.error === 'string') code = body.error;
      } catch { /* not JSON */ }
      await countError(env, code, ctx);
    }
    return res;
  },
};
