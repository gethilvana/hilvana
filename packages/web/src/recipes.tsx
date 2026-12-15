import { useEffect, useRef, useState } from 'preact/hooks';
import type { Lang } from '@hilvana/recipes';
import type { Engine } from './engine';
import type { Strings } from './i18n';
import { deleteRecipe, fileNameFor, imagesIn, loadRecipes, saveRecipe, secretIn, type SavedRecipe } from './saved';
import { decodeRecipe, shareable, shareLink, shareProblem } from './share';
import { Dialog } from './ui';

export type ApplyMode = 'each' | 'together';

function ImageSlot({ s, name, chosen, onImage }: { s: Strings; name: string; chosen?: string; onImage: (name: string, file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div class="field">
      <span class="field-label">{s.saved.image(name)}</span>
      <div class="cert-row">
        {chosen && <span class="cert-name">{chosen}</span>}
        <button type="button" class="btn btn-quiet btn-small" onClick={() => input.current?.click()}>{chosen ? s.saved.changeImage : s.saved.chooseImage}</button>
      </div>
      <input ref={input} type="file" class="visually-hidden" tabIndex={-1} aria-hidden="true" accept="image/png,image/jpeg" aria-label={s.saved.image(name)}
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (f) onImage(name, f);
        }} />
    </div>
  );
}

/** Shows the link for one saved recipe, what it carries, and copies it. */
function ShareDialog({ s, lang, engine, recipe, onClose }: { s: Strings; lang: Lang; engine: Engine; recipe: SavedRecipe; onClose: () => void }) {
  const t = s.saved;
  const [copied, setCopied] = useState<{ text: string; error?: boolean } | null>(null);
  const [steps, setSteps] = useState<string[] | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const made = shareLink(`${location.origin}${location.pathname}`, recipe.recipe);
  // The steps shown are those of the copy that travels, so the person sees exactly what the link carries.
  useEffect(() => {
    let live = true;
    if ('link' in made) engine.describe(shareable(recipe.recipe), lang).then((list) => live && setSteps(list), () => undefined);
    return () => { live = false; };
  }, [recipe.id, lang]);
  async function copy() {
    if (!('link' in made)) return;
    try {
      await navigator.clipboard.writeText(made.link);
      setCopied({ text: t.copied });
    } catch {
      input.current?.select();
      setCopied({ text: t.copyFailed, error: true });
    }
  }
  return (
    <Dialog open titleId="share-title" title={t.shareTitle(recipe.name)} closeLabel={s.close} onClose={onClose}>
      {'problem' in made ? <p class="file-error" role="alert">{t.shareProblem[made.problem]}</p> : (
        <>
          <p>{t.shareWhat}</p>
          {steps && (
            <div class="share-steps">
              <h3>{t.shareSteps}</h3>
              <ol>{steps.map((st, i) => <li key={i}>{st}</li>)}</ol>
            </div>
          )}
          <div class="field">
            <label for="share-link">{t.shareLink}</label>
            <input id="share-link" ref={input} type="text" readOnly value={made.link} spellcheck={false} onFocus={(e) => e.currentTarget.select()} />
          </div>
          <div class="share-copy">
            <button type="button" class="btn btn-thread btn-small" onClick={() => void copy()}>{t.copy}</button>
            {copied && <p class={copied.error ? 'file-error' : 'hint'} role="status">{copied.text}</p>}
          </div>
        </>
      )}
    </Dialog>
  );
}

type Received =
  | { status: 'checking' }
  | { status: 'ready'; name: string; recipe: SavedRecipe['recipe']; steps: string[] }
  | { status: 'invalid' | 'refused' };

/**
 * A recipe someone shared as a link. It is read and checked against the recipe schema, its steps are
 * listed, and nothing else happens: it is saved only when the person presses the button, and it runs
 * only later, on files they choose, like any saved recipe.
 */
export function SharedRecipe({ s, lang, engine, payload, onKeep, onClose }: {
  s: Strings;
  lang: Lang;
  engine: Engine;
  payload: string;
  onKeep: (name: string, recipe: SavedRecipe['recipe']) => void;
  onClose: () => void;
}) {
  const t = s.saved;
  const [got, setGot] = useState<Received>({ status: 'checking' });
  useEffect(() => {
    let live = true;
    const raw = decodeRecipe(payload);
    if (!raw) return setGot({ status: 'invalid' });
    if (shareProblem(raw)) return setGot({ status: 'refused' });
    const recipe = shareable(raw);
    engine.describe(recipe, lang).then(
      (steps) => live && setGot({ status: 'ready', recipe, steps, name: (typeof recipe.name === 'string' && recipe.name) || t.receivedDefault }),
      () => live && setGot({ status: 'invalid' }),
    );
    return () => { live = false; };
  }, [payload, lang]);
  return (
    <Dialog open titleId="received-title" title={t.receivedTitle} closeLabel={got.status === 'ready' ? t.receivedDiscard : s.close} onClose={onClose}>
      {got.status === 'checking' && <p role="status">{t.receivedChecking}</p>}
      {got.status === 'invalid' && <p class="file-error" role="alert">{t.receivedInvalid}</p>}
      {got.status === 'refused' && <p class="file-error" role="alert">{t.receivedRefused}</p>}
      {got.status === 'ready' && (
        <>
          <p class="share-name">{t.receivedName(got.name)}</p>
          <div class="share-steps">
            <h3>{t.receivedSteps}</h3>
            <ol>{got.steps.map((st, i) => <li key={i}>{st}</li>)}</ol>
          </div>
          <p class="hint">{t.receivedNote}</p>
          <button type="button" class="btn btn-primary" onClick={() => onKeep(got.name, got.recipe)}>{t.receivedKeep}</button>
        </>
      )}
    </Dialog>
  );
}

