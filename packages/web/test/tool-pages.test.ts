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
      'dividir-pdf/index.html', 'en/split-pdf/index.html',
      'jpg-a-pdf/index.html', 'en/jpg-to-pdf/index.html',
      'pdf-a-jpg/index.html', 'en/pdf-to-jpg/index.html',
      'ocr-pdf/index.html', 'en/ocr-pdf/index.html',
      'tachar-datos-pdf/index.html', 'en/redact-pdf/index.html',
      'quitar-contrasena-pdf/index.html', 'en/remove-pdf-password/index.html',
      'proteger-pdf/index.html', 'en/password-protect-pdf/index.html',
      'rellenar-formulario-pdf/index.html', 'en/fill-pdf-form/index.html',
      'numerar-paginas-pdf/index.html', 'en/add-page-numbers-pdf/index.html',
      'marca-de-agua-pdf/index.html', 'en/watermark-pdf/index.html',
      'word-a-pdf/index.html', 'en/word-to-pdf/index.html',
      'rotar-pdf/index.html', 'en/rotate-pdf/index.html',
      'recortar-pdf/index.html', 'en/crop-pdf/index.html',
      'extraer-paginas-pdf/index.html', 'en/extract-pdf-pages/index.html',
      'extraer-imagenes-pdf/index.html', 'en/extract-images-from-pdf/index.html',
      'pdf-a-excel/index.html', 'en/pdf-to-excel/index.html',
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
        expect(`${info.title[lang]} · Hilvana`.length, `${info.id} ${lang}`).toBeLessThanOrEqual(65);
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

  it('dates what the network test saw on other websites and links to its report', () => {
    const report = '<a href="https://github.com/gethilvana/hilvana/blob/main/docs/prueba-de-red.md" rel="noopener">';
    const es = html('comprobar-que-no-se-suben/index.html');
    expect(es).toContain('Lo que vimos en otras dos webs (14 de diciembre de 2026)');
    expect(es).toContain('Las webs cambian');
    expect(es).toContain(`${report}informe de la prueba</a>`);
    const en = html('en/check-files-stay-local/index.html');
    expect(en).toContain('What we saw on two other websites (December 14, 2026)');
    expect(en).toContain('Websites change');
    expect(en).toContain(`${report}test report</a>`);
  });

  it('names the main guides in the header and lists every other guide under the page', () => {
    for (const info of TOOL_PAGES) {
      for (const lang of ['es', 'en'] as const) {
        const page = html(`${info.path[lang]}index.html`);
        const header = /<header class="top">[\s\S]*?<\/header>/.exec(page)![0];
        const more = /<nav class="more"[\s\S]*?<\/nav>/.exec(page)![0];
        for (const p of TOOL_PAGES) {
          const listed = new RegExp(`href="(?:\\.\\./)+${p.path[lang]}"`);
          expect(listed.test(header), `${info.path[lang]} header: ${p.id}`).toBe(Boolean(p.featured) || p === info);
          expect(listed.test(more), `${info.path[lang]} more: ${p.id}`).toBe(!p.featured && p !== info);
        }
      }
    }
  });

  it('maps the links written in the Markdown files', () => {
    expect(linkMap('es', 1)('firmar-pdf.md')).toBe('../firmar-pdf/');
    expect(linkMap('en', 2)('firmar-pdf.md')).toBe('../../en/sign-pdf/');
    expect(linkMap('en', 2)('app:ocr')).toBe('../../?lang=en#/ocr');
    expect(linkMap('es', 1)('PRIVACY.md')).toBeUndefined();
    expect(html('pdf-a-word/index.html')).toContain('href="../?lang=es#/ocr"');
  });

  // The page on checking also carries the dated network test, so it may run longer.
  it('keeps each page between 150 and 300 words of text (500 for the page on checking)', () => {
    for (const info of TOOL_PAGES) {
      const max = info.id === 'check' ? 500 : 300;
      const md = readFileSync(new URL(`../pages/${info.file}`, import.meta.url), 'utf8');
      for (const part of md.split(/^## (?:Español|English)\s*$/m).slice(1)) {
        const words = part.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').split(/\s+/).filter((w) => /\w/.test(w)).length;
        expect(words, info.file).toBeGreaterThanOrEqual(150);
        expect(words, info.file).toBeLessThanOrEqual(max);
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
      // the main guides, then one link to the list of all of them on the product page
      expect(strings[lang].guideLinks.map(([href]) => href)).toEqual([
        ...TOOL_PAGES.filter((p) => p.featured).map((p) => `./${p.path[lang]}`),
        lang === 'es' ? './acerca/#guias' : './en/about/#guias',
      ]);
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
