import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { Recipe } from '@hilvana/recipes';
import { KDP_TRIMS as CORE_KDP_TRIMS, parsePageRange } from '@hilvana/core';
import { strings } from '../src/i18n';
import { KDP_INKS, KDP_TRIMS, TOOLS, buildRecipe, compactRange, defaultOptions, pagesExpr, pagesOf, type Options } from '../src/tools';


const anchor = fc.constantFrom('top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right', 'center' as const);
const pagesChoice = fc.record({ mode: fc.constantFrom('all', 'first', 'last', 'custom' as const), custom: fc.constantFrom('', '1', '1-3,5', 'last', 'odd', ' 2-last ') });
const text = fc.string({ minLength: 1, maxLength: 40 }).filter((s) => s.trim().length > 0);

const options: fc.Arbitrary<Options> = fc.record({
  pagesOrder: fc.option(fc.uniqueArray(fc.integer({ min: 1, max: 40 }), { minLength: 1, maxLength: 20 }), { nil: null }),
  rotatePages: fc.uniqueArray(fc.integer({ min: 1, max: 40 }), { maxLength: 10 }),
  angle: fc.constantFrom(90, 180, 270 as const),
  splitMode: fc.constantFrom('each', 'ranges' as const),
  ranges: fc.string(),
  pageSize: fc.constantFrom('image', 'a4', 'letter' as const),
  signPages: pagesChoice,
  signAnchor: anchor,
  signWidth: fc.integer({ min: 40, max: 400 }),
  signAt: fc.option(fc.record({ x: fc.integer({ min: 0, max: 500 }), y: fc.integer({ min: 0, max: 800 }) }), { nil: null }),
  stampText: text,
  stampPages: pagesChoice,
  stampAnchor: anchor,
  stampSize: fc.integer({ min: 7, max: 36 }),
  numberFormat: fc.string({ maxLength: 30 }),
  numberAnchor: anchor,
  watermarkText: text,
  watermarkOpacity: fc.double({ min: 0.05, max: 0.6, noNaN: true }),
  level: fc.constantFrom('balanced', 'strong', 'max', 'lossless', 'target' as const),
  targetMB: fc.double({ min: 0.5, max: 20, noNaN: true }),
  certVisible: fc.boolean(),
  certReason: fc.string({ maxLength: 200 }),
  certLocation: fc.string({ maxLength: 200 }),
  allowPrint: fc.boolean(),
  allowCopy: fc.boolean(),
  allowModify: fc.boolean(),
  redactTerms: fc.string({ maxLength: 200 }),
  ocrLanguage: fc.constantFrom('spa', 'eng' as const),
  kdpBinding: fc.constantFrom('paperback', 'hardcover' as const),
  kdpTrim: fc.constantFrom(...KDP_TRIMS.paperback),
  kdpBleed: fc.boolean(),
  kdpInk: fc.constantFrom(...KDP_INKS),
  kdpFit: fc.boolean(),
  kdpPad: fc.boolean(),
  formValues: fc.dictionary(fc.constantFrom('nombre', 'ciudad', 'acepta', 'dias'), fc.oneof(text, fc.boolean(), fc.array(text, { minLength: 1, maxLength: 3 })), { maxKeys: 4 }),
  formFlatten: fc.boolean(),
  imgFormat: fc.constantFrom('jpg', 'png' as const),
  imgDpi: fc.constantFrom(72, 150, 300 as const),
  imgPages: pagesChoice,
  cropMode: fc.constantFrom('auto', 'margins' as const),
  cropTop: fc.integer({ min: 0, max: 60 }),
  cropRight: fc.integer({ min: 0, max: 60 }),
  cropBottom: fc.integer({ min: 0, max: 60 }),
  cropLeft: fc.integer({ min: 0, max: 60 }),
  cropPages: pagesChoice,
  scansBlank: fc.boolean(),
  scansDeskew: fc.boolean(),
  scansRemove: fc.uniqueArray(fc.integer({ min: 1, max: 50 }), { maxLength: 6 }),
  scansChecked: fc.constantFrom(null, 'a'),
  flattenForms: fc.boolean(),
  flattenAnnotations: fc.boolean(),
  sanitizeJs: fc.boolean(),
  sanitizeFiles: fc.boolean(),
  sanitizeLinks: fc.boolean(),
  extractPages: pagesChoice,
  wordPages: pagesChoice,
  redactPatterns: fc.subarray(['email', 'card', 'number', 'phone'] as const),
  redactAreas: fc.array(fc.record({ page: fc.integer({ min: 1, max: 50 }), x: fc.double({ min: -100, max: 1000, noNaN: true }), y: fc.double({ min: -100, max: 1000, noNaN: true }), width: fc.double({ min: 1, max: 600, noNaN: true }), height: fc.double({ min: 1, max: 600, noNaN: true }) }), { maxLength: 5 }),
}) as fc.Arbitrary<Options>;

