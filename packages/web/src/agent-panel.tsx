import { useEffect, useRef, useState } from 'preact/hooks';
import type { Lang } from '@hilvana/recipes';
import { dropUnasked } from '@hilvana/recipes/planner';
import {
  AgentError, MONTHLY_PLANS, REQUEST_CHARS, askPlan, countPlan, plansUsed, startConversation, withIssues, withPassword, withReply,
  type AgentProblem, type Conversation, type FileFacts,
} from './agent';
import type { Engine } from './engine';
import type { Doc } from './files';
import type { Strings } from './i18n';
import type { CheckedPlan } from './protocol';
import { checkLicense, forgetLicense, licenseKey, looksLikeKey, saveLicense, type LicenseProblem, type LicenseStatus } from './license';
import { OFFERS, hasOffers } from './offers';

/** What the page's main button needs: a recipe ready to run, or why not yet. */
export interface AgentReady {
  recipe: { version: 1; steps: Record<string, unknown>[]; [k: string]: unknown } | null;
  blocker: string | null;
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'asking' }
  | { kind: 'question'; text: string; conversation: Conversation; raw: string }
  | { kind: 'unsupported'; text: string }
  | { kind: 'plan'; plan: CheckedPlan; passwordOnDevice: boolean; model: string; filesKey: string; adjusted: string[]; dropped: string[] }
  | { kind: 'failed'; issues: string[] }
  | { kind: 'problem'; problem: AgentProblem };

/** Pages with almost no text among the first three mean a scan: the planner then suggests OCR. */
async function isScanned(doc: Doc): Promise<boolean | undefined> {
  const preview = doc.preview;
  if (!preview || doc.kind !== 'pdf') return undefined;
  const pages = Math.min(3, preview.pageCount);
  for (let n = 1; n <= pages; n++) if ((await preview.textLength(n)) >= 10) return false;
  return pages > 0;
}

async function factsOf(docs: Doc[]): Promise<FileFacts[]> {
  return Promise.all(docs.map(async (d) => ({
    name: d.name,
    kind: d.kind === 'word' ? 'word' as const : d.kind === 'image' ? 'image' as const : 'pdf' as const,
    pages: d.kind === 'image' ? 1 : d.info?.pageCount,
    bytes: d.size,
    scanned: await isScanned(d).catch(() => undefined),
    protection: d.info?.protection,
  })));
}

