/**
 * Static pages for search engines: one per tool (/unir-pdf/, /en/merge-pdf/…) and one on how to check
 * that the site uploads nothing (/comprobar-que-no-se-suben/). The app itself picks tools with #/hash
 * routes, which search engines do not index as pages of their own.
 *
 * The text lives in packages/web/pages/*.md, one bilingual file per page ("## Español" and
 * "## English", like the policy files), and goes through the same small Markdown converter as the
 * policy pages (legal.ts). In those files, links can name another of these pages by its file
 * (`comprobar-que-no-se-suben.md`), a policy page by its file (`PRIVACY.md`), or a tool of the app
 * (`app:ocr`); each becomes a relative link in the page's language.
 */
import { readFileSync } from 'node:fs';
import { LEGAL_PATHS, markdown, section, type LegalLang } from './legal';
import type { ToolId } from './src/i18n';

export type ToolPageId = 'check' | 'merge' | 'compress' | 'toword' | 'sign' | 'kdp';

export interface ToolPageInfo {
  id: ToolPageId;
  /** The app's tool the page opens; none for the page on checking. */
  tool?: ToolId;
  /** The Markdown file in packages/web/pages/. */
  file: string;
  path: Record<LegalLang, string>;
  /** The title and h1: the search the page answers, in plain words. */
  title: Record<LegalLang, string>;
  description: Record<LegalLang, string>;
  /** Its name in the list of pages in the header. */
  nav: Record<LegalLang, string>;
  /** The button that opens the tool in the app. */
  open?: Record<LegalLang, string>;
}

export const TOOL_PAGES: readonly ToolPageInfo[] = [
  {
    id: 'merge', tool: 'merge', file: 'unir-pdf.md',
    path: { es: 'unir-pdf/', en: 'en/merge-pdf/' },
    title: { es: 'Unir PDF sin subir los archivos', en: 'Merge PDF files without uploading them' },
    description: {
      es: 'Junta varios PDF o documentos de Word en uno, en el orden que elijas, sin que salgan de tu equipo. Gratis, sin registro y de código abierto.',
      en: 'Combine several PDFs or Word documents into one, in the order you choose, without them leaving your device. Free, no sign-up, open source.',
    },
    nav: { es: 'Unir PDF', en: 'Merge PDF' },
    open: { es: 'Abrir Unir PDF', en: 'Open Merge PDF' },
  },
  {
    id: 'compress', tool: 'compress', file: 'comprimir-pdf.md',
    path: { es: 'comprimir-pdf/', en: 'en/compress-pdf/' },
    title: { es: 'Comprimir PDF sin perder calidad en el texto', en: 'Compress a PDF without losing text quality' },
    description: {
      es: 'Reduce el peso de un PDF en tu navegador: el texto sigue siendo texto y solo se ajustan las imágenes. Con un tamaño máximo, si lo necesitas.',
      en: 'Make a PDF smaller in your browser: text stays text and only the pictures are adjusted. With a size limit, if you need one.',
    },
    nav: { es: 'Comprimir', en: 'Compress' },
    open: { es: 'Abrir Comprimir', en: 'Open Compress' },
  },
  {
    id: 'toword', tool: 'toword', file: 'pdf-a-word.md',
    path: { es: 'pdf-a-word/', en: 'en/pdf-to-word/' },
    title: { es: 'PDF a Word gratis, sin registro y sin subir el archivo', en: 'PDF to Word for free, with no sign-up and no upload' },
    description: {
      es: 'Convierte un PDF en un documento de Word editable, con sus títulos, listas, tablas e imágenes. La conversión ocurre en tu equipo.',
      en: 'Turn a PDF into an editable Word document, with its headings, lists, tables and pictures. The conversion happens on your device.',
    },
    nav: { es: 'PDF a Word', en: 'PDF to Word' },
    open: { es: 'Abrir PDF a Word', en: 'Open PDF to Word' },
  },
  {
    id: 'sign', tool: 'sign', file: 'firmar-pdf.md',
    path: { es: 'firmar-pdf/', en: 'en/sign-pdf/' },
    title: { es: 'Firmar un PDF gratis sin subirlo', en: 'Sign a PDF for free without uploading it' },
    description: {
      es: 'Dibuja tu firma o usa una imagen y ponla en la página que elijas. El documento y tu firma no salen de tu equipo.',
      en: 'Draw your signature or use a picture and put it on the page you choose. The document and your signature never leave your device.',
    },
    nav: { es: 'Firmar', en: 'Sign' },
    open: { es: 'Abrir Firmar', en: 'Open Sign' },
  },
  {
    id: 'kdp', tool: 'kdp', file: 'interior-libro-kdp.md',
    path: { es: 'interior-libro-kdp/', en: 'en/kdp-book-interior/' },
    title: { es: 'Preparar el interior de tu libro en PDF para Amazon KDP', en: 'Prepare your book interior PDF for Amazon KDP' },
    description: {
      es: 'Revisa el PDF de tu libro con los requisitos de impresión de Amazon KDP y corrige tamaño de corte, márgenes y número de páginas, en tu equipo.',
      en: 'Check your book PDF against Amazon KDP print requirements and fix trim size, margins and page count, on your device.',
    },
    nav: { es: 'Libro para KDP', en: 'KDP book' },
    open: { es: 'Abrir Preparar para KDP', en: 'Open Prepare for KDP' },
  },
  {
    id: 'check', file: 'comprobar-que-no-se-suben.md',
    path: { es: 'comprobar-que-no-se-suben/', en: 'en/check-files-stay-local/' },
    title: { es: 'Cómo comprobar que una web no sube tus archivos', en: 'How to check that a website does not upload your files' },
    description: {
      es: 'Tres pruebas que puedes hacer en tu navegador, sin instalar nada, para ver qué envía una herramienta de PDF en línea. Con Hilvana como ejemplo.',
      en: 'Three checks you can do in your browser, with nothing to install, to see what an online PDF tool sends. With Hilvana as the example.',
    },
    nav: { es: 'Cómo comprobarlo', en: 'How to check' },
  },
];

