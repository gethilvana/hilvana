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
import { LEGAL_PATHS, fontPreload, markdown, section, type LegalLang } from './legal';
import type { ToolId } from './src/i18n';

export type ToolPageId =
  | 'check' | 'merge' | 'compress' | 'toword' | 'sign' | 'kdp'
  | 'split' | 'images' | 'toimages' | 'ocr' | 'redact' | 'unlock'
  | 'protect' | 'form' | 'number' | 'watermark' | 'word' | 'rotate' | 'crop' | 'pages' | 'extract' | 'toexcel';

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
  /** Listed in every page's header and in the app's footer; the rest are under "More guides". */
  featured?: true;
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
    featured: true,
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
    featured: true,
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
    featured: true,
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
    featured: true,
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
    featured: true,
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
    featured: true,
  },
  {
    id: 'split', tool: 'split', file: 'dividir-pdf.md',
    path: { es: 'dividir-pdf/', en: 'en/split-pdf/' },
    title: { es: 'Dividir un PDF en varios archivos', en: 'Split a PDF into several files' },
    description: {
      es: 'Separa un PDF en una página por archivo o en las partes que elijas, sin que salga de tu equipo. Gratis, sin registro y de código abierto.',
      en: 'Break a PDF into one page per file or into the parts you choose, without it leaving your device. Free, no sign-up, open source.',
    },
    nav: { es: 'Dividir PDF', en: 'Split PDF' },
    open: { es: 'Abrir Dividir', en: 'Open Split' },
  },
  {
    id: 'images', tool: 'images', file: 'jpg-a-pdf.md',
    path: { es: 'jpg-a-pdf/', en: 'en/jpg-to-pdf/' },
    title: { es: 'JPG a PDF: convertir fotos en un PDF sin subirlas', en: 'JPG to PDF without uploading your photos' },
    description: {
      es: 'Junta fotos JPG, PNG o HEIC del iPhone en un solo PDF, en el orden que elijas y en tamaño A4 o Carta si lo necesitas. En tu equipo.',
      en: 'Put JPG, PNG or iPhone HEIC photos into a single PDF, in the order you choose and on A4 or Letter pages if you need them. On your device.',
    },
    nav: { es: 'JPG a PDF', en: 'JPG to PDF' },
    open: { es: 'Abrir Imágenes a PDF', en: 'Open Images to PDF' },
  },
  {
    id: 'toimages', tool: 'toimages', file: 'pdf-a-jpg.md',
    path: { es: 'pdf-a-jpg/', en: 'en/pdf-to-jpg/' },
    title: { es: 'PDF a JPG: guardar las páginas como imágenes', en: 'PDF to JPG: save the pages as images' },
    description: {
      es: 'Convierte las páginas de un PDF en imágenes JPG o PNG a 72, 150 o 300 ppp, sin metadatos y sin subir el archivo.',
      en: 'Turn the pages of a PDF into JPG or PNG images at 72, 150 or 300 ppi, with no metadata and without uploading the file.',
    },
    nav: { es: 'PDF a JPG', en: 'PDF to JPG' },
    open: { es: 'Abrir PDF a imágenes', en: 'Open PDF to images' },
  },
  {
    id: 'ocr', tool: 'ocr', file: 'ocr-pdf.md',
    path: { es: 'ocr-pdf/', en: 'en/ocr-pdf/' },
    title: { es: 'OCR en PDF: buscar y copiar el texto de un escaneo', en: 'OCR a PDF: search and copy the text of a scan' },
    description: {
      es: 'Reconoce el texto de un PDF escaneado, en español o inglés, para que puedas buscarlo y copiarlo. Se ve igual y el reconocimiento ocurre en tu equipo.',
      en: 'Recognize the text of a scanned PDF, in Spanish or English, so you can search and copy it. It looks the same and recognition runs on your device.',
    },
    nav: { es: 'OCR', en: 'OCR' },
    open: { es: 'Abrir Reconocer texto', en: 'Open Recognize text' },
  },
  {
    id: 'redact', tool: 'redact', file: 'tachar-datos-pdf.md',
    path: { es: 'tachar-datos-pdf/', en: 'en/redact-pdf/' },
    title: { es: 'Tachar datos en un PDF de verdad, no solo taparlos', en: 'Redact a PDF for real, not just cover it up' },
    description: {
      es: 'Elimina del archivo números de cuenta, nombres o zonas de la página antes de compartir un PDF, y comprueba el resultado. En tu equipo.',
      en: 'Remove account numbers, names or areas of the page from the file before you share a PDF, and check the result. On your device.',
    },
    nav: { es: 'Tachar datos', en: 'Redact' },
    open: { es: 'Abrir Tachar información', en: 'Open Redact' },
  },
  {
    id: 'unlock', tool: 'unlock', file: 'quitar-contrasena-pdf.md',
    path: { es: 'quitar-contrasena-pdf/', en: 'en/remove-pdf-password/' },
    title: { es: 'Quitar la contraseña de un PDF que ya conoces', en: 'Remove a PDF password you already know' },
    description: {
      es: 'Guarda una copia de tu PDF sin contraseña ni restricciones de copiar o imprimir. La contraseña se usa solo en tu navegador.',
      en: 'Save a copy of your PDF without its password or its copy and print restrictions. The password is used only in your browser.',
    },
    nav: { es: 'Quitar contraseña', en: 'Remove password' },
    open: { es: 'Abrir Quitar contraseña', en: 'Open Remove password' },
  },
  {
    id: 'protect', tool: 'protect', file: 'proteger-pdf.md',
    path: { es: 'proteger-pdf/', en: 'en/password-protect-pdf/' },
    title: { es: 'Proteger un PDF con contraseña', en: 'Password protect a PDF' },
    description: {
      es: 'Cifra un PDF con AES de 256 bits para que solo se abra con tu contraseña, o limita imprimir y copiar. La contraseña no sale de tu equipo.',
      en: 'Encrypt a PDF with 256-bit AES so it only opens with your password, or limit printing and copying. The password never leaves your device.',
    },
    nav: { es: 'Proteger', en: 'Protect' },
    open: { es: 'Abrir Proteger con contraseña', en: 'Open Password protect' },
  },
  {
    id: 'form', tool: 'form', file: 'rellenar-formulario-pdf.md',
    path: { es: 'rellenar-formulario-pdf/', en: 'en/fill-pdf-form/' },
    title: { es: 'Rellenar un formulario PDF sin imprimirlo', en: 'Fill in a PDF form without printing it' },
    description: {
      es: 'Llena los campos de una solicitud o un formato en PDF y, si quieres, déjalo fijo para que no se pueda editar. Todo en tu equipo.',
      en: 'Fill in the fields of a PDF application or template and, if you like, lock it so it can no longer be edited. All on your device.',
    },
    nav: { es: 'Rellenar formulario', en: 'Fill in a form' },
    open: { es: 'Abrir Llenar formulario', en: 'Open Fill in a form' },
  },
  {
    id: 'number', tool: 'number', file: 'numerar-paginas-pdf.md',
    path: { es: 'numerar-paginas-pdf/', en: 'en/add-page-numbers-pdf/' },
    title: { es: 'Numerar las páginas de un PDF', en: 'Add page numbers to a PDF' },
    description: {
      es: 'Escribe «Página 1 de 10», o el formato que quieras, en cada hoja de un PDF, arriba o abajo. Sin subir el archivo y sin registro.',
      en: 'Write “Page 1 of 10”, or the format you like, on every page of a PDF, at the top or bottom. Without uploading the file and with no sign-up.',
    },
    nav: { es: 'Numerar páginas', en: 'Page numbers' },
    open: { es: 'Abrir Numerar páginas', en: 'Open Number pages' },
  },
  {
    id: 'watermark', tool: 'watermark', file: 'marca-de-agua-pdf.md',
    path: { es: 'marca-de-agua-pdf/', en: 'en/watermark-pdf/' },
    title: { es: 'Poner marca de agua a un PDF', en: 'Add a watermark to a PDF' },
    description: {
      es: 'Escribe CONFIDENCIAL, BORRADOR o el texto que quieras en diagonal sobre las páginas de un PDF, con la opacidad que elijas. En tu equipo.',
      en: 'Write CONFIDENTIAL, DRAFT or any text diagonally across the pages of a PDF, at the opacity you choose. On your device.',
    },
    nav: { es: 'Marca de agua', en: 'Watermark' },
    open: { es: 'Abrir Marca de agua', en: 'Open Watermark' },
  },
  {
    id: 'word', tool: 'word', file: 'word-a-pdf.md',
    path: { es: 'word-a-pdf/', en: 'en/word-to-pdf/' },
    title: { es: 'Word a PDF sin tener Word instalado', en: 'Word to PDF without Word installed' },
    description: {
      es: 'Convierte documentos .docx en PDF con texto seleccionable, uno o varios a la vez, sin subirlos. Gratis, sin registro y de código abierto.',
      en: 'Turn .docx documents into PDF with selectable text, one or several at a time, without uploading them. Free, no sign-up, open source.',
    },
    nav: { es: 'Word a PDF', en: 'Word to PDF' },
    open: { es: 'Abrir Word a PDF', en: 'Open Word to PDF' },
  },
  {
    id: 'rotate', tool: 'rotate', file: 'rotar-pdf.md',
    path: { es: 'rotar-pdf/', en: 'en/rotate-pdf/' },
    title: { es: 'Girar las páginas de un PDF y guardarlo así', en: 'Rotate PDF pages and save them that way' },
    description: {
      es: 'Endereza las páginas de un escaneo que quedaron de lado o al revés, todas o las que elijas, sin perder calidad y sin subir el archivo.',
      en: 'Straighten scanned pages that came out sideways or upside down, all of them or the ones you pick, with no quality loss and no upload.',
    },
    nav: { es: 'Girar páginas', en: 'Rotate pages' },
    open: { es: 'Abrir Girar páginas', en: 'Open Rotate pages' },
  },
  {
    id: 'crop', tool: 'crop', file: 'recortar-pdf.md',
    path: { es: 'recortar-pdf/', en: 'en/crop-pdf/' },
    title: { es: 'Recortar los márgenes de un PDF', en: 'Crop the margins of a PDF' },
    description: {
      es: 'Quita los bordes en blanco de las páginas de un PDF, o un margen fijo en milímetros, para leerlo mejor en pantalla. En tu equipo.',
      en: 'Trim the blank borders from the pages of a PDF, or a fixed margin in millimeters, so it reads better on screen. On your device.',
    },
    nav: { es: 'Recortar', en: 'Crop' },
    open: { es: 'Abrir Recortar páginas', en: 'Open Crop pages' },
  },
  {
    id: 'pages', tool: 'pages', file: 'extraer-paginas-pdf.md',
    path: { es: 'extraer-paginas-pdf/', en: 'en/extract-pdf-pages/' },
    title: { es: 'Extraer páginas de un PDF', en: 'Extract pages from a PDF' },
    description: {
      es: 'Quédate solo con las páginas que necesitas de un PDF, en el orden que quieras, sin perder calidad y sin que el archivo salga de tu equipo.',
      en: 'Keep only the pages you need from a PDF, in the order you want, with no quality loss and without the file leaving your device.',
    },
    nav: { es: 'Extraer páginas', en: 'Extract pages' },
    open: { es: 'Abrir Organizar páginas', en: 'Open Arrange pages' },
  },
  {
    id: 'extract', tool: 'extract', file: 'extraer-imagenes-pdf.md',
    path: { es: 'extraer-imagenes-pdf/', en: 'en/extract-images-from-pdf/' },
    title: { es: 'Extraer las imágenes de un PDF en su calidad original', en: 'Extract the images from a PDF at their original quality' },
    description: {
      es: 'Saca las fotos e ilustraciones de un PDF como archivos sueltos: los JPEG tal como están y las demás en PNG. Sin subir el archivo.',
      en: 'Take the photos and illustrations out of a PDF as separate files: JPEGs as they are and the rest as PNG. Without uploading the file.',
    },
    nav: { es: 'Extraer imágenes', en: 'Extract images' },
    open: { es: 'Abrir Extraer imágenes', en: 'Open Extract images' },
  },
  {
    id: 'toexcel', tool: 'toexcel', file: 'pdf-a-excel.md',
    path: { es: 'pdf-a-excel/', en: 'en/pdf-to-excel/' },
    title: { es: 'PDF a Excel gratis, sin subir el archivo', en: 'PDF to Excel for free, without uploading the file' },
    description: {
      es: 'Pasa las tablas de un PDF a Excel, con las cifras como números. Para extractos, facturas y reportes. La conversión ocurre en tu equipo.',
      en: 'Turn the tables in a PDF into Excel, with the figures as numbers. For statements, invoices and reports. The conversion happens on your device.',
    },
    nav: { es: 'PDF a Excel', en: 'PDF to Excel' },
    open: { es: 'Abrir PDF a Excel', en: 'Open PDF to Excel' },
  },
];

const TEXT = {
  es: {
    app: '?lang=es', other: 'English', nav: 'Herramientas', more: 'Más guías', back: 'Abrir Hilvana', privacy: 'Privacidad', contact: 'Contacto',
    locale: 'es_CO', share: 'acerca/share.jpg',
  },
  en: {
    app: '?lang=en', other: 'Español', nav: 'Tools', more: 'More guides', back: 'Open Hilvana', privacy: 'Privacy', contact: 'Contact',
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
      // The header names the main guides (and this one); every other guide is listed under the page.
      const links = TOOL_PAGES
        .filter((p) => p.featured || p === info)
        .map((p) => (p === info ? `<a aria-current="page" href="${up}${p.path[lang]}">${p.nav[lang]}</a>` : `<a href="${up}${p.path[lang]}">${p.nav[lang]}</a>`))
        .join('');
      const more = TOOL_PAGES
        .filter((p) => !p.featured && p !== info)
        .map((p) => `<li><a href="${up}${p.path[lang]}">${p.title[lang]}</a></li>`)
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
${fontPreload(up)}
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
<nav class="more" aria-labelledby="more-guides">
  <h2 id="more-guides">${t.more}</h2>
  <ul>${more}</ul>
</nav>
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