describe('recipes built by the web tools', () => {
  const recipeTools = TOOLS.filter((t) => t.id !== 'recipes' && t.id !== 'agent' && t.id !== 'toimages' && t.id !== 'extract' && t.id !== 'toword' && t.id !== 'toexcel'); // saved recipes run as saved; images, .docx and .xlsx files are made outside recipes

  it('are always valid against the recipe schema, for any option the UI can produce', () => {
    fc.assert(fc.property(options, fc.constantFrom(...recipeTools.map((t) => t.id)), fc.constantFrom('es', 'en' as const), (o, tool, lang) => {
      if (tool === 'pages' && !o.pagesOrder) return; // the button is disabled until something changes
      if (tool === 'form' && !Object.keys(o.formValues).length) return; // likewise, until a field is filled in
      // Blocked in the page until there is something to do (see app.tsx).
      if (tool === 'crop' && o.cropMode === 'margins' && !(o.cropTop || o.cropRight || o.cropBottom || o.cropLeft)) return;
      if (tool === 'crop' && o.cropPages.mode === 'custom' && !o.cropPages.custom.trim()) return;
      if (tool === 'scans' && !o.scansDeskew && !(o.scansBlank && o.scansRemove.length)) return;
      if (tool === 'flatten' && !o.flattenForms && !o.flattenAnnotations) return;
      if (tool === 'sanitize' && !o.sanitizeJs && !o.sanitizeFiles && !o.sanitizeLinks) return;
      if ((tool === 'sign' || tool === 'stamp') && (o.signPages.mode === 'custom' || o.stampPages.mode === 'custom') && !o.signPages.custom.trim() && !o.stampPages.custom.trim()) return;
      const r = buildRecipe(tool, o, ['a.pdf', 'b.pdf'], lang);
      const parsed = Recipe.safeParse(r);
      expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    }), { numRuns: 400 });
  });

  it('use the default options of each language without errors', () => {
    for (const lang of ['es', 'en'] as const) {
      const o = { ...defaultOptions(strings[lang]), pagesOrder: [2, 1], formValues: { nombre: 'Ana' } };
      for (const t of recipeTools) expect(Recipe.safeParse(buildRecipe(t.id, o, ['a.pdf'], lang)).success).toBe(true);
    }
  });

  it('name outputs per language without unsafe characters', () => {
    const o = { ...defaultOptions(strings.es), pagesOrder: [1], formValues: { nombre: 'Ana' } };
    for (const t of recipeTools) {
      for (const lang of ['es', 'en'] as const) expect(buildRecipe(t.id, o, ['a.pdf'], lang).output?.filename).toMatch(/^\{name\}(-[a-z-]+)?$/);
    }
  });

  it('keep the order of merged files', () => {
    const r = buildRecipe('merge', defaultOptions(strings.es), ['c.pdf', 'a.docx', 'b.pdf'], 'es');
    expect(r.steps[0]).toEqual({ op: 'merge', files: ['c.pdf', 'a.docx', 'b.pdf'] });
  });

  it('turn the target size into bytes', () => {
    const r = buildRecipe('compress', { ...defaultOptions(strings.es), level: 'target', targetMB: 1.5 }, ['a.pdf'], 'es');
    expect(r.steps[0]).toEqual({ op: 'compress', targetBytes: 1572864 });
  });

  it('split by page or by the typed ranges', () => {
    const o = defaultOptions(strings.es);
    expect(buildRecipe('split', o, ['a.pdf'], 'es').steps).toEqual([{ op: 'split' }]);
    expect(buildRecipe('split', { ...o, splitMode: 'ranges', ranges: ' 1-3 ;; 4-last ' }, ['a.pdf'], 'es').steps).toEqual([{ op: 'split', ranges: ['1-3', '4-last'] }]);
    expect(buildRecipe('split', { ...o, splitMode: 'ranges', ranges: ' ; ' }, ['a.pdf'], 'es').steps).toEqual([{ op: 'split' }]);
  });

  it('convert any Word file with the same recipe', () => {
    const o = defaultOptions(strings.es);
    expect(buildRecipe('word', o, ['x.docx'], 'es')).toEqual(buildRecipe('word', o, ['y.docx'], 'es'));
  });

  it('prepare a KDP interior for the chosen book, 8.5 x 11" without bleed by default', () => {
    const o = defaultOptions(strings.es);
    expect(buildRecipe('kdp', o, ['libro.pdf'], 'es').steps).toEqual([{ op: 'kdpPrepare', binding: 'paperback', trim: '8.5x11', ink: 'black-white' }]);
    const r = buildRecipe('kdp', { ...o, kdpBinding: 'hardcover', kdpTrim: '6x9', kdpBleed: true, kdpInk: 'premium-color', kdpFit: false, kdpPad: true }, ['libro.pdf'], 'en');
    expect(r.steps).toEqual([{ op: 'kdpPrepare', binding: 'hardcover', trim: '6x9', bleed: true, ink: 'premium-color', fitMargins: false, padToMinimum: true }]);
    expect(r.output?.filename).toBe('{name}-kdp');
  });

  it('build a KDP coloring book from the drawings, one per right-hand page and padded by default', () => {
    const o = defaultOptions(strings.es);
    const r = buildRecipe('coloring', o, ['gato-1.png', 'gato-2.png'], 'es');
    expect(r.steps).toEqual([{ op: 'kdpColoring', binding: 'paperback', trim: '8.5x11', ink: 'black-white', files: ['gato-1.png', 'gato-2.png'] }]);
    expect(r.output?.filename).toBe('{name}-kdp-colorear');
    const en = buildRecipe('coloring', { ...o, kdpBinding: 'hardcover', kdpTrim: '8.25x11', coloringSingleSided: false, coloringPad: false }, ['cat.png'], 'en');
    expect(en.steps).toEqual([{ op: 'kdpColoring', binding: 'hardcover', trim: '8.25x11', ink: 'black-white', files: ['cat.png'], singleSided: false, padToMinimum: false }]);
  });

  it('offer the same KDP trim sizes as the engine', () => {
    expect(KDP_TRIMS).toEqual(CORE_KDP_TRIMS);
  });

  it('fill in only the form fields the person changed, flattening only when asked', () => {
    const o = { ...defaultOptions(strings.es), formValues: { nombre: 'Ana', acepta: true } };
    expect(buildRecipe('form', o, ['solicitud.pdf'], 'es').steps).toEqual([{ op: 'fillForm', values: { nombre: 'Ana', acepta: true } }]);
    expect(buildRecipe('form', { ...o, formFlatten: true }, ['solicitud.pdf'], 'en').steps).toEqual([{ op: 'fillForm', values: { nombre: 'Ana', acepta: true }, flatten: true }]);
  });

  it('rotate every page when none is chosen', () => {
    const r = buildRecipe('rotate', { ...defaultOptions(strings.es), rotatePages: [] }, ['a.pdf'], 'es');
    expect(r.steps[0]).toEqual({ op: 'rotate', angle: 90 });
  });
});