export function AgentPanel({ s, lang, engine, docs, onReady, onSave }: {
  s: Strings;
  lang: Lang;
  engine: Engine;
  /** Files ready to use, in the order shown. */
  docs: Doc[];
  onReady: (ready: AgentReady) => void;
  onSave: (name: string, recipe: unknown) => boolean;
}) {
  const a = s.agent;
  const l = s.license;
  const [request, setRequest] = useState('');
  const [hideNames, setHideNames] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [reply, setReply] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [used, setUsed] = useState(plansUsed);
  const [saved, setSaved] = useState<string | null>(null);
  const [license, setLicense] = useState<string | null>(licenseKey);
  const [status, setStatus] = useState<LicenseStatus | null>(null);
  const asking = useRef(0);
  const filesKey = docs.map((d) => d.id).join(',');
  const left = Math.max(0, MONTHLY_PLANS - used);
  // With a license the free guide does not apply: the Worker counts the plans.
  const canAsk = !!license || left > 0;

  // A saved license: ask how many plans it has left (this spends none).
  useEffect(() => {
    if (!license) return;
    let live = true;
    void checkLicense(license).then((r) => { if (live && typeof r !== 'string') setStatus(r); });
    return () => { live = false; };
  }, []);

  // Tell the page whether its main button can run, and with which recipe.
  useEffect(() => {
    if (phase.kind !== 'plan') return onReady({ recipe: null, blocker: a.needPlan });
    if (phase.filesKey !== filesKey) return onReady({ recipe: null, blocker: a.stale });
    if (phase.plan.destructiveSteps.length && !confirmed) return onReady({ recipe: null, blocker: a.needConfirm });
    const recipe = phase.plan.recipe as AgentReady['recipe'];
    if (phase.passwordOnDevice) {
      if (!password) return onReady({ recipe: null, blocker: a.needPassword });
      if (password !== password2) return onReady({ recipe: null, blocker: a.mismatch });
      return onReady({ recipe: withPassword(recipe!, password) as AgentReady['recipe'], blocker: null });
    }
    onReady({ recipe, blocker: null });
  }, [phase, filesKey, confirmed, password, password2, lang]);

  // Leaving the tool forgets the password.
  useEffect(() => () => { setPassword(''); setPassword2(''); }, []);

  /** One exchange with the planner, then the engine's check, with one retry when it rejects the recipe. */
  async function converse(conversation: Conversation) {
    const mine = ++asking.current;
    setPhase({ kind: 'asking' });
    setConfirmed(false);
    setSaved(null);
    if (!license) setUsed(countPlan());
    const files = docs.map((d) => ({ id: d.id, name: d.name }));
    try {
      let current = conversation;
      // What the engine objected to in the first plan, shown if the second one had to change it.
      let rejected: string[] = [];
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await askPlan(current);
        if (mine !== asking.current) return;
        if (res.license) setStatus(res.license);
        const answer = res.answer;
        if (answer.kind === 'question') return setPhase({ kind: 'question', text: answer.text, conversation: current, raw: res.raw });
        if (answer.kind === 'unsupported') return setPhase({ kind: 'unsupported', text: answer.text });
        let issuesEn: string[];
        let issues: string[];
        if (answer.kind === 'error') {
          issuesEn = [answer.error];
          issues = [a.problems.BAD_ANSWER];
        } else {
          // Steps nobody asked for (metadata removal on "compress as much as possible") are taken out here.
          const typed = [current.request, ...current.history.filter((t) => t.role === 'user').map((t) => t.content)].join('\n');
          const trimmed = dropUnasked(current.restore(answer.recipe), typed);
          const recipe = trimmed.recipe as AgentReady['recipe'];
          // A password asked for on the device is checked with a stand-in; the recipe kept has none.
          const probe = answer.passwordOnDevice && Array.isArray(recipe?.steps) ? withPassword(recipe!, 'stand-in password') : recipe;
          const checked = await engine.plan(probe, files, lang);
          if (mine !== asking.current) return;
          if (checked.ok) return setPhase({ kind: 'plan', plan: { ...checked, recipe }, passwordOnDevice: answer.passwordOnDevice, model: res.model, filesKey, adjusted: rejected, dropped: trimmed.dropped });
          issuesEn = checked.issuesEn;
          issues = checked.issues;
        }
        if (attempt === 1) return setPhase({ kind: 'failed', issues });
        rejected = issues;
        current = withIssues(current, res.raw, issuesEn);
      }
    } catch (err) {
      if (mine !== asking.current) return;
      setPhase({ kind: 'problem', problem: err instanceof AgentError ? err.problem : 'UNAVAILABLE' });
    }
  }

  async function ask() {
    if (!request.trim() || !docs.length || !canAsk) return;
    setReply('');
    void converse(startConversation(request, await factsOf(docs), hideNames));
  }

  function answer() {
    if (phase.kind !== 'question' || !reply.trim() || !canAsk) return;
    void converse(withReply(phase.conversation, phase.raw, reply));
    setReply('');
  }

  const busy = phase.kind === 'asking';
  return (
    <div class="agent">
      <div class="field">
        <label for="agent-request">{a.label}</label>
        <textarea id="agent-request" rows={3} maxLength={REQUEST_CHARS} value={request} placeholder={a.placeholder}
          aria-describedby="agent-request-hint" onInput={(e) => setRequest(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void ask(); } }} />
        <p class="hint" id="agent-request-hint">{a.sends} <span class="agent-count">{a.count(request.length)}</span></p>
      </div>

      <div class="agent-examples" role="group" aria-label={a.examplesLabel}>
        <span class="field-label">{a.examplesLabel}</span>
        {a.examples.map((ex) => <button key={ex} type="button" class="btn btn-quiet btn-small" onClick={() => setRequest(ex)}>{ex}</button>)}
      </div>

      <label class="check">
        <input type="checkbox" checked={hideNames} onChange={(e) => setHideNames(e.currentTarget.checked)} />
        <span>{a.hideNames}<span class="hint check-hint">{a.hideNamesHint}</span></span>
      </label>

      <div class="agent-ask">
        <button type="button" class="btn btn-thread" disabled={busy || !request.trim() || !docs.length || !canAsk} aria-busy={busy} onClick={ask}>
          {busy ? a.asking : phase.kind === 'plan' ? a.again : a.ask}
        </button>
        <p class="hint" role="status">{license ? l.status(status) : left > 0 ? a.quota(left) : a.quotaOut}</p>
      </div>

      {!license && left <= 0 && hasOffers() && <Offers s={s} />}
      {hasOffers() && (license || left > 0) && <p class="hint"><a class="link" href={s.pricingHref}>{s.priceLine}</a></p>}

      <LicenseBox s={s} license={license} status={status}
        onSaved={(key, st) => { saveLicense(key); setLicense(key); setStatus(st); }}
        onForget={() => { forgetLicense(); setLicense(null); setStatus(null); }} />

      <div aria-live="polite">
        {phase.kind === 'question' && (
          <form class="agent-box" onSubmit={(e) => { e.preventDefault(); answer(); }}>
            <h2>{a.question}</h2>
            <p class="agent-said">{phase.text}</p>
            <div class="field">
              <label for="agent-reply">{a.reply}</label>
              <input id="agent-reply" type="text" maxLength={REQUEST_CHARS} value={reply} autocomplete="off" onInput={(e) => setReply(e.currentTarget.value)} />
            </div>
            <button type="submit" class="btn btn-thread btn-small" disabled={!reply.trim() || !canAsk}>{a.send}</button>
          </form>
        )}

        {phase.kind === 'unsupported' && (
          <div class="agent-box">
            <h2>{a.unsupported}</h2>
            <p class="agent-said">{phase.text}</p>
            <p class="hint">{a.unsupportedHint}</p>
          </div>
        )}

        {phase.kind === 'failed' && (
          <div class="agent-box" role="alert">
            <p>{a.failed}</p>
            {phase.issues.length > 0 && <ul class="agent-issues">{phase.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
          </div>
        )}

        {phase.kind === 'problem' && <p class="error" role="alert">{a.problems[phase.problem]}</p>}

        {phase.kind === 'plan' && (
          <section class="agent-box agent-plan" aria-labelledby="agent-plan-title">
            <h2 id="agent-plan-title">{a.planTitle}</h2>
            {phase.dropped.length > 0 && <p class="hint" role="note">{a.droppedMetadata}</p>}
            {phase.adjusted.length > 0 && (
              <div class="agent-adjusted" role="note">
                <p>{a.adjusted}</p>
                <ul class="agent-issues">{phase.adjusted.map((i) => <li key={i}>{i}</li>)}</ul>
              </div>
            )}
            <ul class="agent-steps">
              {phase.plan.steps.map((step, i) => {
                // The engine numbers its lines and may open with an implicit merge, which shifts recipe step numbers by one.
                const offset = phase.plan.steps.length - ((phase.plan.recipe as AgentReady['recipe'])?.steps.length ?? phase.plan.steps.length);
                return <li key={i} class={phase.plan.destructiveSteps.includes(i + 1 - offset) ? 'is-destructive' : ''}>{step}</li>;
              })}
            </ul>
            {phase.plan.outputCount && phase.plan.outputCount > 1
              ? <p class="hint">{a.outputs(phase.plan.outputCount)}</p>
              : phase.plan.predictedPages?.length ? <p class="hint">{a.pagesAfter(phase.plan.predictedPages[phase.plan.predictedPages.length - 1]!)}</p> : null}
            {phase.plan.warnings.length > 0 && <ul class="agent-issues">{phase.plan.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}

            {phase.plan.destructiveSteps.length > 0 && (
              <label class="check">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.currentTarget.checked)} />
                <span>{a.confirm}</span>
              </label>
            )}

            {phase.passwordOnDevice && (
              <div class="field-group">
                <div class="field">
                  <label for="agent-password">{a.password}</label>
                  <input id="agent-password" type="password" autocomplete="new-password" value={password} aria-describedby="agent-password-hint" onInput={(e) => setPassword(e.currentTarget.value)} />
                  <p class="hint" id="agent-password-hint">{a.passwordHint}</p>
                </div>
                <div class="field">
                  <label for="agent-password-2">{a.password2}</label>
                  <input id="agent-password-2" type="password" autocomplete="new-password" value={password2} onInput={(e) => setPassword2(e.currentTarget.value)} />
                </div>
              </div>
            )}

            <div class="agent-foot">
              <button type="button" class="btn btn-quiet btn-small" onClick={() => {
                const name = request.trim().slice(0, 60) || s.saved.defaultName(s.tools_.agent.name);
                if (onSave(name, phase.plan.recipe)) setSaved(name);
              }}>{a.edit}</button>
              <span class="hint">{saved ? a.savedAs(saved) : a.editHint}</span>
            </div>
            {phase.model && <p class="hint agent-model">{a.model(phase.model)}</p>}
          </section>
        )}
      </div>
    </div>
  );
}

