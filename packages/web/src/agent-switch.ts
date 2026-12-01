/**
 * Whether the integrated agent shows, kept apart from agent.ts so the page can decide without
 * loading the planner contract (it brings the whole recipe schema).
 */
const KEY_STORE = 'hilvana.agentKey';

export function storage(): Storage | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/**
 * The key for the Worker's test mode (AGENT_ENABLED = "test"), kept only in this browser. Set it in
 * the console to try the agent in production before it is on for everyone:
 *   localStorage.setItem('hilvana.agentKey', '…')
 */
export function testKey(): string | null {
  try { return storage()?.getItem(KEY_STORE) || null; } catch { return null; }
}

/** The tool shows when the build turns it on (VITE_AGENT=true) or this browser holds the test key. */
export function agentVisible(): boolean {
  return import.meta.env?.VITE_AGENT === 'true' || !!testKey();
}