describe('compactRange', () => {
  it('round-trips through the engine page-range parser, keeping order', () => {
    fc.assert(fc.property(fc.uniqueArray(fc.integer({ min: 1, max: 60 }), { minLength: 1, maxLength: 40 }), (pages) => {
      // The engine returns 0-based indices; selectPages keeps the given order.
      expect(parsePageRange(compactRange(pages), 60, true)).toEqual(pages.map((p) => p - 1));
    }), { numRuns: 500 });
  });

  it('collapses consecutive runs', () => {
    expect(compactRange([1, 2, 3, 5, 7, 8])).toBe('1-3,5,7-8');
    expect(compactRange([3, 2, 1])).toBe('3,2,1');
  });
});

describe('page choices', () => {
  it('map to engine expressions', () => {
    expect(pagesExpr({ mode: 'all', custom: '' })).toBe('all');
    expect(pagesExpr({ mode: 'first', custom: '' })).toBe('1');
    expect(pagesExpr({ mode: 'last', custom: '' })).toBe('last');
    expect(pagesExpr({ mode: 'custom', custom: ' 2-3 ' })).toBe('2-3');
    expect(pagesExpr({ mode: 'custom', custom: '  ' })).toBeUndefined();
  });
});

describe('interface texts', () => {
  const shape = (v: unknown, path = ''): string[] => {
    if (typeof v === 'function') return [`${path}()${v.length}`];
    if (Array.isArray(v)) return [`${path}[${v.length}]`];
    if (v && typeof v === 'object') return Object.entries(v).flatMap(([k, x]) => shape(x, `${path}.${k}`)).sort();
    return [path];
  };

  it('exist in both languages with the same keys and arguments', () => {
    expect(shape(strings.en)).toEqual(shape(strings.es));
  });

  it('are never empty and differ between languages where they should', () => {
    const leaves = (v: unknown, out: string[] = []): string[] => {
      if (typeof v === 'string') out.push(v);
      else if (Array.isArray(v)) v.forEach((x) => leaves(x, out));
      else if (v && typeof v === 'object') Object.values(v).forEach((x) => leaves(x, out));
      return out;
    };
    for (const lang of ['es', 'en'] as const) for (const s of leaves(strings[lang])) expect(s.trim()).not.toBe('');
    for (const t of TOOLS) {
      expect(strings.en.tools_[t.id].name).not.toBe(strings.es.tools_[t.id].name);
      expect(strings.en.tools_[t.id].action).not.toBe(strings.es.tools_[t.id].action);
    }
  });

  it('keep each button label consistent with its progress label', () => {
    for (const lang of ['es', 'en'] as const) for (const t of TOOLS) expect(strings[lang].tools_[t.id].busy).toMatch(/…$/);
  });
});