/** What Hilvana sells, as links to Polar's checkout. */
function Offers({ s }: { s: Strings }) {
  const l = s.license;
  return (
    <div class="agent-box agent-offers">
      <h2>{l.offersTitle}</h2>
      <p>{l.offersBody}</p>
      <ul class="agent-offer-list">
        {OFFERS.pro && <li><a class="btn btn-thread btn-small" href={OFFERS.pro} rel="noopener" target="_blank">{l.buyPro}</a> <span class="hint">{l.proWhat}</span></li>}
        {OFFERS.proMonthly && <li><a class="btn btn-quiet btn-small" href={OFFERS.proMonthly} rel="noopener" target="_blank">{l.buyProMonthly}</a></li>}
        {OFFERS.pack && <li><a class="btn btn-quiet btn-small" href={OFFERS.pack} rel="noopener" target="_blank">{l.buyPack}</a> <span class="hint">{l.packWhat}</span></li>}
      </ul>
      <p class="hint">{l.offersFoot}</p>
      <p class="hint"><a class="link" href={s.pricingHref}>{l.allPrices}</a></p>
    </div>
  );
}

/** Paste a license key, see what it has left, or forget it in this browser. */
function LicenseBox({ s, license, status, onSaved, onForget }: {
  s: Strings;
  license: string | null;
  status: LicenseStatus | null;
  onSaved: (key: string, status: LicenseStatus) => void;
  onForget: () => void;
}) {
  const l = s.license;
  const [key, setKey] = useState('');
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<LicenseProblem | 'FORMAT' | null>(null);

  async function use() {
    if (!looksLikeKey(key)) return setProblem('FORMAT');
    setChecking(true);
    setProblem(null);
    const r = await checkLicense(key);
    setChecking(false);
    if (typeof r === 'string') return setProblem(r);
    onSaved(key.trim(), r);
    setKey('');
  }

  return (
    <details class="agent-license" open={!!problem}>
      <summary>{license ? l.manage : l.have}</summary>
      {license ? (
        <div class="agent-license-body">
          <p>{l.status(status)}</p>
          <p class="hint">{l.keptHere}</p>
          <button type="button" class="btn btn-quiet btn-small" onClick={onForget}>{l.forget}</button>
        </div>
      ) : (
        <form class="agent-license-body" onSubmit={(e) => { e.preventDefault(); void use(); }}>
          <div class="field">
            <label for="agent-license-key">{l.keyLabel}</label>
            <input id="agent-license-key" type="text" autocomplete="off" spellcheck={false} maxLength={100} value={key}
              aria-describedby="agent-license-hint" aria-invalid={problem ? true : undefined} onInput={(e) => setKey(e.currentTarget.value)} />
            <p class="hint" id="agent-license-hint">{l.keyHint}</p>
          </div>
          <button type="submit" class="btn btn-thread btn-small" disabled={!key.trim() || checking} aria-busy={checking}>{checking ? l.checking : l.use}</button>
          {problem && <p class="error" role="alert">{l.problems[problem]}</p>}
          {hasOffers() && (
            <p class="hint">{l.noKey}{' '}
              {OFFERS.pro && <a class="link" href={OFFERS.pro} rel="noopener" target="_blank">{l.buyPro}</a>}
              {OFFERS.pro && OFFERS.pack && ' · '}
              {OFFERS.pack && <a class="link" href={OFFERS.pack} rel="noopener" target="_blank">{l.buyPack}</a>}
            </p>
          )}
        </form>
      )}
    </details>
  );
}
