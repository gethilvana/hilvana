/**
 * The privacy policy, terms, refund policy, pricing and security pages of the site itself
 * (/privacidad/, /terminos/, /reembolsos/, /precios/, /en/privacy/, /en/terms/, /en/refund/,
 * /en/pricing/), built from the Markdown files at the repository root so there is one text to keep
 * up to date. App stores and reviewers ask for a page on the product's own domain.
 *
 * The Markdown in those files is simple (headings, paragraphs, lists, tables, bold, italic, code and
 * links), so a small converter covers it without a dependency. Everything is escaped first.
 */
import { readFileSync } from 'node:fs';

export type LegalLang = 'es' | 'en';
export type LegalDoc = 'privacy' | 'terms' | 'refund' | 'pricing' | 'security';

export interface LegalPage {
  /** Where the page is written, relative to the build folder. */
  path: string;
  html: string;
}

const FILES: Record<LegalDoc, string> = {
  privacy: 'PRIVACY.md', terms: 'TERMS.md', refund: 'REFUND.md', pricing: 'PRICING.md', security: 'SECURITY.md',
};

/** Each page's address, and how the others refer to it. */
export const LEGAL_PATHS: Record<LegalDoc, Record<LegalLang, string>> = {
  privacy: { es: 'privacidad/', en: 'en/privacy/' },
  terms: { es: 'terminos/', en: 'en/terms/' },
  refund: { es: 'reembolsos/', en: 'en/refund/' },
  pricing: { es: 'precios/', en: 'en/pricing/' },
  security: { es: 'seguridad/', en: 'en/security/' },
};

/** Order of the links in the page header. */
const NAV: readonly LegalDoc[] = ['pricing', 'refund', 'privacy', 'terms', 'security'];

const TEXT = {
  es: {
    back: 'Volver a Hilvana', app: '../', other: 'English',
    heading: { privacy: 'Privacidad', terms: 'Términos de uso', refund: 'Reembolsos y cancelación', pricing: 'Precios', security: 'Seguridad' },
    description: {
      privacy: 'Qué datos usa Hilvana, con quién se comparten y cómo borrarlos.',
      terms: 'Condiciones de uso de Hilvana, del asistente y de las licencias.',
      refund: 'Cómo cancelar Hilvana Pro y en qué casos hay reembolso.',
      pricing: 'Qué es gratis en Hilvana y qué cuesta el asistente.',
      security: 'Cómo reportar una vulnerabilidad de seguridad en Hilvana.',
    },
    nav: 'Documentos legales', contact: 'Contacto',
  },
  en: {
    back: 'Back to Hilvana', app: '../../?lang=en', other: 'Español',
    heading: { privacy: 'Privacy', terms: 'Terms of use', refund: 'Refunds and cancellation', pricing: 'Pricing', security: 'Security' },
    description: {
      privacy: 'What data Hilvana uses, who it is shared with and how to delete it.',
      terms: 'Terms of use for Hilvana, the assistant and its licenses.',
      refund: 'How to cancel Hilvana Pro and when a refund is due.',
      pricing: 'What is free in Hilvana and what the assistant costs.',
      security: 'How to report a security vulnerability you find in Hilvana.',
    },
    nav: 'Legal documents', contact: 'Contact',
  },
} as const;

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The two faces these pages use, fetched before the first paint so a late swap does not move the text. */
export function fontPreload(up: string): string {
  return ['atkinson-hyperlegible-next-latin-wght-normal.woff2', 'bricolage-grotesque-latin-wght-normal.woff2']
    .map((f) => `<link rel="preload" href="${up}fonts/landing/${f}" as="font" type="font/woff2" crossorigin />`)
    .join('\n');
}

/** Links to the other Markdown files point to their pages, in the same language. */
function rewriteHref(href: string, lang: LegalLang, depth: number): string {
  const up = '../'.repeat(depth);
  for (const [doc, file] of Object.entries(FILES) as [LegalDoc, string][]) {
    if (href === file) return up + LEGAL_PATHS[doc][lang];
  }
  return href;
}

/** Maps a link written in a Markdown file to its address on the site; undefined leaves it as written. */
export type LinkMap = (href: string) => string | undefined;

/** Bold, italic, code and links, on text that is escaped first. */
export function inline(text: string, lang: LegalLang = 'es', depth = 1, links?: LinkMap): string {
  const codes: string[] = [];
  let s = escape(text).replace(/`([^`]+)`/g, (_, c: string) => `\u0000${codes.push(c) - 1}\u0000`);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) => {
    const raw = href.replace(/&amp;/g, '&');
    const target = links?.(raw) ?? rewriteHref(raw, lang, depth);
    const safe = /^(https?:|mailto:|\.\.?\/|#|[a-z0-9-]+\/)/i.test(target) ? target : '#';
    const external = /^https?:/i.test(safe);
    return `<a href="${escape(safe)}"${external ? ' rel="noopener"' : ''}>${label}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => `<code>${codes[Number(i)]}</code>`);
}