describe('security tools', () => {
  const o = defaultOptions(strings.es);
  it('build a signDigital recipe that names the certificate input and carries no password', () => {
    expect(buildRecipe('certify', o, ['a.pdf'], 'es', { certificate: 'mi firma.p12' }).steps).toEqual([{ op: 'signDigital', certificate: 'mi firma.p12' }]);
    const r = buildRecipe('certify', { ...o, certVisible: false, certReason: ' Aprobado ', certLocation: '' }, ['a.pdf'], 'en', { certificate: 'c.pfx' });
    expect(r.steps).toEqual([{ op: 'signDigital', certificate: 'c.pfx', visible: false, reason: 'Aprobado' }]);
  });

  it('build a protect recipe with only what changes, and redact its password for display', async () => {
    const { redactRecipe } = await import('@hilvana/recipes');
    const r = buildRecipe('protect', { ...o, allowCopy: false }, ['a.pdf'], 'es', { password: 'secreto' });
    expect(r.steps).toEqual([{ op: 'protect', password: 'secreto', allowCopy: false }]);
    expect(JSON.stringify(redactRecipe(r))).not.toContain('secreto');
    expect(buildRecipe('protect', { ...o, allowPrint: false }, ['a.pdf'], 'es').steps).toEqual([{ op: 'protect', allowPrint: false }]);
  });
});

