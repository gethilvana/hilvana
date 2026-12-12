// The pages for search engines, one per tool, built from pages/*.md (tool-pages.ts).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { linkMap, TOOL_PAGES, toolPages } from '../tool-pages';
import { TOOLS } from '../src/tools';
import { strings } from '../src/i18n';

const SITE = 'https://pdf.jorgegrajales.dev/';
const pages = toolPages(new URL('../pages/', import.meta.url).href, "default-src 'self'");
const html = (path: string) => pages.find((p) => p.path === path)!.html;

describe('tool pages', () => {
  it('builds a Spanish and an English page for each one', () => {
    expect(pages.map((p) => p.path)).toEqual([
      'unir-pdf/index.html', 'en/merge-pdf/index.html',
      'comprimir-pdf/index.html', 'en/compress-pdf/index.html',
      'pdf-a-word/index.html', 'en/pdf-to-word/index.html',
      'firmar-pdf/index.html', 'en/sign-pdf/index.html',
      'interior-libro-kdp/index.html', 'en/kdp-book-interior/index.html',
      'comprobar-que-no-se-suben/index.html', 'en/check-files-stay-local/index.html',
    ]);
  });

  it('opens tools that exist in the app', () => {
    const ids = new Set(TOOLS.map((t) => t.id));
    for (const p of TOOL_PAGES) if (p.tool) expect(ids.has(p.tool), p.tool).toBe(true);
    for (const p of pages) {
      for (const [, id] of p.html.matchAll(/#\/([a-z]+)"/g)) expect(ids.has(id as never), `${p.path}: ${id}`).toBe(true);
    }
  });

  it('gives each page its title, description, canonical address, language pair and share card', () => {
    for (const info of TOOL_PAGES) {
      for (const lang of ['es', 'en'] as const) {
        const page = html(`${info.path[lang]}index.html`);
        expect(page).toContain(`<html lang="${lang}">`);
        expect(page).toContain(`<title>${info.title[lang]} · Hilvana</title>`);
        expect(page).toContain(`<h1>${info.title[lang]}</h1>`);
        expect(page).toContain(`<meta name="description" content="${info.description[lang]}" />`);
        expect(page).toContain(`<link rel="canonical" href="${SITE}${info.path[lang]}" />`);
        expect(page).toContain(`<link rel="alternate" hreflang="es" href="${SITE}${info.path.es}" />`);
        expect(page).toContain(`<link rel="alternate" hreflang="en" href="${SITE}${info.path.en}" />`);
        expect(page).toContain(`<meta property="og:url" content="${SITE}${info.path[lang]}" />`);
        expect(page).toContain('<meta http-equiv="Content-Security-Policy" content="default-src \'self\'" />');
        expect(page).not.toMatch(/<script|<style[\s>]|\sstyle="/);
        expect(info.description[lang].length, `${info.id} ${lang}`).toBeLessThanOrEqual(160);
      }
    }
  });

  it('answers whether the files are uploaded and links to how to check it, in the same language', () => {
    for (const info of TOOL_PAGES.filter((p) => p.tool)) {
      expect(html(`${info.path.es}index.html`)).toContain('<h2>¿Se suben mis archivos?</h2>');
      expect(html(`${info.path.es}index.html`)).toContain('href="../comprobar-que-no-se-suben/"');
      expect(html(`${info.path.en}index.html`)).toContain('<h2>Are my files uploaded?</h2>');
      expect(html(`${info.path.en}index.html`)).toContain('href="../../en/check-files-stay-local/"');
    }
  });

  it('opens the tool in the page\'s language', () => {
    expect(html('unir-pdf/index.html')).toContain('<a class="cta" href="../?lang=es#/merge">Abrir Unir PDF</a>');
    expect(html('en/merge-pdf/index.html')).toContain('<a class="cta" href="../../?lang=en#/merge">Open Merge PDF</a>');
    expect(html('comprobar-que-no-se-suben/index.html')).not.toContain('class="cta"');
  });

  it('maps the links written in the Markdown files', () => {
    expect(linkMap('es', 1)('firmar-pdf.md')).toBe('../firmar-pdf/');
    expect(linkMap('en', 2)('firmar-pdf.md')).toBe('../../en/sign-pdf/');
    expect(linkMap('en', 2)('app:ocr')).toBe('../../?lang=en#/ocr');
    expect(linkMap('es', 1)('PRIVACY.md')).toBeUndefined();
    expect(html('pdf-a-word/index.html')).toContain('href="../?lang=es#/ocr"');
  });

  it('keeps each page between 150 and 300 words of text', () => {
    for (const info of TOOL_PAGES) {
      const md = readFileSync(new URL(`../pages/${info.file}`, import.meta.url), 'utf8');
      for (const part of md.split(/^## (?:Español|English)\s*$/m).slice(1)) {
        const words = part.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').split(/\s+/).filter((w) => /\w/.test(w)).length;
        expect(words, info.file).toBeGreaterThanOrEqual(150);
        expect(words, info.file).toBeLessThanOrEqual(300);
      }
    }
  });

  it('lists every page in the sitemap with both languages', () => {
    const sitemap = readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8');
    for (const info of TOOL_PAGES) {
      for (const lang of ['es', 'en'] as const) {
        const entry = new RegExp(`<loc>${SITE}${info.path[lang]}</loc>\\s*<xhtml:link rel="alternate" hreflang="es" href="${SITE}${info.path.es}"/>\\s*<xhtml:link rel="alternate" hreflang="en" href="${SITE}${info.path.en}"/>`);
        expect(sitemap, info.path[lang]).toMatch(entry);
      }
    }
  });
  it('is linked from the app\'s footer, in the app\'s language', () => {
    for (const lang of ['es', 'en'] as const) {
      expect(strings[lang].guideLinks.map(([href]) => href)).toEqual(TOOL_PAGES.map((p) => `./${p.path[lang]}`));
      // named apart from the tools, so a link's name says where it goes
      const tools = new Set(Object.values(strings[lang].tools_).map((t) => t.name));
      for (const [, name] of strings[lang].guideLinks) expect(tools.has(name), name).toBe(false);
    }
  });

  it('is linked from the product page, in its language', () => {
    for (const [lang, file] of [['es', 'acerca'], ['en', 'en/about']] as const) {
      const about = readFileSync(new URL(`../public/${file}/index.html`, import.meta.url), 'utf8');
      const links = new Map([...about.matchAll(/<a class="link" href="([^"]+)">([^<]+)<\/a>/g)].map((m) => [m[2], new URL(m[1]!, `${SITE}${file}/`).href]));
      for (const info of TOOL_PAGES) expect(links.get(info.title[lang]), `${file}: ${info.id}`).toBe(`${SITE}${info.path[lang]}`);
    }
  });
});
