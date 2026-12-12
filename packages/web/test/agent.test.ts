import { beforeEach, describe, expect, it } from 'vitest';
import { PROMPT_VERSION } from '@hilvana/recipes/planner';
import {
  AgentError, MONTHLY_PLANS, askPlan, countPlan, plannerInputs, plansUsed, requestBody, startConversation, withIssues, withPassword, withReply, type FileFacts,
} from '../src/agent';
import { agentVisible } from '../src/agent-switch';

// A localStorage for Node, reset before each test.
const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
});
beforeEach(() => store.clear());

const files: FileFacts[] = [
  { name: 'contrato Juan Pérez.pdf', kind: 'pdf', pages: 12, bytes: 860_000, protection: 'none' },
  { name: 'escaneo.pdf', kind: 'pdf', pages: 5, bytes: 6_400_000, scanned: true, protection: 'password' },
  { name: 'firma.png', kind: 'image', pages: 1, bytes: 300 },
];

function fakeFetch(status: number, body: unknown, seen?: { url?: string; init?: RequestInit }) {
  return (async (url: string, init?: RequestInit) => {
    if (seen) Object.assign(seen, { url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
}

describe('what the agent sends', () => {
  it('keeps only name, kind, pages, size, scanned and protection', () => {
    expect(plannerInputs(files)).toEqual([
      { name: 'contrato Juan Pérez.pdf', kind: 'pdf', pages: 12, sizeKB: 840 },
      { name: 'escaneo.pdf', kind: 'pdf', pages: 5, sizeKB: 6250, scanned: true, protected: 'password' },
      { name: 'firma.png', kind: 'image', pages: 1, sizeKB: 1 },
    ]);
  });

  it('sends the request, the inputs and the prompt version; nothing else', () => {
    const body = requestBody(startConversation('  une todo  ', files, false));
    expect(Object.keys(body).sort()).toEqual(['inputs', 'promptVersion', 'request']);
    expect(body).toMatchObject({ request: 'une todo', promptVersion: PROMPT_VERSION });
  });

  it('cuts the request at 500 characters, as the Worker requires', () => {
    expect(requestBody(startConversation('x'.repeat(900), files, false)).request).toHaveLength(500);
  });

  it('hides names behind aliases and maps them back in the recipe (D19)', () => {
    const c = startConversation('pon la firma en el contrato', files, true);
    expect(c.inputs.map((i) => i.name)).toEqual(['file-1.pdf', 'file-2.pdf', 'file-3.png']);
    expect(JSON.stringify(requestBody(c))).not.toContain('Juan');
    const recipe = c.restore({ version: 1, steps: [{ op: 'merge', files: ['file-1.pdf'] }, { op: 'sign', image: 'file-3.png' }] });
    expect(recipe).toEqual({ version: 1, steps: [{ op: 'merge', files: ['contrato Juan Pérez.pdf'] }, { op: 'sign', image: 'firma.png' }] });
  });

  it('sends the engine\'s objections back with aliases, never the real names', () => {
    const c = withIssues(startConversation('pon la firma', files, true), '{"recipe":{"version":1,"steps":[{"op":"sign","image":"file-1.pdf"}]}}',
      ['"contrato Juan Pérez.pdf" must be a PNG or JPEG image.']);
    const sent = JSON.stringify(requestBody(c));
    expect(sent).not.toContain('Juan');
    expect(c.history.at(-1)!.content).toContain('"file-1.pdf" must be a PNG or JPEG image.');
  });

  it('with names shown, sends the engine\'s objections as they are', () => {
    const c = withIssues(startConversation('pon la firma', files, false), '{}', ['"contrato Juan Pérez.pdf" must be a PNG or JPEG image.']);
    expect(c.history.at(-1)!.content).toContain('contrato Juan Pérez.pdf');
  });
});

describe('the conversation', () => {
  const question = '{"question": "¿Qué páginas quieres quitar?"}';

  it('after a question, sends the question and the reply', () => {
    const c = withReply(startConversation('quita páginas', files, false), question, ' la 2 ');
    expect(requestBody(c).history).toEqual([
      { role: 'assistant', content: '{"question":"¿Qué páginas quieres quitar?"}' },
      { role: 'user', content: 'la 2' },
    ]);
  });

  it('after a rejected recipe, sends the recipe and the engine\'s messages once', () => {
    const raw = 'Here you go: ```json\n{"recipe": {"version": 1, "steps": [{"op": "remove", "pages": "20"}]}}\n```';
    const c = withIssues(startConversation('quita la 20', files, false), raw, ['Step 1: page 20 does not exist (the document has 12 pages).']);
    const history = requestBody(c).history!;
    expect(history[0]).toEqual({ role: 'assistant', content: '{"recipe":{"version":1,"steps":[{"op":"remove","pages":"20"}]}}' });
    expect(history[1]!.content).toContain('- Step 1: page 20 does not exist');
  });

  it('never exceeds the Worker\'s limits: 4 turns of at most 2,000 characters', () => {
    let c = startConversation('x', files, false);
    for (let i = 0; i < 4; i++) c = withReply(c, '{"question":"?"}', 'y'.repeat(5_000));
    c = withIssues(c, `{"recipe": {"version": 1, "steps": [], "pad": "${'z'.repeat(3_000)}"}}`, ['a'.repeat(3_000)]);
    const history = requestBody(c).history!;
    expect(history.length).toBeLessThanOrEqual(4);
    for (const t of history) expect(t.content.length).toBeLessThanOrEqual(2_000);
  });

  it('puts the password typed on the device into protect, only when asked to run', () => {
    const recipe = { version: 1 as const, steps: [{ op: 'merge' }, { op: 'protect' }] };
    expect(withPassword(recipe, 's3creta').steps[1]).toEqual({ op: 'protect', password: 's3creta' });
    expect(recipe.steps[1]).toEqual({ op: 'protect' });
  });
});

describe('asking /api/plan', () => {
  const c = startConversation('une todo', files, false);

  it('posts to its own site, without cookies, and reads the answer', async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const res = await askPlan(c, fakeFetch(200, { answer: '{"recipe":{"version":1,"steps":[{"op":"merge"}]}}', model: 'gpt-oss-120b', promptVersion: PROMPT_VERSION }, seen));
    expect(seen.url).toBe('./api/plan');
    expect(seen.init).toMatchObject({ method: 'POST', credentials: 'omit' });
    expect(res).toMatchObject({ model: 'gpt-oss-120b', answer: { kind: 'recipe', passwordOnDevice: false } });
    expect((seen.init!.headers as Record<string, string>)['x-hilvana-test-key']).toBeUndefined();
  });

  it('sends the test key only when this browser holds one', async () => {
    localStorage.setItem('hilvana.agentKey', 'k-123');
    expect(agentVisible()).toBe(true);
    const seen: { init?: RequestInit } = {};
    await askPlan(c, fakeFetch(200, { answer: '{"question":"?"}' }, seen));
    expect((seen.init!.headers as Record<string, string>)['x-hilvana-test-key']).toBe('k-123');
  });

  it('turns the Worker\'s errors into problems the person can act on', async () => {
    const problem = (status: number, error: string) => askPlan(c, fakeFetch(status, { error })).catch((e: AgentError) => e.problem);
    expect(await problem(404, 'NOT_FOUND')).toBe('OFF');
    expect(await problem(409, 'PROMPT_VERSION')).toBe('RELOAD');
    expect(await problem(429, 'RATE_LIMITED')).toBe('RATE_LIMITED');
    expect(await problem(503, 'BUDGET')).toBe('BUDGET');
    expect(await problem(503, 'BUDGET_DAY')).toBe('BUDGET_DAY');
    expect(await problem(503, 'UNAVAILABLE')).toBe('UNAVAILABLE');
    expect(await askPlan(c, (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch).catch((e: AgentError) => e.problem)).toBe('OFFLINE');
  });
});

describe('the monthly guide', () => {
  it('counts plans per month in this browser and starts again next month', () => {
    const nov = new Date(2026, 10, 30), dec = new Date(2026, 11, 1);
    for (let i = 0; i < 3; i++) countPlan(nov);
    expect(plansUsed(nov)).toBe(3);
    expect(plansUsed(dec)).toBe(0);
    expect(MONTHLY_PLANS).toBe(20);
  });

  it('ignores a damaged counter', () => {
    localStorage.setItem('hilvana.agentPlans', '{nope');
    expect(plansUsed()).toBe(0);
  });
});