describe('saved recipes', async () => {
  const { reusable, secretIn, imagesIn, fileNameFor } = await import('../src/saved');
  it('forget the files a merge was made with, so they apply to new files', () => {
    expect(reusable({ version: 1, steps: [{ op: 'merge', files: ['a.pdf'] }, { op: 'numberPages' }] }).steps).toEqual([{ op: 'merge' }, { op: 'numberPages' }]);
  });
  it('are never saved with a secret', () => {
    expect(secretIn({ version: 1, steps: [{ op: 'signDigital', certificate: 'c.p12' }] })).toBe('certificate');
    expect(secretIn({ version: 1, steps: [{ op: 'protect', password: '••••••' }] })).toBe('password');
    expect(secretIn({ version: 1, steps: [{ op: 'protect', allowCopy: false }] })).toBeUndefined();
  });
  it('know which images they need, and get a safe file name', () => {
    expect(imagesIn({ version: 1, steps: [{ op: 'sign', image: 'firma.png' }, { op: 'sign', image: 'firma.png' }] })).toEqual(['firma.png']);
    expect(fileNameFor('Sello «Recibido» / 2026')).toBe('sello-recibido-2026.json');
  });
});

describe('the page stays light', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  it('only the worker loads the engine; the page imports its types', () => {
    const dir = new URL('../src/', import.meta.url);
    for (const f of readdirSync(dir).filter((n) => /\.tsx?$/.test(n) && n !== 'worker.ts')) {
      const src = readFileSync(new URL(f, dir), 'utf8');
      expect(src, f).not.toMatch(/^import (?!type )[^;]*from '@hilvana\/(core|office|recipes)'/m);
    }
  });
  it('hides passwords exactly like the engine does', async () => {
    const { redactRecipe } = await import('@hilvana/recipes');
    const { hidePasswords } = await import('../src/saved');
    const r = { version: 1 as const, steps: [{ op: 'merge' as const }, { op: 'protect' as const, password: 'x', allowCopy: false }] };
    expect(hidePasswords(r)).toEqual(redactRecipe(r));
  });
});

describe('pagesOf (PDF to images)', () => {
  const expr = fc.oneof(
    fc.constantFrom('all', 'last', 'odd', 'even', 'last-1', '2-last', '1,,3', ' 3 , 1 ', '1 - 3', 'x', '0', '5-2', 'last-9'),
    fc.array(fc.oneof(fc.integer({ min: 0, max: 12 }).map(String), fc.tuple(fc.integer({ min: 0, max: 12 }), fc.integer({ min: 0, max: 12 })).map(([a, b]) => `${a}-${b}`)), { minLength: 1, maxLength: 4 }).map((a) => a.join(',')),
  );
  it('reads page expressions exactly as the engine does', () => {
    fc.assert(fc.property(expr, fc.integer({ min: 1, max: 10 }), (e, count) => {
      let engine: number[] | undefined;
      try { engine = parsePageRange(e, count).map((i) => i + 1); } catch { engine = undefined; }
      expect(pagesOf({ mode: 'custom', custom: e }, count)).toEqual(engine);
    }), { numRuns: 500 });
  });
  it('covers the page choices of the menu', () => {
    expect(pagesOf({ mode: 'all', custom: '' }, 3)).toEqual([1, 2, 3]);
    expect(pagesOf({ mode: 'first', custom: '' }, 3)).toEqual([1]);
    expect(pagesOf({ mode: 'last', custom: '' }, 3)).toEqual([3]);
    expect(pagesOf({ mode: 'custom', custom: '' }, 3)).toBeUndefined();
  });
});