/** Lists the recipes saved in this browser, imports, exports and shares them, and picks one to apply. */
export function RecipesPanel({ s, lang, engine, recipes, setRecipes, selected, onSelect, mode, onMode, manyFiles, images, onImage, outputName, onOutputName, notice }: {
  s: Strings;
  lang: Lang;
  engine: Engine;
  recipes: SavedRecipe[];
  setRecipes: (list: SavedRecipe[]) => void;
  selected: string | null;
  onSelect: (id: string) => void;
  mode: ApplyMode;
  onMode: (m: ApplyMode) => void;
  manyFiles: boolean;
  images: Record<string, string>;
  onImage: (name: string, file: File) => void;
  outputName: string;
  onOutputName: (v: string) => void;
  /** What happened to a recipe opened from a link, said here once it is in the list. */
  notice?: { text: string; error?: boolean } | null;
}) {
  const t = s.saved;
  const [steps, setSteps] = useState<Record<string, string[]>>({});
  const [sharing, setSharing] = useState<SavedRecipe | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const importInput = useRef<HTMLInputElement>(null);

  // Steps are described by the engine, in the current language.
  useEffect(() => {
    let live = true;
    setSteps({});
    for (const r of recipes) {
      engine.describe(r.recipe, lang).then((list) => live && setSteps((m) => ({ ...m, [r.id]: list })), () => undefined);
    }
    return () => { live = false; };
  }, [recipes, lang]);

  async function importFile(file: File) {
    setMessage(null);
    let recipe: SavedRecipe['recipe'];
    try {
      recipe = JSON.parse(await file.text());
      await engine.describe(recipe, lang);
    } catch {
      return setMessage({ text: t.invalid, error: true });
    }
    if (secretIn(recipe)) return setMessage({ text: t.secret, error: true });
    const name = (typeof recipe.name === 'string' && recipe.name.trim()) || file.name.replace(/\.json$/i, '');
    const item = saveRecipe(name, recipe);
    if (!item) return setMessage({ text: t.saveFailed, error: true });
    setRecipes(loadRecipes());
    onSelect(item.id);
    setMessage({ text: t.imported(name) });
  }

  function exportRecipe(r: SavedRecipe) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(r.recipe, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileNameFor(r.name);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const chosen = recipes.find((r) => r.id === selected);
  return (
    <div class="saved">
      {recipes.length === 0 ? <p class="saved-empty">{t.empty}</p> : (
        <fieldset class="saved-list">
          <legend>{t.list}</legend>
          {recipes.map((r) => (
            <div key={r.id} class={`saved-item ${r.id === selected ? 'is-chosen' : ''}`}>
              <label class="saved-pick">
                <input type="radio" name="saved-recipe" checked={r.id === selected} onChange={() => onSelect(r.id)} aria-label={t.choose(r.name)} />
                <span class="saved-text">
                  <span class="saved-name">{r.name}</span>
                  {steps[r.id] && <span class="saved-steps">{steps[r.id]!.join(' · ')}</span>}
                </span>
              </label>
              <div class="saved-actions">
                <button type="button" class="btn btn-quiet btn-small" aria-label={t.shareLabel(r.name)} onClick={() => setSharing(r)}>{t.share}</button>
                <button type="button" class="btn btn-quiet btn-small" aria-label={t.exportLabel(r.name)} onClick={() => exportRecipe(r)}>{t.export}</button>
                <button type="button" class="btn btn-quiet btn-small" aria-label={t.removeLabel(r.name)} onClick={() => {
                  deleteRecipe(r.id);
                  setRecipes(loadRecipes());
                }}>{t.remove}</button>
              </div>
            </div>
          ))}
        </fieldset>
      )}

      <div class="saved-foot">
        <button type="button" class="btn btn-quiet btn-small" onClick={() => importInput.current?.click()}>{t.import}</button>
        <input ref={importInput} type="file" class="visually-hidden" tabIndex={-1} aria-hidden="true" accept=".json,application/json"
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (f) void importFile(f);
          }} />
        <p class="hint">{t.local}</p>
      </div>
      {message && <p class={message.error ? 'file-error' : 'hint'} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
      {notice && <p class={notice.error ? 'file-error' : 'hint'} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
      {sharing && <ShareDialog s={s} lang={lang} engine={engine} recipe={sharing} onClose={() => setSharing(null)} />}

      {chosen && imagesIn(chosen.recipe).map((name) => <ImageSlot key={name} s={s} name={name} chosen={images[name]} onImage={onImage} />)}

      {chosen && (
        <div class="field">
          <label for="output-name">{t.outputName}</label>
          <input id="output-name" type="text" value={outputName} placeholder={chosen.recipe.output?.filename ?? '{name}-hilvana'} spellcheck={false}
            aria-describedby="output-name-hint" onInput={(e) => onOutputName(e.currentTarget.value)} />
          <p class="hint" id="output-name-hint">{t.outputNameHint}</p>
        </div>
      )}

      {chosen && manyFiles && (
        <div class="field">
          <label for="apply-mode">{t.mode}</label>
          <select id="apply-mode" value={mode} onChange={(e) => onMode(e.currentTarget.value as ApplyMode)}>
            <option value="each">{t.each}</option>
            <option value="together">{t.together}</option>
          </select>
        </div>
      )}
    </div>
  );
}
