// The pages for search engines, one per tool (tool-pages.ts): served, in their language, with the
// site's policy, and with a button that opens the tool in the app.
import { test, expect } from './test';
import { open } from './helpers';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;
const PAGES = [
  { url: '/unir-pdf/', lang: 'es', open: 'Abrir Unir PDF', tool: '#/merge', heading: 'Unir PDF' },
  { url: '/en/merge-pdf/', lang: 'en', open: 'Open Merge PDF', tool: '#/merge', heading: 'Merge PDF' },
  { url: '/comprimir-pdf/', lang: 'es', open: 'Abrir Comprimir', tool: '#/compress', heading: 'Comprimir' },
  { url: '/en/compress-pdf/', lang: 'en', open: 'Open Compress', tool: '#/compress', heading: 'Compress' },
  { url: '/pdf-a-word/', lang: 'es', open: 'Abrir PDF a Word', tool: '#/toword', heading: 'PDF a Word' },
  { url: '/en/pdf-to-word/', lang: 'en', open: 'Open PDF to Word', tool: '#/toword', heading: 'PDF to Word' },
  { url: '/firmar-pdf/', lang: 'es', open: 'Abrir Firmar', tool: '#/sign', heading: 'Firmar' },
  { url: '/en/sign-pdf/', lang: 'en', open: 'Open Sign', tool: '#/sign', heading: 'Sign' },
  { url: '/interior-libro-kdp/', lang: 'es', open: 'Abrir Preparar para KDP', tool: '#/kdp', heading: 'Preparar para KDP' },
  { url: '/en/kdp-book-interior/', lang: 'en', open: 'Open Prepare for KDP', tool: '#/kdp', heading: 'Prepare for KDP' },
  { url: '/dividir-pdf/', lang: 'es', open: 'Abrir Dividir', tool: '#/split', heading: 'Dividir' },
  { url: '/en/split-pdf/', lang: 'en', open: 'Open Split', tool: '#/split', heading: 'Split' },
  { url: '/jpg-a-pdf/', lang: 'es', open: 'Abrir Imágenes a PDF', tool: '#/images', heading: 'Imágenes a PDF' },
  { url: '/en/jpg-to-pdf/', lang: 'en', open: 'Open Images to PDF', tool: '#/images', heading: 'Images to PDF' },
  { url: '/pdf-a-jpg/', lang: 'es', open: 'Abrir PDF a imágenes', tool: '#/toimages', heading: 'PDF a imágenes' },
  { url: '/en/pdf-to-jpg/', lang: 'en', open: 'Open PDF to images', tool: '#/toimages', heading: 'PDF to images' },
  { url: '/ocr-pdf/', lang: 'es', open: 'Abrir Reconocer texto', tool: '#/ocr', heading: 'Reconocer texto (OCR)' },
  { url: '/en/ocr-pdf/', lang: 'en', open: 'Open Recognize text', tool: '#/ocr', heading: 'Recognize text (OCR)' },
  { url: '/tachar-datos-pdf/', lang: 'es', open: 'Abrir Tachar información', tool: '#/redact', heading: 'Tachar información' },
  { url: '/en/redact-pdf/', lang: 'en', open: 'Open Redact', tool: '#/redact', heading: 'Redact' },
  { url: '/quitar-contrasena-pdf/', lang: 'es', open: 'Abrir Quitar contraseña', tool: '#/unlock', heading: 'Quitar contraseña' },
  { url: '/en/remove-pdf-password/', lang: 'en', open: 'Open Remove password', tool: '#/unlock', heading: 'Remove password' },
  { url: '/proteger-pdf/', lang: 'es', open: 'Abrir Proteger con contraseña', tool: '#/protect', heading: 'Proteger con contraseña' },
  { url: '/en/password-protect-pdf/', lang: 'en', open: 'Open Password protect', tool: '#/protect', heading: 'Password protect' },
  { url: '/rellenar-formulario-pdf/', lang: 'es', open: 'Abrir Llenar formulario', tool: '#/form', heading: 'Llenar formulario' },
  { url: '/en/fill-pdf-form/', lang: 'en', open: 'Open Fill in a form', tool: '#/form', heading: 'Fill in a form' },
  { url: '/numerar-paginas-pdf/', lang: 'es', open: 'Abrir Numerar páginas', tool: '#/number', heading: 'Numerar páginas' },
  { url: '/en/add-page-numbers-pdf/', lang: 'en', open: 'Open Number pages', tool: '#/number', heading: 'Number pages' },
  { url: '/marca-de-agua-pdf/', lang: 'es', open: 'Abrir Marca de agua', tool: '#/watermark', heading: 'Marca de agua' },
  { url: '/en/watermark-pdf/', lang: 'en', open: 'Open Watermark', tool: '#/watermark', heading: 'Watermark' },
  { url: '/word-a-pdf/', lang: 'es', open: 'Abrir Word a PDF', tool: '#/word', heading: 'Word a PDF' },
  { url: '/en/word-to-pdf/', lang: 'en', open: 'Open Word to PDF', tool: '#/word', heading: 'Word to PDF' },
  { url: '/rotar-pdf/', lang: 'es', open: 'Abrir Girar páginas', tool: '#/rotate', heading: 'Girar páginas' },
  { url: '/en/rotate-pdf/', lang: 'en', open: 'Open Rotate pages', tool: '#/rotate', heading: 'Rotate pages' },
  { url: '/recortar-pdf/', lang: 'es', open: 'Abrir Recortar páginas', tool: '#/crop', heading: 'Recortar páginas' },
  { url: '/en/crop-pdf/', lang: 'en', open: 'Open Crop pages', tool: '#/crop', heading: 'Crop pages' },
  { url: '/extraer-paginas-pdf/', lang: 'es', open: 'Abrir Organizar páginas', tool: '#/pages', heading: 'Organizar páginas' },
  { url: '/en/extract-pdf-pages/', lang: 'en', open: 'Open Arrange pages', tool: '#/pages', heading: 'Arrange pages' },
  { url: '/extraer-imagenes-pdf/', lang: 'es', open: 'Abrir Extraer imágenes', tool: '#/extract', heading: 'Extraer imágenes' },
  { url: '/en/extract-images-from-pdf/', lang: 'en', open: 'Open Extract images', tool: '#/extract', heading: 'Extract images' },
  { url: '/pdf-a-excel/', lang: 'es', open: 'Abrir PDF a Excel', tool: '#/toexcel', heading: 'PDF a Excel' },
  { url: '/en/pdf-to-excel/', lang: 'en', open: 'Open PDF to Excel', tool: '#/toexcel', heading: 'PDF to Excel' },
];
const CHECK = [
  { url: '/comprobar-que-no-se-suben/', lang: 'es', h1: 'Cómo comprobar que una web no sube tus archivos' },
  { url: '/en/check-files-stay-local/', lang: 'en', h1: 'How to check that a website does not upload your files' },
];

