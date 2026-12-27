/**
 * Recipes shared as links: what the link carries (steps and options, never files, file names or
 * secrets), that what it carries is a valid recipe, and that a hostile or broken link is refused.
 */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { Recipe } from '@hilvana/recipes';
import { strings } from '../src/i18n';
import { TOOLS, buildRecipe, defaultOptions } from '../src/tools';
import {
  MAX_PAYLOAD, SIGNATURE_NAME, addressWithoutShare, decodeRecipe, encodeRecipe, payloadFromHash, shareLink, shareProblem, shareable,
} from '../src/share';
import type { SavedRecipe } from '../src/saved';

type R = SavedRecipe['recipe'];
const BASE = 'https://pdf.jorgegrajales.dev/';
const payloadOf = (link: string) => payloadFromHash(link.slice(link.indexOf('#')))!;
const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64url');

describe('what a shared link carries', () => {
  it('makes a link with the marker in the query and the recipe in the fragment', () => {
    const made = shareLink(BASE, { version: 1, name: 'Marcar pagado', steps: [{ op: 'stampText', text: 'Pagado {date}' }] });
    expect('link' in made).toBe(true);
    const link = (made as { link: string }).link;
    expect(link.startsWith(`${BASE}?r=1#/recipes/`)).toBe(true);
    const url = new URL(link);
    expect(url.search).toBe('?r=1'); // all the server sees
    expect(decodeRecipe(payloadOf(link))).toEqual({ version: 1, name: 'Marcar pagado', steps: [{ op: 'stampText', text: 'Pagado {date}' }] });
  });

  it('leaves out the files a recipe was made with, and names the signature image neutrally', () => {
    const recipe: R = {
      version: 1,
      name: 'Contrato',
      description: 'Contrato de Juan con anexos',
      steps: [
        { op: 'merge', files: ['contrato-juan-perez.pdf', 'anexo-cedula.pdf'] },
        { op: 'sign', image: 'firma-juan-perez.png', pages: 'last' },
        { op: 'compress' },
      ],
      savedAt: '2026-12-12',
    };
    const link = (shareLink(BASE, recipe) as { link: string }).link;
    const back = decodeRecipe(payloadOf(link))!;
    const text = JSON.stringify(back);
    for (const secret of ['juan', 'perez', 'cedula', 'anexo', '2026-12-12']) expect(text.toLowerCase()).not.toContain(secret);
    expect(back.steps).toEqual([{ op: 'merge' }, { op: 'sign', image: SIGNATURE_NAME, pages: 'last' }, { op: 'compress' }]);
    expect(Recipe.safeParse(back).success).toBe(true);
  });

  it('drops the images an image step names', () => {
    expect(shareable({ version: 1, steps: [{ op: 'fromImages', files: ['foto-de-mi-cedula.jpg'], pageSize: 'a4' }] }).steps)
      .toEqual([{ op: 'fromImages', pageSize: 'a4' }]);
  });

  it('refuses recipes that would put a secret or personal data in the link', () => {
    const cases: [R['steps'][number], string][] = [
      [{ op: 'signDigital', certificate: 'mi-certificado.p12' }, 'secret'],
      [{ op: 'protect', password: 'hunter2' }, 'secret'],
      [{ op: 'fillForm', values: { nombre: 'Jorge', cedula: '79123456' } }, 'form'],
      [{ op: 'redact', terms: ['79123456'] }, 'terms'],
    ];
    for (const [step, problem] of cases) {
      const made = shareLink(BASE, { version: 1, steps: [{ op: 'compress' }, step] });
      expect(made).toEqual({ problem });
    }
  });

  it('shares redaction by kind of data and protection without a password', () => {
    expect(shareProblem({ version: 1, steps: [{ op: 'redact', patterns: ['email', 'phone'] }] })).toBeUndefined();
    expect(shareProblem({ version: 1, steps: [{ op: 'redact', terms: [], patterns: ['card'] }] })).toBeUndefined();
    expect(shareProblem({ version: 1, steps: [{ op: 'protect', allowCopy: false }] })).toBeUndefined();
  });

  it('refuses a link too long to share safely', () => {
    const areas = Array.from({ length: 500 }, (_, i) => ({ page: i + 1, x: 10.123, y: 20.456, width: 300.5, height: 40.25 }));
    expect(shareLink(BASE, { version: 1, steps: [{ op: 'redact', areas }] })).toEqual({ problem: 'long' });
  });

  it('keeps accents and other letters', () => {
    const recipe: R = { version: 1, name: 'Sello «Año 2026» ✓', steps: [{ op: 'stampText', text: 'Revisó: Núñez — 日本' }] };
    expect(decodeRecipe(encodeRecipe(recipe))).toEqual(recipe);
  });

  it('every tool\'s recipe either shares as a valid recipe without file names, or is refused', () => {
    for (const lang of ['es', 'en'] as const) {
      const options = { ...defaultOptions(strings[lang]), pagesOrder: [2, 1] };
      for (const tool of TOOLS) {
        if (['agent', 'recipes', 'toimages', 'extract', 'toword', 'toexcel'].includes(tool.id)) continue; // no recipe of their own
        const names = ['estado-de-cuenta-marzo.pdf', 'otro-archivo-privado.pdf'];
        const recipe = buildRecipe(tool.id, options, names, lang, { signature: '__firma.png', certificate: 'cert-privado.p12', password: tool.id === 'protect' ? 'clave' : undefined }) as R;
        const made = shareLink(BASE, recipe);
        if ('problem' in made) continue;
        const back = decodeRecipe(payloadOf(made.link))!;
        expect(Recipe.safeParse(back).success, tool.id).toBe(true);
        expect(JSON.stringify(back), tool.id).not.toMatch(/estado-de-cuenta|otro-archivo|cert-privado|__firma|clave/);
      }
    }
  });
});

