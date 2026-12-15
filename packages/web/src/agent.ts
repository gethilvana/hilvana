/**
 * The integrated agent, page side (docs/agente-integrado.md, PRD F-12).
 *
 * The page sends /api/plan the person's request and, per file, an alias (or its real name, if the
 * person turns off "hide names"), kind, page count, size and whether it is scanned or protected. Never document bytes, text or passwords.
 * The answer is a recipe, a question or "unsupported"; recipes are checked with plan() on the real
 * files before anything is shown, and run in the browser like any other tool.
 */
import { PROMPT_VERSION, aliasInputs, assistantHistoryText, engineRejection, readAnswer, type PlannerInput } from '@hilvana/recipes/planner';

export { PROMPT_VERSION };

/** Free plans per month in this browser (docs/cobro.md). A guide, not a lock: the global cap in the Worker is the real one (D20). */
export const MONTHLY_PLANS = 20;
export const REQUEST_CHARS = 500;
/** Must match LIMITS.historyChars in packages/worker/src/plan.ts. */
const HISTORY_CHARS = 2_000;
const TIMEOUT_MS = 45_000;

const QUOTA_STORE = 'hilvana.agentPlans';

export type Turn = { role: 'assistant' | 'user'; content: string };

/** Why a plan could not be asked for, as the person should read it. */
export type AgentProblem = 'OFF' | 'RATE_LIMITED' | 'BUDGET' | 'BUDGET_DAY' | 'RELOAD' | 'UNAVAILABLE' | 'OFFLINE' | 'BAD_ANSWER'
  | 'LICENSE_INVALID' | 'LICENSE_EMPTY' | 'LICENSE_CHECK' | 'FAIR_USE';

export class AgentError extends Error {
  readonly problem: AgentProblem;
  constructor(problem: AgentProblem, detail = '') {
    super(detail || problem);
    this.name = 'AgentError';
    this.problem = problem;
  }
}

export { agentVisible, testKey } from './agent-switch';
import { storage, testKey } from './agent-switch';
import { licenseKey, type LicenseStatus } from './license';

/* ------------------------------------------------------------------ monthly guide */

const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function plansUsed(now = new Date()): number {
  try {
    const saved = JSON.parse(storage()?.getItem(QUOTA_STORE) ?? 'null') as { month?: string; used?: number } | null;
    return saved?.month === monthOf(now) && Number.isInteger(saved.used) ? Math.max(0, saved.used!) : 0;
  } catch { return 0; }
}

export function countPlan(now = new Date()): number {
  const used = plansUsed(now) + 1;
  try { storage()?.setItem(QUOTA_STORE, JSON.stringify({ month: monthOf(now), used })); } catch { /* private mode: the guide just doesn't count */ }
  return used;
}

/* ------------------------------------------------------------------ what is sent */

/** What the page knows about a file. Only these fields become a PlannerInput. */
export interface FileFacts {
  name: string;
  kind: 'pdf' | 'word' | 'image';
  pages?: number;
  bytes: number;
  scanned?: boolean;
  protection?: 'none' | 'permissions' | 'password';
}

export function plannerInputs(files: readonly FileFacts[]): PlannerInput[] {
  return files.map((f) => ({
    name: f.name,
    kind: f.kind,
    ...(f.pages !== undefined ? { pages: f.pages } : {}),
    sizeKB: Math.max(1, Math.round(f.bytes / 1024)),
    ...(f.scanned ? { scanned: true } : {}),
    ...(f.protection && f.protection !== 'none' ? { protected: f.protection } : {}),
  }));
}

/** One conversation: the request, the files as sent, and up to two earlier exchanges. */
export interface Conversation {
  request: string;
  inputs: PlannerInput[];
  history: Turn[];
  /** Maps aliases back to real names when "hide names" is on (the default, D19). */
  restore: (recipe: unknown) => unknown;
  /** Swaps real names for their aliases in text sent back to the model, such as the engine's objections. */
  conceal: (text: string) => string;
}

export function startConversation(request: string, files: readonly FileFacts[], hideNames: boolean): Conversation {
  const inputs = plannerInputs(files);
  if (!hideNames) return { request: request.trim().slice(0, REQUEST_CHARS), inputs, history: [], restore: (r) => r, conceal: (t) => t };
  const aliased = aliasInputs(inputs);
  return { request: request.trim().slice(0, REQUEST_CHARS), inputs: aliased.inputs, history: [], restore: aliased.restore, conceal: aliased.conceal };
}