const TEXT = {
  es: {
    app: '?lang=es', other: 'English', nav: 'Herramientas', back: 'Abrir Hilvana', privacy: 'Privacidad', contact: 'Contacto',
    locale: 'es_CO', share: 'acerca/share.jpg',
  },
  en: {
    app: '?lang=en', other: 'Español', nav: 'Tools', back: 'Open Hilvana', privacy: 'Privacy', contact: 'Contact',
    locale: 'en_US', share: 'en/about/share.jpg',
  },
} as const;

const SITE = 'https://pdf.jorgegrajales.dev/';

/** Links in the Markdown: these pages by file, tools of the app by "app:id"; the policy files are legal.ts's. */
export function linkMap(lang: LegalLang, depth: number) {
  const up = '../'.repeat(depth);
  return (href: string): string | undefined => {
    const page = TOOL_PAGES.find((p) => p.file === href);
    if (page) return up + page.path[lang];
    const app = /^app:([a-z]+)$/.exec(href);
    if (app) return `${up}${TEXT[lang].app}#/${app[1]}`;
    return undefined;
  };
}

export function toolPages(pagesDir: string, csp: string): { path: string; html: string }[] {
  const out: { path: string; html: string }[] = [];
  for (const info of TOOL_PAGES) {
    const md = readFileSync(new URL(info.file, pagesDir), 'utf8');
    for (const lang of ['es', 'en'] as const) {
      const path = info.path[lang];
      const depth = path.split('/').filter(Boolean).length;
      const up = '../'.repeat(depth);
      const t = TEXT[lang];
      const other = info.path[lang === 'es' ? 'en' : 'es'];
      const links = TOOL_PAGES
        .map((p) => (p === info ? `<a aria-current="page" href="${up}${p.path[lang]}">${p.nav[lang]}</a>` : `<a href="${up}${p.path[lang]}">${p.nav[lang]}</a>`))
        .join('');
      const body = markdown(section(md, lang), lang, depth, linkMap(lang, depth));
      const open = info.tool && info.open
        ? `<p class="cta-row"><a class="cta" href="${up}${t.app}#/${info.tool}">${info.open[lang]}</a></p>\n`
        : '';
      out.push({
        path: `${path}index.html`,
        html: `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<meta name="referrer" content="no-referrer" />
<title>${info.title[lang]} · Hilvana</title>
<meta name="description" content="${info.description[lang]}" />
<link rel="canonical" href="${SITE}${path}" />
<link rel="alternate" hreflang="es" href="${SITE}${info.path.es}" />
<link rel="alternate" hreflang="en" href="${SITE}${info.path.en}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Hilvana" />
<meta property="og:title" content="${info.title[lang]}" />
<meta property="og:description" content="${info.description[lang]}" />
<meta property="og:image" content="${SITE}${t.share}" />
<meta property="og:url" content="${SITE}${path}" />
<meta property="og:locale" content="${t.locale}" />
<meta name="twitter:card" content="summary_large_image" />
<link rel="icon" href="${up}favicon.ico" sizes="32x32" />
<link rel="icon" href="${up}icon.svg" type="image/svg+xml" />
<meta name="theme-color" content="#edf0f2" media="(prefers-color-scheme: light)" />
<meta name="theme-color" content="#0f1621" media="(prefers-color-scheme: dark)" />
<link rel="stylesheet" href="${up}legal/legal.css" />
</head>
<body>
<header class="top">
  <a class="brand" href="${up}${t.app}">Hilvana</a>
  <nav aria-label="${t.nav}">${links}</nav>
  <a class="lang" href="${up}${other}" hreflang="${lang === 'es' ? 'en' : 'es'}" lang="${lang === 'es' ? 'en' : 'es'}">${t.other}</a>
</header>
<main id="main">
<h1>${info.title[lang]}</h1>
<p class="lead">${info.description[lang]}</p>
${open}${body}
${open}</main>
<footer class="foot">
  <a href="${up}${t.app}">${t.back}</a>
  <a href="${up}${LEGAL_PATHS.privacy[lang]}">${t.privacy}</a>
  <a href="mailto:jorge@jorgegrajales.dev">${t.contact}: jorge@jorgegrajales.dev</a>
</footer>
</body>
</html>
`,
      });
    }
  }
  return out;
}
