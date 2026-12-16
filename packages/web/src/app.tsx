import { BrowserData } from './browser-data';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '@hilvana/recipes';
import type { PageWords } from '@hilvana/office';
import { Engine } from './engine';
import type { AgentPanel as AgentPanelType, AgentReady } from './agent-panel';
import { agentVisible } from './agent-switch';
import { HeicError, heicToJpeg, isHeif } from './heic';
import { DropZone, FileList, type Doc } from './files';
import { initialLang, saveLang, strings, type ToolId } from './i18n';
import { PageGrid, SignaturePad, ToolOptions } from './options';
import { SignPlacer } from './sign-placer';
import type { Output } from './protocol';
import { ResultPanel, type Result } from './result';
import { CertificatePanel, ProtectPanel, type Certificate } from './security';
import { RecipesPanel, SharedRecipe, type ApplyMode } from './recipes';
import { addressWithoutShare, payloadFromHash } from './share';
import { FormPanel } from './form';
import { ColoringPanel, KdpPanel } from './kdp';
import { CompressPanel } from './compress';
import { ScansPanel } from './scans';
import { RedactPanel } from './redact';
import { hidePasswords, imagesIn, loadRecipes, saveRecipe, secretIn, type SavedRecipe } from './saved';
import { openPreview } from './thumbs';
import { GROUPS, TOOLS, accepts, buildRecipe, defaultOptions, pagesExpr, pagesOf, redactTerms, splitRanges, type Options } from './tools';
import { Dialog, PrivacyNote, Stitch, Wordmark } from './ui';