/** Markdown blocks to HTML: headings, paragraphs, nested lists and pipe tables. */
export function markdown(md: string, lang: LegalLang = 'es', depth = 1, links?: LinkMap): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let para: string[] = [];
  const flush = () => {
    if (!para.length) return;
    const text = para.join(' ');
    // A paragraph that is only bold text is a section title in these files ("**Con quién se comparte**").
    const title = /^\*\*([^*]+)\*\*$/.exec(text);
    out.push(title ? `<h2>${inline(title[1]!, lang, depth, links)}</h2>` : `<p>${inline(text, lang, depth, links)}</p>`);
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      // The page title is the h1; the file's own headings start one level below it.
      const level = Math.min(6, heading[1]!.length + 1);
      out.push(`<h${level}>${inline(heading[2]!, lang, depth, links)}</h${level}>`);
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      flush();
      // A list: indentation of two spaces opens a nested one.
      const stack: number[] = [];
      let html = '';
      for (; i < lines.length && /^\s*[-*]\s+/.test(lines[i]!); i++) {
        const m = /^(\s*)[-*]\s+(.*)$/.exec(lines[i]!)!;
        const indent = m[1]!.length;
        if (!stack.length || indent > stack[stack.length - 1]!) { html += '<ul>'; stack.push(indent); }
        else {
          while (stack.length > 1 && indent < stack[stack.length - 1]!) { html += '</li></ul>'; stack.pop(); }
          html += '</li>';
        }
        html += `<li>${inline(m[2]!, lang, depth, links)}`;
      }
      while (stack.length) { html += '</li></ul>'; stack.pop(); }
      out.push(html);
      i--;
      continue;
    }
    if (/^\|.*\|\s*$/.test(line) && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? '')) {
      flush();
      const cells = (row: string) => row.trim().slice(1, -1).split('|').map((c) => c.trim());
      const head = cells(line);
      let html = `<div class="table"><table><thead><tr>${head.map((c) => `<th scope="col">${inline(c, lang, depth, links)}</th>`).join('')}</tr></thead><tbody>`;
      for (i += 2; i < lines.length && /^\|.*\|\s*$/.test(lines[i]!); i++) {
        html += `<tr>${cells(lines[i]!).map((c, k) => (k === 0 ? `<th scope="row">${inline(c, lang, depth, links)}</th>` : `<td>${inline(c, lang, depth, links)}</td>`)).join('')}</tr>`;
      }
      out.push(`${html}</tbody></table></div>`);
      i--;
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    para.push(line.trim());
  }
  flush();
  return out.join('\n');
}

/**
 * One language's part of a bilingual file: the text under "## Español" or "## English". Anything
 * before the first of them that is not the file's title (a date, a note) belongs to both.
 */
export function section(md: string, lang: LegalLang): string {
  const parts = md.replace(/\r\n/g, '\n').split(/^## (Español|English)\s*$/m);
  const preface = parts[0]!.replace(/^# .*$/m, '').trim();
  const wanted = lang === 'es' ? 'Español' : 'English';
  const at = parts.indexOf(wanted);
  if (at < 0) throw new Error(`No "## ${wanted}" section`);
  // A preface written in both languages ("*Versión 1 · …*") is shown as is.
  return `${preface}\n\n${parts[at + 1]!.trim()}`;
}

export function legalPages(root: string, csp: string): LegalPage[] {
  const pages: LegalPage[] = [];
  for (const doc of Object.keys(FILES) as LegalDoc[]) {
    const md = readFileSync(new URL(FILES[doc], root), 'utf8');
    for (const lang of ['es', 'en'] as const) {
      const path = LEGAL_PATHS[doc][lang];
      const depth = path.split('/').filter(Boolean).length;
      const up = '../'.repeat(depth);
      const t = TEXT[lang];
      const other = LEGAL_PATHS[doc][lang === 'es' ? 'en' : 'es'];
      const links = NAV
        .map((d) => (d === doc ? `<a aria-current="page" href="${up}${LEGAL_PATHS[d][lang]}">${t.heading[d]}</a>` : `<a href="${up}${LEGAL_PATHS[d][lang]}">${t.heading[d]}</a>`))
        .join('');
      const body = markdown(section(md, lang), lang, depth);
      pages.push({
        path: `${path}index.html`,
        html: `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<meta name="referrer" content="no-referrer" />
<title>${t.heading[doc]} · Hilvana</title>
<meta name="description" content="${t.description[doc]}" />
<link rel="canonical" href="https://pdf.jorgegrajales.dev/${path}" />
<link rel="alternate" hreflang="es" href="https://pdf.jorgegrajales.dev/${LEGAL_PATHS[doc].es}" />
<link rel="alternate" hreflang="en" href="https://pdf.jorgegrajales.dev/${LEGAL_PATHS[doc].en}" />
<link rel="icon" href="${up}icon.svg" type="image/svg+xml" />
<meta name="theme-color" content="#edf0f2" media="(prefers-color-scheme: light)" />
<meta name="theme-color" content="#0f1621" media="(prefers-color-scheme: dark)" />
${fontPreload(up)}
<link rel="stylesheet" href="${up}legal/legal.css" />
</head>
<body>
<header class="top">
  <a class="brand" href="${lang === 'es' ? up : `${up}?lang=en`}">Hilvana</a>
  <nav aria-label="${t.nav}">${links}</nav>
  <a class="lang" href="${up}${other}" hreflang="${lang === 'es' ? 'en' : 'es'}" lang="${lang === 'es' ? 'en' : 'es'}">${t.other}</a>
</header>
<main id="main">
<h1>${t.heading[doc]}</h1>
${body}
</main>
<footer class="foot">
  <a href="${lang === 'es' ? up : `${up}?lang=en`}">${t.back}</a>
  <a href="mailto:jorge@jorgegrajales.dev">${t.contact}: jorge@jorgegrajales.dev</a>
</footer>
</body>
</html>
`,
      });
    }
  }
  return pages;
}