for (const p of [...PAGES, ...CHECK]) {
  test(`${p.url} is served in its language, with the site's styles and nothing failing`, async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
    page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
    await page.goto(p.url);
    await expect(page.locator('html')).toHaveAttribute('lang', p.lang);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    if ('h1' in p) await expect(page.getByRole('heading', { level: 1 })).toHaveText(p.h1);
    await expect(page.locator('footer a[href="mailto:jorge@jorgegrajales.dev"]')).toHaveCount(1);
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Atkinson');
    expect(problems).toEqual([]);
  });
}

for (const p of PAGES) {
  test(`${p.url} opens its tool in the app, in the same language`, async ({ page }) => {
    await page.goto(p.url);
    await page.getByRole('link', { name: p.open }).first().click();
    await expect(page).toHaveURL(new RegExp(`${p.tool.replace('/', '\\/')}$`));
    await expect(page.locator('html')).toHaveAttribute('lang', p.lang);
    await expect(page.locator('h1')).toHaveText(p.heading);
  });
}

test('the Spanish page links to its English pair and back', async ({ page }) => {
  await page.goto('/firmar-pdf/');
  await page.locator('header .lang').click();
  await expect(page).toHaveURL(/\/en\/sign-pdf\/$/);
  await page.locator('header .lang').click();
  await expect(page).toHaveURL(/\/firmar-pdf\/$/);
});

test('the tool pages carry the app\'s Content-Security-Policy and nothing inline', async () => {
  const app = await readFile(path.join(dist, 'index.html'), 'utf8');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(app)![1]!;
  for (const p of [...PAGES, ...CHECK]) {
    const html = await readFile(path.join(dist, p.url, 'index.html'), 'utf8');
    expect(/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1], p.url).toBe(csp);
    expect(html, p.url).not.toMatch(/<script|<style[\s>]|\sstyle="/);
  }
});

test('the app\'s footer and the product page lead to the guides, in their language', async ({ page }) => {
  await open(page, 'merge');
  // Leaving before the service worker script finishes makes WebKit report that the load was blocked.
  await page.evaluate(async () => { if ('serviceWorker' in navigator) await navigator.serviceWorker.ready; });
  await page.locator('.foot-guides').getByRole('link', { name: 'Cómo unir PDF' }).click();
  await expect(page).toHaveURL(/\/unir-pdf\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Unir PDF sin subir los archivos');
  await page.goto('/en/about/');
  await page.locator('#guias').getByRole('link', { name: 'Sign a PDF for free without uploading it' }).click();
  await expect(page).toHaveURL(/\/en\/sign-pdf\/$/);
  await page.goto('/acerca/');
  await page.locator('#privacidad').getByRole('link', { name: 'Cómo comprobar que una web no sube tus archivos' }).click();
  await expect(page).toHaveURL(/\/comprobar-que-no-se-suben\/$/);
});

test('every guide lists the others under the page', async ({ page }) => {
  await page.goto('/unir-pdf/');
  await page.locator('nav.more').getByRole('link', { name: 'Tachar datos en un PDF de verdad, no solo taparlos' }).click();
  await expect(page).toHaveURL(/\/tachar-datos-pdf\/$/);
  await expect(page.locator('header nav a[aria-current="page"]')).toHaveText('Tachar datos');
  await page.locator('nav.more').getByRole('link', { name: 'Dividir un PDF en varios archivos' }).click();
  await expect(page).toHaveURL(/\/dividir-pdf\/$/);
  await page.goto('/');
  await page.evaluate(async () => { if ('serviceWorker' in navigator) await navigator.serviceWorker.ready; });
  await page.locator('.foot-guides').getByRole('link', { name: 'Todas las guías' }).click();
  await expect(page).toHaveURL(/\/acerca\/#guias$/);
});