import { DONATE } from './offers';
const SOURCE = 'https://github.com/gethilvana/hilvana';
/** The tool named in the address. An empty address is Merge. Anything else that is not a tool is said so, and Merge opens. */
function hashRoute(): { id: ToolId; unknown: boolean } {
  const raw = location.hash.replace(/^#\/?/, '');
  if (!raw) return { id: 'merge', unknown: false };
  // #/recipes/<payload> is a shared recipe: it opens the recipes tool.
  const id = raw.split('/')[0] as ToolId;
  const known = TOOLS.some((t) => t.id === id) && (id !== 'agent' || agentVisible());
  return known ? { id, unknown: false } : { id: 'merge', unknown: true };
}

let seq = 0;
const nextId = () => `d${++seq}`;

export function App() {
  const engine = useMemo(() => new Engine(), []);
  const [lang, setLang] = useState<Lang>(initialLang);
  const s = strings[lang];
  engine.brokenMessage = s.file.engineUnavailable;
  const [toolId, setToolId] = useState<ToolId>(() => hashRoute().id);
  const [unknownTool, setUnknownTool] = useState(() => hashRoute().unknown);
  const tool = TOOLS.find((t) => t.id === toolId)!;
  const text = s.tools_[toolId];
  const [docs, setDocs] = useState<Doc[]>([]);
  const [options, setOptions] = useState<Options>(() => defaultOptions(s));
  const [signature, setSignature] = useState<Uint8Array | null>(null);
  // Secrets live only in memory, on this page and in the worker, and are cleared when leaving the tool.
  const [cert, setCert] = useState<Certificate | null>(null);
  const certPassword = useRef('');
  const [newPassword, setNewPassword] = useState('');
  const [newPassword2, setNewPassword2] = useState('');
  const [recipes, setRecipes] = useState<SavedRecipe[]>(loadRecipes);
  const [recipeId, setRecipeId] = useState<string | null>(() => loadRecipes()[0]?.id ?? null);
  const [applyMode, setApplyMode] = useState<ApplyMode>('each');
  // A recipe someone shared as a link (#/recipes/<payload>): checked and shown, saved only if the person asks.
  const [shared, setShared] = useState<string | null>(null);
  const [sharedNotice, setSharedNotice] = useState<{ text: string; error?: boolean } | null>(null);
  /** Output name pattern for a saved recipe; empty keeps the recipe's own. */
  const [outputName, setOutputName] = useState('');
  // Images a saved recipe refers to by name (its signature), chosen for this run: name → file name.
  const [recipeImages, setRecipeImages] = useState<Record<string, string>>({});
  const [agentReady, setAgentReady] = useState<AgentReady>({ recipe: null, blocker: null });
  // The agent's code (and the recipe schema it brings) loads only when its tool opens.
  const [AgentPanel, setAgentPanel] = useState<typeof AgentPanelType | null>(null);
  useEffect(() => {
    if (toolId === 'agent' && !AgentPanel) import('./agent-panel').then((m) => setAgentPanel(() => m.AgentPanel), () => undefined);
  }, [toolId]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);
  // What the result was made from. When the files, their order or the options change, the result
  // on screen no longer matches them: it is cleared, so "Download" never hands out a stale file.
  // (Changing language swaps the default stamp, number and watermark texts: that only matters in those tools.)
  const { stampText, numberFormat, watermarkText, ...otherOptions } = options;
  const texts = tool.id === 'stamp' || tool.id === 'number' || tool.id === 'watermark' ? [stampText, numberFormat, watermarkText] : [];
  const inputKey = JSON.stringify([
    docs.map((d) => `${d.id}:${d.status}`), otherOptions, texts, signature?.length ?? 0, cert?.name ?? null,
    newPassword,
    tool.id === 'recipes' ? [recipeId, applyMode, outputName, recipeImages] : null, // saving a recipe changes recipeId
    tool.id === 'agent' ? agentReady.recipe : null,
  ]);
  const resultKey = useRef('');
  useEffect(() => {
    if (result && inputKey !== resultKey.current) setResult(null);
  }, [inputKey, result]);
  const docsRef = useRef(docs);
  docsRef.current = docs;
  // A Word file that failed for lack of a connection (its fonts were not downloaded yet) is read
  // again, by itself, when the connection comes back (QA, 7 December 2026, R13b).
  useEffect(() => {
    const retry = () => {
      for (const d of docsRef.current) {
        if (d.status !== 'error' || !d.retryOnline) continue;
        update(d.id, { status: 'reading', error: undefined, retryOnline: false });
        engine.retry(d.id, lang).then((added) => applyAdded(d.id, added));
      }
    };
    addEventListener('online', retry);
    return () => removeEventListener('online', retry);
  }, [lang]);
  // Each run gets a number; switching tools or starting over makes older runs stale (D19).
  const runId = useRef(0);

  // Choosing a tool from the list moves the view and the focus to its title: the list is long, so a tool picked
  // low in it would otherwise open out of view, and the next Tab would still walk the rest of the list.
  const titleRef = useRef<HTMLHeadingElement>(null);
  const focusTitle = useRef(false);
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // keep the current tool visible inside the list, which scrolls on its own on a short window:
    // also when the page opens on a direct link (#/compress) or the back button changes the tool
    revealCurrentTool();
    if (!focusTitle.current) return;
    focusTitle.current = false;
    scrollTo({ top: 0 });
    titleRef.current?.focus({ preventScroll: true });
  }, [toolId]);

  function revealCurrentTool() {
    const nav = navRef.current;
    const current = nav?.querySelector<HTMLElement>('a[aria-current="page"]');
    if (nav && current) {
      const a = current.getBoundingClientRect(), n = nav.getBoundingClientRect();
      const bottom = Math.min(n.bottom, innerHeight);
      if (a.top < n.top) nav.scrollTop -= n.top - a.top + 8;
      else if (a.bottom > bottom) nav.scrollTop += a.bottom - bottom + 8;
    }
  }

  // A link that names the language (the English product page opens /?lang=en#/merge) sets it once and
  // keeps it as the choice; the parameter then leaves the address, so the language switch still rules.
  useEffect(() => {
    const url = new URL(location.href);
    if (!url.searchParams.has('lang')) return;
    if (url.searchParams.get('lang') === lang) saveLang(lang);
    url.searchParams.delete('lang');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  }, []);

  // A shared recipe leaves the address at once (it stays out of the history and of a reload), and so does
  // the "?r=1" marker that let the server count the visit. The recipe is only read here, on the page.
  function takeShared() {
    const payload = payloadFromHash(location.hash);
    if (!payload && !new URLSearchParams(location.search).has('r')) return;
    history.replaceState(history.state, '', addressWithoutShare(location.pathname, location.search, location.hash));
    if (payload) { setSharedNotice(null); setShared(payload); }
  }
  useEffect(takeShared, []);

  useEffect(() => {
    // Secrets go the moment the address leaves the tool. Left to the toolId effect, a quick
    // there-and-back (certify → stamp → certify) renders once with the same tool, and the certificate stayed.
    let last = hashRoute().id;
    const onHash = () => {
      takeShared(); // a shared link pasted into the address bar of an open tab
      const next = hashRoute();
      setUnknownTool(next.unknown);
      if (next.id !== last) clearSecrets();
      last = next.id;
      setToolId(next.id);
    };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = `${text.name} · Hilvana`;
    // The English app is ?lang=en (its hreflang). The canonical has to name that address, or a check of
    // the English page reports that the canonical points at the Spanish one (QA, 15 December 2026, HIL-06).
    const link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (link) {
      const url = new URL(location.href);
      url.hash = '';
      url.search = '';
      if (lang === 'en') url.searchParams.set('lang', 'en');
      link.href = url.href;
    }
  }, [lang, text.name]);

  // Default texts follow the language until the person edits them.
  useEffect(() => {
    const other = strings[lang === 'es' ? 'en' : 'es'];
    setOptions((o) => ({
      ...o,
      stampText: o.stampText === other.stampDefault ? s.stampDefault : o.stampText,
      numberFormat: o.numberFormat === other.numberDefault ? s.numberDefault : o.numberFormat,
      watermarkText: o.watermarkText === other.watermarkDefault ? s.watermarkDefault : o.watermarkText,
    }));
  }, [lang]);

  // Switching tools keeps the files that still make sense.
  useEffect(() => {
    runId.current++;
    setBusy(false);
    setResult(null);
    setError(null);
    setOptions((o) => ({ ...o, pagesOrder: null, rotatePages: [], redactAreas: [], formValues: {} }));
    clearSecrets();
    setRecipes(loadRecipes()); // another tab may have saved some
    if (toolId !== 'recipes') setSharedNotice(null);
    setDocs((current) => {
      const keep = current.filter((d) => d.status !== 'ready' || (d.kind && accepts(tool, d.kind)));
      const final = tool.single ? keep.slice(0, 1) : keep;
      for (const d of current) if (!final.includes(d)) drop(d);
      return final;
    });
  }, [toolId]);

  function clearSecrets() {
    engine.remove('certificate');
    certPassword.current = '';
    setCert(null);
    setNewPassword('');
    setNewPassword2('');
  }

  async function chooseCertificate(file: File) {
    certPassword.current = '';
    setCert({ name: file.name, status: 'chosen' });
    await engine.add('certificate', file.name, new Uint8Array(await file.arrayBuffer()), lang);
  }

  async function openCertificate(password: string) {
    setCert((c) => c && { ...c, status: 'opening', error: undefined });
    try {
      const info = await engine.certificate('certificate', password, lang);
      certPassword.current = password;
      setCert((c) => c && { ...c, status: 'ready', info });
    } catch (err) {
      setCert((c) => c && { ...c, status: 'error', error: (err as Error).message });
    }
  }

  function drop(d: Doc) {
    engine.remove(d.id);
    d.preview?.destroy();
    if (d.imageUrl) URL.revokeObjectURL(d.imageUrl);
  }

  function update(id: string, patch: Partial<Doc>) {
    setDocs((list) => list.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }

  async function addFiles(files: File[]) {
    if (!files.length) return;
    setResult(null);
    setError(null);
    const chosen = tool.single ? files.slice(0, 1) : files;
    const taken = new Set((tool.single ? [] : docsRef.current).map((d) => d.name));
    const fresh: Doc[] = chosen.map((f) => {
      let name = f.name;
      for (let n = 2; taken.has(name); n++) name = f.name.replace(/(\.[^.]+)?$/, ` (${n})$1`);
      taken.add(name);
      return { id: nextId(), name, size: f.size, status: 'reading' };
    });
    setDocs((list) => {
      if (tool.single) list.forEach(drop);
      return tool.single ? fresh : [...list, ...fresh];
    });
    if (tool.id === 'pages' || tool.id === 'rotate' || tool.id === 'redact' || tool.id === 'form') setOptions((o) => ({ ...o, pagesOrder: null, rotatePages: [], redactAreas: [], formValues: {} }));
    await Promise.all(chosen.map(async (file, i) => {
      const doc = fresh[i]!;
      let bytes = new Uint8Array(await file.arrayBuffer());
      let shown: File = file;
      // HEIC photos (iPhone) become JPEG here, with the browser's own decoder, before the engine sees them.
      if ((tool.accept === 'images' || tool.accept === 'any') && isHeif(bytes)) {
        try {
          const jpeg = await heicToJpeg(bytes);
          bytes = new Uint8Array(await jpeg.arrayBuffer());
          shown = new File([jpeg], doc.name, { type: 'image/jpeg' });
        } catch (err) {
          const problem = err instanceof HeicError ? err.problem : 'HEIF_DAMAGED';
          const message = { NO_DECODER: s.file.heicNoDecoder, HEIF_UNSUPPORTED: s.file.heicUnsupported, HEIF_DAMAGED: s.file.heicDamaged }[problem];
          return update(doc.id, { status: 'error', error: message });
        }
      }
      const added = await engine.add(doc.id, doc.name, bytes, lang);
      await applyAdded(doc.id, added, shown);
    }));
  }

  async function applyAdded(id: string, added: Awaited<ReturnType<Engine['add']>>, file?: File) {
    if (added.error) return update(id, { status: added.needsPassword ? 'locked' : 'error', kind: added.kind, error: added.error, retryOnline: !!added.retryOnline, damaged: !!added.damaged });
    const patch: Partial<Doc> = { status: 'ready', kind: added.kind, info: added.info, warnings: added.warnings, error: undefined, lossy: !!added.lossy, damaged: false };
    if (added.kind === 'image' && file) patch.imageUrl = URL.createObjectURL(file);
    if (added.preview) {
      try { patch.preview = await openPreview(added.preview); } catch { /* previews are optional */ }
    }
    update(id, patch);
  }

  async function unlockFile(id: string, password: string) {
    update(id, { status: 'reading', error: undefined });
    await applyAdded(id, await engine.unlock(id, password, lang));
  }

  async function chooseRecipeImage(name: string, file: File) {
    await engine.add(`img:${name}`, name, new Uint8Array(await file.arrayBuffer()), lang);
    setRecipeImages((m) => ({ ...m, [name]: file.name }));
  }

  const savedRecipe = recipes.find((r) => r.id === recipeId);
  const usable = docs.filter((d) => (d.status === 'ready' || (tool.id === 'repair' && d.damaged)) && d.kind && accepts(tool, d.kind));
  const reading = docs.some((d) => d.status === 'reading');
  const first = usable[0];

  let blocker: string | null = null;
  if (docs.some((d) => d.status === 'locked')) blocker = s.needUnlock;
  else if (!usable.length) blocker = s.needFiles({ docs: s.accepts.pdfWord, pdf: s.accepts.pdf, word: s.accepts.word, images: s.accepts.images, any: s.accepts.any }[tool.accept]);
  else if (tool.id === 'merge' && usable.length < 2) blocker = s.needTwo;
  else if (tool.id === 'sign' && !signature) blocker = s.signature.missing;
  else if (tool.id === 'split' && options.splitMode === 'ranges' && !splitRanges(options)) blocker = s.needRanges;
  else if (tool.id === 'certify' && cert?.status !== 'ready') blocker = s.certify.missing;
  else if (tool.id === 'redact' && !redactTerms(options).length && !options.redactPatterns.length && !options.redactAreas.length) blocker = s.redact.nothing;
  else if (tool.id === 'toimages' && first && !first.preview) blocker = s.toimages.noPreview;
  else if (tool.id === 'toimages' && first?.preview && !pagesOf(options.imgPages, first.preview.pageCount)) blocker = s.toimages.badPages;
  else if (tool.id === 'form' && first?.info && !first.info.form) blocker = s.form.noFields;
  else if (tool.id === 'form' && !Object.keys(options.formValues).length) blocker = s.form.nothing;
  else if (tool.id === 'agent' && !AgentPanel) blocker = s.file.reading;
  else if (tool.id === 'agent' && agentReady.blocker) blocker = agentReady.blocker;
  else if (tool.id === 'recipes' && !savedRecipe) blocker = s.saved.pick;
  else if (tool.id === 'recipes' && imagesIn(savedRecipe!.recipe).some((n) => !recipeImages[n])) blocker = s.saved.imageMissing(imagesIn(savedRecipe!.recipe).find((n) => !recipeImages[n])!);
  else if (tool.id === 'protect' && newPassword && newPassword !== newPassword2) blocker = s.protect.mismatch;
  else if (tool.id === 'unlock' && usable[0]?.info?.protection === 'none') blocker = s.unlock.nothing;
  else if (tool.id === 'protect' && !newPassword && options.allowPrint && options.allowCopy && options.allowModify) blocker = s.protect.nothing;
  else if (tool.id === 'crop' && options.cropMode === 'margins' && !(options.cropTop || options.cropRight || options.cropBottom || options.cropLeft)) blocker = s.crop.nothing;
  else if (tool.id === 'crop' && first?.preview && !pagesOf(options.cropPages, first.preview.pageCount)) blocker = s.toimages.badPages;
  else if (tool.id === 'extract' && first?.preview && !pagesOf(options.extractPages, first.preview.pageCount)) blocker = s.toimages.badPages;
  else if (tool.id === 'toword' && first?.preview && !pagesOf(options.wordPages, first.preview.pageCount)) blocker = s.toimages.badPages;
  else if (tool.id === 'toexcel' && first?.preview && !pagesOf(options.excelPages, first.preview.pageCount)) blocker = s.toimages.badPages;
  else if (tool.id === 'flatten' && !options.flattenForms && !options.flattenAnnotations) blocker = s.flatten.nothing;
  else if (tool.id === 'scans' && !options.scansBlank && !options.scansDeskew) blocker = s.scans.neither;
  else if (tool.id === 'scans' && options.scansBlank && first && options.scansChecked !== first.id) blocker = s.scans.wait;
  else if (tool.id === 'scans' && !options.scansDeskew && !options.scansRemove.length) blocker = s.scans.nothing;
  else if (tool.id === 'scans' && options.scansBlank && first?.preview && options.scansRemove.length >= first.preview.pageCount) blocker = s.scans.all;
  else if (tool.id === 'sanitize' && !options.sanitizeJs && !options.sanitizeFiles && !options.sanitizeLinks) blocker = s.sanitize.nothing;
  // One page cannot be reordered or removed, so Save writes that page as it is. The thumbnail is not involved.
  const onePage = tool.id === 'pages' && (first?.info?.pageCount ?? 0) === 1;
  const nothingToDo = tool.id === 'pages' && !options.pagesOrder && !onePage;
  const canRun = !blocker && !reading && !busy && !nothingToDo;

  /** Reads the given pages on this device, one at a time, as the OCR tool does. Undefined if the run was replaced. */
  async function recognize(pages: number[], mine: number) {
    const preview = first!.preview;
    const words: Record<number, PageWords> = {};
    if (!preview) return words;
    setProgress(s.ocr.preparing);
    for (const [i, n] of pages.entries()) {
      if (mine !== runId.current) return undefined;
      const raster = await preview.raster(n);
      setProgress(s.ocr.progress(i + 1, pages.length));
      words[n] = await engine.ocrPage(raster, options.ocrLanguage, lang);
    }
    return words;
  }

  /** `ocrPages`: PDF to Word or Excel again, after recognizing the text of these scanned pages. */
  async function runTool(ocrPages?: number[]) {
    if (!canRun) return;
    const mine = ++runId.current;
    setBusy(true);
    setError(null);
    setResult(null);
    resultKey.current = inputKey;
    try {
      let res: Result;
      if (tool.id === 'ocr') {
        // Pages are drawn here, one at a time, and read in the worker: memory stays flat on phones.
        const preview = first!.preview;
        const scans: number[] = [];
        if (preview) for (let n = 1; n <= preview.pageCount; n++) if ((await preview.textLength(n)) < 10) scans.push(n);
        const words = await recognize(scans, mine);
        if (!words) return;
        const recipe = buildRecipe('ocr', options, [first!.name], lang);
        res = { ...(await engine.run(recipe, [{ id: first!.id, name: first!.name }], lang, words)), recipe };
      } else if (tool.id === 'toimages') {
        // Drawn here, one page at a time, like OCR: no recipe, nothing leaves the page.
        const preview = first!.preview!;
        const pages = pagesOf(options.imgPages, preview.pageCount)!;
        const type = options.imgFormat === 'png' ? 'image/png' as const : 'image/jpeg' as const;
        const stem = first!.name.replace(/\.[^.]+$/, '');
        const width = String(preview.pageCount).length;
        const outputs: Output[] = [];
        const limited: { page: number; dpi: number; width: number; height: number }[] = [];
        for (const [i, n] of pages.entries()) {
          if (mine !== runId.current) return;
          setProgress(s.toimages.progress(i + 1, pages.length));
          const img = await preview.image(n, options.imgDpi, type);
          if (img.dpi < options.imgDpi) limited.push({ page: n, dpi: img.dpi, width: img.width, height: img.height });
          outputs.push({ name: `${stem}-${lang === 'es' ? 'pagina' : 'page'}-${String(n).padStart(width, '0')}.${options.imgFormat}`, bytes: img.bytes, pageCount: 1, type, width: img.width, height: img.height });
        }
        // Pages that hit the size limit say so, with the resolution they got (QA, 7 December 2026, EX-06).
        res = { outputs, notes: [limited.length ? s.toimages.doneRequested(outputs.length, options.imgDpi) : s.toimages.done(outputs.length, options.imgDpi), ...limited.map((l) => s.toimages.limited(l.page, l.width, l.height, l.dpi))], warnings: [], zipName: `${stem}-${lang === 'es' ? 'imagenes' : 'images'}.zip` };
      } else if (tool.id === 'extract') {
        const where = pagesExpr(options.extractPages);
        const r = await engine.extractImages(first!.id, where && where !== 'all' ? where : undefined, lang);
        res = { ...r, zipName: `${first!.name.replace(/\.[^.]+$/, '')}-${lang === 'es' ? 'imagenes' : 'images'}.zip` };
      } else if (tool.id === 'toword') {
        const where = pagesExpr(options.wordPages);
        const words = ocrPages ? await recognize(ocrPages, mine) : undefined;
        if (ocrPages && !words) return;
        const r = await engine.toWord(first!.id, where && where !== 'all' ? where : undefined, lang, words && { words, language: options.ocrLanguage });
        // Scanned pages came out as pictures: the result offers to read them and convert again.
        res = { ...r, ...(!ocrPages && r.scanned?.length ? { ocrPages: r.scanned } : {}) };
      } else if (tool.id === 'toexcel') {
        const where = pagesExpr(options.excelPages);
        const words = ocrPages ? await recognize(ocrPages, mine) : undefined;
        if (ocrPages && !words) return;
        const r = await engine.toExcel(first!.id, where && where !== 'all' ? where : undefined, { sheets: options.excelSheets, text: options.excelText, decimal: options.excelDecimal }, lang, words && { words, language: options.ocrLanguage });
        // Scanned pages were left out: the result offers to read them and convert again.
        res = { ...r, noOutput: r.outputs.length === 0, ...(!ocrPages && r.scanned?.length ? { ocrPages: r.scanned } : {}) };
      } else if (tool.id === 'agent') {
        const recipe = agentReady.recipe!;
        const r = await engine.run(recipe, usable.map((d) => ({ id: d.id, name: d.name })), lang);
        res = { ...r, recipe: hidePasswords(recipe as SavedRecipe['recipe']), ...(r.outputs.length > 1 ? { zipName: 'hilvana.zip' } : {}) };
      } else if (tool.id === 'recipes') {
        const own = savedRecipe!.recipe;
        const recipe = outputName.trim() ? { ...own, output: { ...own.output, filename: outputName.trim() } } : own;
        const files = [...usable.map((d) => ({ id: d.id, name: d.name })), ...imagesIn(recipe).map((n) => ({ id: `img:${n}`, name: n }))];
        const each = applyMode === 'each' && usable.length > 1;
        const r = await (each ? engine.batch(recipe, files, lang) : engine.run(recipe, files, lang));
        res = { ...r, recipe, recipeEach: each, zipName: `${savedRecipe!.name.replace(/[^\p{L}\p{N}]+/gu, '-')}.zip` };
      } else if (tool.id === 'word') {
        const all = await Promise.all(usable.map((d) => {
          const recipe = buildRecipe('word', options, [d.name], lang);
          return engine.run(recipe, [{ id: d.id, name: d.name }], lang).then((r) => ({ ...r, recipe }));
        }));
        res = {
          outputs: all.flatMap((r) => r.outputs),
          notes: all.flatMap((r) => r.notes),
          warnings: all.flatMap((r) => r.warnings),
          pending: all.reduce((n, r) => n + (r.pending ?? 0), 0),
          recipe: all[0]!.recipe,
          recipeEach: all.length > 1,
          zipName: lang === 'es' ? 'documentos.zip' : 'documents.zip',
        };
      } else {
        const inputs = tool.single ? [first!] : usable;
        const files: { id: string; name: string; password?: string }[] = inputs.map((d) => ({ id: d.id, name: d.name }));
        const sigName = '__firma.png';
        if (tool.id === 'sign') {
          await engine.add('signature', sigName, signature!.slice(), lang);
          files.push({ id: 'signature', name: sigName });
        }
        if (tool.id === 'certify') files.push({ id: 'certificate', name: cert!.name, password: certPassword.current });
        const arrange = tool.id === 'pages' && !options.pagesOrder ? { ...options, pagesOrder: [1] } : options;
        const recipe = buildRecipe(tool.id, arrange, inputs.map((d) => d.name), lang, { signature: sigName, certificate: cert?.name, password: newPassword || undefined });
        const r = await engine.run(recipe, files, lang);
        res = {
          ...r,
          // The recipe shown can be copied and shared: no secrets, and the usual signature name.
          recipe: tool.id === 'sign' ? buildRecipe('sign', options, [], lang) : hidePasswords(recipe),
          ...(tool.id === 'split' ? { zipName: `${first!.name.replace(/\.[^.]+$/, '')}-${lang === 'es' ? 'partes' : 'parts'}.zip` } : {}),
        };
      }
      if (mine !== runId.current) return;
      // Files on the list that this tool did not take: say so next to the download.
      // The reason given in the list (a damaged file) is the one given here; otherwise the tool does not take it.
      const skipped = tool.single ? [] : docs.filter((d) => d.status === 'error' || (!!d.kind && !accepts(tool, d.kind)))
        .map((d) => ({ name: d.name, reason: d.status === 'error' ? d.error : undefined }));
      // The result then says it is partial, in its title, not only in a note under "Done".
      if (skipped.length) res = { ...res, partial: true, notes: [...res.notes, s.result.skipped(usable.length, skipped)] };
      // A Word file whose letters became "?" is not a complete result either (QA, 7 December 2026, EX-07).
      if ((tool.single ? [first!] : usable).some((d) => d.lossy)) res = { ...res, lossy: true };
      setResult(res);
      requestAnimationFrame(() => resultRef.current?.querySelector<HTMLElement>('#result')?.focus());
    } catch (err) {
      if (mine === runId.current) setError((err as Error).message);
    } finally {
      if (mine === runId.current) { setBusy(false); setProgress(null); }
    }
  }

  function chooseLang(l: Lang) {
    setLang(l);
    saveLang(l);
  }

  function goTool(id: ToolId) {
    focusTitle.current = true;
    if (location.hash !== `#/${id}`) location.hash = `/${id}`;
    else setToolId(id);
  }

  const setOption = <K extends keyof Options>(key: K, value: Options[K]) => setOptions((o) => ({ ...o, [key]: value }));
  const gridMode = tool.id === 'pages' ? 'arrange' : tool.id === 'rotate' ? 'rotate' : null;

  return (
    <div class="app">
      <a class="skip" href="#main" onClick={(e) => { e.preventDefault(); titleRef.current?.focus(); }}>{s.skipToTool}</a>
      <header class="top">
        <a class="brand" href="./" aria-label="Hilvana"><Wordmark /></a>
        <p class="tagline">{s.tagline}</p>
        <div class="top-actions">
          <div class="segmented" role="group" aria-label={s.language}>
            <button type="button" lang="es" aria-pressed={lang === 'es'} onClick={() => chooseLang('es')}>Español</button>
            <button type="button" lang="en" aria-pressed={lang === 'en'} onClick={() => chooseLang('en')}>English</button>
          </div>
          <a class="link" href={SOURCE} rel="noopener">{s.sourceCode}</a>
        </div>
      </header>

      <div class="body">
        <nav class="tools" aria-label={s.tools} ref={navRef}>
          {GROUPS.map((g) => (
            <section key={g} class="tool-group">
              <h2>{s.groups[g]}</h2>
              <ul>
                {TOOLS.filter((t) => t.group === g && (t.id !== 'agent' || agentVisible())).map((t) => (
                  <li key={t.id}>
                    <a href={`#/${t.id}`} aria-current={t.id === toolId ? 'page' : undefined} onClick={(e) => { e.preventDefault(); goTool(t.id); }}>
                      {s.tools_[t.id].name}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>

        <main class="work" id="main">
          <div class="tools-mobile">
            <select aria-label={s.tools} value={toolId} onChange={(e) => goTool(e.currentTarget.value as ToolId)}>
              {GROUPS.map((g) => (
                <optgroup key={g} label={s.groups[g]}>
                  {TOOLS.filter((t) => t.group === g && (t.id !== 'agent' || agentVisible())).map((t) => <option key={t.id} value={t.id}>{s.tools_[t.id].name}</option>)}
                </optgroup>
              ))}
            </select>
          </div>

          <h1 ref={titleRef} tabIndex={-1}>{text.name}</h1>
          <p class="purpose">{text.purpose}</p>
          {unknownTool && <p class="route-note" role="status">{s.unknownTool}</p>}

          <div class="sheet">
            <DropZone s={s} tool={tool} compact={docs.length > 0} onFiles={addFiles} />
            <FileList
              s={s}
              docs={docs}
              ordered={tool.id === 'merge' || tool.id === 'images'}
              wrongKind={(d) => !!d.kind && !accepts(tool, d.kind)}
              onRemove={(id) => setDocs((list) => {
                const d = list.find((x) => x.id === id);
                if (d) drop(d);
                if (tool.id === 'pages' || tool.id === 'rotate' || tool.id === 'redact' || tool.id === 'form') setOptions((o) => ({ ...o, pagesOrder: null, rotatePages: [], redactAreas: [], formValues: {} }));
                return list.filter((x) => x.id !== id);
              })}
              onUnlock={unlockFile}
              keepsSignatures={tool.id === 'certify'}
              onMove={(id, by) => setDocs((list) => {
                const i = list.findIndex((d) => d.id === id);
                const j = i + by;
                if (i < 0 || j < 0 || j >= list.length) return list;
                const next = [...list];
                [next[i], next[j]] = [next[j]!, next[i]!];
                return next;
              })}
            />

            {gridMode && first?.preview && <PageGrid key={first.id} s={s} preview={first.preview} mode={gridMode} o={options} set={setOption} />}

            {tool.id === 'sign' && first && <SignaturePad s={s} onChange={setSignature} />}
            {tool.id === 'sign' && first?.preview && first.info && (
              <SignPlacer key={first.id} s={s} preview={first.preview} pageCount={first.info.pageCount} signature={signature} o={options} set={setOption} />
            )}

            {tool.id === 'certify' && first && <CertificatePanel s={s} lang={lang} cert={cert} o={options} set={setOption} onChoose={chooseCertificate} onOpen={openCertificate} />}

            {tool.id === 'agent' && AgentPanel && (
              <AgentPanel s={s} lang={lang} engine={engine} docs={usable} onReady={setAgentReady} onSave={(name, recipe) => {
                const item = saveRecipe(name, hidePasswords(recipe as SavedRecipe['recipe']) as SavedRecipe['recipe']);
                if (item) { setRecipes(loadRecipes()); setRecipeId(item.id); }
                return !!item;
              }} />
            )}

            {tool.id === 'recipes' && (
              <RecipesPanel s={s} lang={lang} engine={engine} recipes={recipes} setRecipes={(list) => {
                setRecipes(list);
                if (!list.some((r) => r.id === recipeId)) setRecipeId(list[0]?.id ?? null);
              }} selected={recipeId} onSelect={(id) => { setRecipeId(id); setOutputName(''); }} mode={applyMode} onMode={setApplyMode} outputName={outputName} onOutputName={setOutputName}
              manyFiles={usable.length > 1} images={recipeImages} onImage={chooseRecipeImage} notice={sharedNotice} />
            )}

            {tool.id === 'form' && first?.info?.form && <FormPanel key={first.id} s={s} form={first.info.form} o={options} set={setOption} />}
            {tool.id === 'scans' && first && <ScansPanel key={first.id} s={s} lang={lang} engine={engine} docId={first.id} preview={first.preview} o={options} set={setOption} />}
            {tool.id === 'kdp' && first && <KdpPanel key={first.id} s={s} lang={lang} engine={engine} docId={first.id} o={options} set={setOption} />}
            {tool.id === 'coloring' && usable.length > 0 && <ColoringPanel s={s} o={options} set={setOption} />}
            {tool.id === 'compress' && first && <CompressPanel key={first.id} s={s} lang={lang} engine={engine} docId={first.id} o={options} set={setOption} />}
            {tool.id === 'redact' && first && <RedactPanel key={first.id} s={s} lang={lang} engine={engine} docId={first.id} preview={first.preview} o={options} set={setOption} />}

            {tool.id === 'unlock' && <p class="hint">{s.unlock.how}</p>}

            {tool.id === 'protect' && first && <ProtectPanel s={s} password={newPassword} confirm={newPassword2} onPassword={setNewPassword} onConfirm={setNewPassword2} o={options} set={setOption} />}

            {usable.length > 0 && tool.id === 'metadata' && first?.info && (
              <div class="meta-list">
                {first.info.hasMetadata ? (
                  <>
                    <h2>{s.metadataFound}</h2>
                    <dl>
                      {(Object.keys(s.metadataFields) as (keyof typeof s.metadataFields)[]).filter((k) => first.info!.metadata[k]).map((k) => (
                        <div key={k}><dt>{s.metadataFields[k]}</dt><dd>{first.info!.metadata[k]}</dd></div>
                      ))}
                      {first.info.xmpStreams > 0 && <div><dt>{s.metadataXmp}</dt><dd>{s.metadataXmpCount(first.info.xmpStreams)}</dd></div>}
                    </dl>
                  </>
                ) : <p>{s.metadataNone}</p>}
              </div>
            )}

            {usable.length > 0 && <ToolOptions s={s} tool={tool.id} o={options} set={setOption} />}

            <div class="action">
              {blocker && docs.length > 0 && !reading && <p class="blocker">{blocker}</p>}
              <button type="button" class="btn btn-primary btn-large" disabled={!canRun} aria-busy={busy} onClick={() => runTool()}>
                {busy ? progress ?? text.busy : text.action}
              </button>
              <Stitch running={busy} class="action-stitch" />
              {error && <p class="error" role="alert"><strong>{s.result.error}.</strong> {error}</p>}
            </div>
          </div>

          <div ref={resultRef} aria-live="polite">
            {result && <ResultPanel s={s} result={result} onOcr={result.ocrPages && !busy ? () => runTool(result.ocrPages) : undefined} save={tool.id === 'recipes' || !result.recipe ? undefined
              : secretIn(result.recipe as SavedRecipe['recipe']) ? { blocked: true }
              : { defaultName: s.saved.defaultName(text.name), onSave: (name) => {
                const item = saveRecipe(name, result.recipe as SavedRecipe['recipe']);
                if (item) setRecipes(loadRecipes());
                if (item) setRecipeId(item.id);
                return !!item;
              } }} onReset={() => {
              runId.current++;
              setResult(null);
              setDocs((list) => { list.forEach(drop); return []; });
              setSignature(null);
              clearSecrets();
              setOptions((o) => ({ ...o, pagesOrder: null, rotatePages: [], redactAreas: [], formValues: {} }));
            }} />}
          </div>
        </main>
      </div>

      <footer class="foot">
        <PrivacyNote s={s} onOpen={() => setPrivacyOpen(true)} />
        <p class="foot-meta">
          <a class="link" href={s.aboutHref}>{s.about}</a>
          <a class="link" href={SOURCE} rel="noopener">{s.openSource}</a>
          <a class="link" href="./THIRD_PARTY_NOTICES.txt">{s.thirdParty}</a>
          <a class="link" href={s.pricingHref}>{s.pricing}</a>
          <a class="link" href={s.refundsHref}>{s.refunds}</a>
          <a class="link" href={s.privacyHref}>{s.privacyPolicy}</a>
          <a class="link" href={s.termsHref}>{s.terms}</a>
          <a class="link" href="mailto:jorge@jorgegrajales.dev">{s.contact}</a>
          {DONATE && <a class="link" href={DONATE} rel="noopener">{s.support}</a>}
        </p>
        <nav class="foot-guides" aria-label={s.guides}>
          <span class="foot-guides__label">{s.guides}</span>
          {s.guideLinks.map(([href, name]) => <a key={href} class="link" href={href}>{name}</a>)}
        </nav>
      </footer>

      {shared && (
        <SharedRecipe s={s} lang={lang} engine={engine} payload={shared} onClose={() => setShared(null)} onKeep={(name, recipe) => {
          const item = saveRecipe(name, recipe);
          setShared(null);
          if (!item) return setSharedNotice({ text: s.saved.saveFailed, error: true });
          setRecipes(loadRecipes());
          setRecipeId(item.id);
          setOutputName('');
          setSharedNotice({ text: s.saved.receivedSaved(item.name) });
        }} />
      )}

      <Dialog open={privacyOpen} onClose={() => setPrivacyOpen(false)} title={s.privacyTitle} closeLabel={s.close}>
        {s.privacyBody.map((p) => <p key={p}>{p}</p>)}
        {agentVisible() && <p>{s.agent.privacy}</p>}
        <p><a class="link" href={s.privacyGuideHref}>{s.privacyGuide}</a></p>
        <p><a class="link" href={s.privacyHref}>{s.privacyPolicyRead}</a></p>
        {privacyOpen && <BrowserData s={s} />}
      </Dialog>
    </div>
  );
}
