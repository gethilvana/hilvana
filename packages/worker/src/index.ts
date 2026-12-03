// The Cloudflare Worker behind pdf.jorgegrajales.dev. Static files are served by Cloudflare
// directly; only /api/* reaches this code (assets.run_worker_first in wrangler.jsonc).
import { handleLicense, handlePlan, handleStats, json, type Env } from './plan.js';

export { Budget } from './budget.js';

export default {
  async fetch(request: Request, env: Env & { ASSETS?: { fetch(request: Request): Promise<Response> } }): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/plan') return handlePlan(request, env);
    if (pathname === '/api/license') return handleLicense(request, env);
    if (pathname === '/api/stats') return handleStats(request, env);
    if (pathname.startsWith('/api/')) return json({ error: 'NOT_FOUND' }, 404);
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
  },
};