const clip = (text: string) => (text.length <= HISTORY_CHARS ? text : `${text.slice(0, HISTORY_CHARS - 1)}…`);

/** The model's last answer, compact, so the next turn knows what it said. Left out if it would not fit whole. */
function assistantTurn(raw: string): Turn[] {
  const text = assistantHistoryText(raw);
  return text && text.length <= HISTORY_CHARS ? [{ role: 'assistant', content: text }] : [];
}

/** After a question: the model's question and the person's reply. */
export function withReply(c: Conversation, raw: string, reply: string): Conversation {
  return { ...c, history: [...c.history, ...assistantTurn(raw), { role: 'user' as const, content: clip(reply.trim()) }].slice(-4) };
}

/**
 * After the engine rejects a recipe: the recipe and the engine's messages (in English, about names,
 * steps and page numbers; they carry nothing from inside the documents). The engine checked the real
 * files, so its messages name them: with hidden names they go back with the aliases instead.
 * Used once per request.
 */
export function withIssues(c: Conversation, raw: string, issues: readonly string[]): Conversation {
  const content = clip(engineRejection(issues.map((i) => c.conceal(i))));
  return { ...c, history: [...c.history, ...assistantTurn(raw), { role: 'user' as const, content }].slice(-4) };
}

/** Exactly what goes to /api/plan. Kept in one place so the privacy test can check it. */
export function requestBody(c: Conversation) {
  return { request: c.request, inputs: c.inputs, promptVersion: PROMPT_VERSION, ...(c.history.length ? { history: c.history } : {}) };
}

/* ------------------------------------------------------------------ asking */

export interface Answer {
  /** The model's raw text, kept for the next turn. */
  raw: string;
  answer: ReturnType<typeof readAnswer>;
  model: string;
  /** With a license: its kind and the plans left after this one. */
  license?: LicenseStatus;
}

const PROBLEMS: Record<number, AgentProblem> = { 404: 'OFF', 409: 'RELOAD', 429: 'RATE_LIMITED' };

export async function askPlan(c: Conversation, fetcher: typeof fetch = fetch): Promise<Answer> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const key = testKey();
  if (key) headers['x-hilvana-test-key'] = key;
  const license = licenseKey();
  if (license) headers['x-hilvana-license'] = license;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetcher('./api/plan', { method: 'POST', headers, body: JSON.stringify(requestBody(c)), signal: abort.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch (err) {
    throw new AgentError(abort.signal.aborted ? 'UNAVAILABLE' : 'OFFLINE', String(err));
  } finally {
    clearTimeout(timer);
  }
  let body: Record<string, unknown> = {};
  try { body = await res.json(); } catch { /* handled below */ }
  if (!res.ok) {
    if (res.status === 503 && (body.error === 'BUDGET' || body.error === 'BUDGET_DAY')) throw new AgentError(body.error);
    for (const p of ['LICENSE_INVALID', 'LICENSE_EMPTY', 'LICENSE_CHECK', 'FAIR_USE'] as const) if (body.error === p) throw new AgentError(p);
    throw new AgentError(PROBLEMS[res.status] ?? 'UNAVAILABLE', String(body.error ?? res.status));
  }
  const raw = typeof body.answer === 'string' ? body.answer : '';
  const lic = body.license as Record<string, unknown> | undefined;
  const status: LicenseStatus | undefined = lic && (lic.kind === 'pro' || lic.kind === 'pack')
    ? { kind: lic.kind, ...(typeof lic.left === 'number' ? { left: lic.left } : {}) }
    : undefined;
  return { raw, answer: readAnswer(raw), model: typeof body.model === 'string' ? body.model : '', ...(status ? { license: status } : {}) };
}

/** Puts the password typed on this device into the recipe's protect step, only at run time. */
export function withPassword(recipe: { steps: Record<string, unknown>[] }, password: string) {
  return { ...recipe, steps: recipe.steps.map((s) => (s.op === 'protect' && !s.password ? { ...s, password } : s)) };
}