describe('reading a shared link', () => {
  it('finds the payload only in a shared-recipe fragment', () => {
    expect(payloadFromHash('#/recipes/abc')).toBe('abc');
    expect(payloadFromHash('#/recipes/')).toBeUndefined();
    expect(payloadFromHash('#/recipes')).toBeUndefined();
    expect(payloadFromHash('#/merge')).toBeUndefined();
  });

  it('takes the recipe and the marker out of the address, and keeps the rest', () => {
    expect(addressWithoutShare('/', '?r=1', '#/recipes/abc')).toBe('/#/recipes');
    expect(addressWithoutShare('/', '?r=1&lang=en', '#/recipes/abc')).toBe('/?lang=en#/recipes');
    expect(addressWithoutShare('/', '?r=1', '#/compress')).toBe('/#/compress');
    expect(addressWithoutShare('/', '', '')).toBe('/');
  });

  it('refuses anything that is not a recipe', () => {
    const bad = [
      '', 'not base64!', '%7B%7D', 'a'.repeat(MAX_PAYLOAD + 1),
      b64('not json'), b64('[]'), b64('null'), b64('"text"'), b64('{}'),
      b64('{"version":2,"steps":[{"op":"compress"}]}'),
      b64('{"version":1,"steps":"compress"}'),
      b64('{"version":1,"steps":[null]}'),
      b64('{"version":1,"steps":[{"op":3}]}'),
      Buffer.from([0x7b, 0xff, 0xfe, 0x7d]).toString('base64url'), // not UTF-8
    ];
    for (const p of bad) expect(decodeRecipe(p), p.slice(0, 40)).toBeUndefined();
  });

  it('leaves the schema to reject what a crafted link adds', () => {
    const crafted = decodeRecipe(b64('{"version":1,"steps":[{"op":"compress","run":"now"}],"__proto__":{"admin":true}}'))!;
    expect(crafted).toBeDefined();
    expect(({} as { admin?: boolean }).admin).toBeUndefined(); // nothing polluted
    expect(Recipe.safeParse(shareable(crafted)).success).toBe(false); // the engine's strict check refuses the unknown option
  });

  it('never throws on random input', () => {
    fc.assert(fc.property(fc.string({ maxLength: 300 }), (s) => {
      const r = decodeRecipe(s);
      expect(r === undefined || Array.isArray(r.steps)).toBe(true);
    }));
  });
});
