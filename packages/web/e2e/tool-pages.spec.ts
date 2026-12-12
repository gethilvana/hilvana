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
