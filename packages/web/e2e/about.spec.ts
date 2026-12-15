// The product page: /acerca/ (Spanish) and /en/about/ (English). Plain HTML on tasteskill's kit (public/kit),
// held to the app's own privacy rules: the same Content-Security-Policy, nothing loaded from another site.
import { test, expect } from './test';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;
const PAGES = [
  { url: '/acerca/', file: 'acerca/index.html', lang: 'es', h1: 'Herramientas de PDF que no suben tus archivos', open: 'Abrir Hilvana', other: '/en/about/' },
  { url: '/en/about/', file: 'en/about/index.html', lang: 'en', h1: 'PDF tools that never upload your files', open: 'Open Hilvana', other: '/acerca/' },
];
/** Links people may click on the page (the code, the package, the author, the MCP directories that list Hilvana). Nothing on it is fetched from these. */
const LINKS = /^https:\/\/(github\.com\/gethilvana\/hilvana(\/|$)|www\.npmjs\.com\/package\/hilvana$|jorgegrajales\.dev$|registry\.modelcontextprotocol\.io\/v0\/servers\?search=io\.github\.gethilvana\/hilvana$|serverdex\.io\/server\/io-github-gethilvana-hilvana\?utm_source=badge$|glama\.ai\/mcp\/servers\/gethilvana\/hilvana$|mcprush\.com\/to\/hilvana-mcp\?ref=badge$|pdf\.jorgegrajales\.dev\/(acerca|en\/about)\/(share\.jpg)?$)/;

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p));
    else out.push(p);
  }
  return out;
}

for (const p of PAGES) {
  test(`the ${p.lang} product page loads its own files only, with no errors`, async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
    page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
    await page.goto(p.url);
    await expect(page.locator('html')).toHaveAttribute('lang', p.lang);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(p.h1);
    // the moments, the effect and the fragments all run: scroll the whole page
    for (let y = 0; y < 12; y++) { await page.mouse.wheel(0, 700); await page.waitForTimeout(100); }
    expect(problems).toEqual([]);
    // the main action opens the app; the other language is one click away
    await expect(page.locator('main').getByRole('link', { name: p.open })).toHaveAttribute('href', `/?lang=${p.lang}#/merge`);
    await expect(page.locator(`footer a[href="${p.other}"]`)).toHaveCount(1);
  });
}

test('the product pages carry the app\'s Content-Security-Policy and nothing inline', async () => {
  const app = await readFile(path.join(dist, 'index.html'), 'utf8');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(app)![1]!;
  for (const p of PAGES) {
    const html = await readFile(path.join(dist, p.file), 'utf8');
    expect(/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1], p.file).toBe(csp);
    expect(html, `${p.file}: a style attribute (blocked by the CSP)`).not.toMatch(/\sstyle="/);
    expect(html, `${p.file}: an inline <style>`).not.toMatch(/<style[\s>]/);
    expect(html.match(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/json")[^>]*>/g) ?? [], `${p.file}: an inline script`).toEqual([]);
    // everything it loads is its own; the other-site addresses are links to click
    expect([...html.matchAll(/<(?:script|img)[^>]+src="(https?:[^"]+)"/g)].map((m) => m[1])).toEqual([]);
    expect([...html.matchAll(/<link[^>]+rel="(?:stylesheet|modulepreload|icon)"[^>]+href="(https?:[^"]+)"/g)].map((m) => m[1])).toEqual([]);
    const other = [...html.matchAll(/(?:href|content)="(https?:[^"]+)"/g)].map((m) => m[1]!).filter((u) => !LINKS.test(u));
    expect(other, p.file).toEqual([]);
  }
  // the kit's code names no other site it could load from (an SVG namespace and a map link it never builds here)
  const found = new Set<string>();
  for (const f of (await walk(path.join(dist, 'kit'))).filter((x) => /\.(js|css)$/.test(x))) {
    for (const m of (await readFile(f, 'utf8')).matchAll(/https?:\/\/[^\s"'`)<>\\]+/g)) {
      if (!/^http:\/\/www\.w3\.org\/|^https:\/\/www\.openstreetmap\.org\/search/.test(m[0])) found.add(m[0]);
    }
  }
  expect([...found]).toEqual([]);
});

test('the app links to the product page in its language', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Qué es Hilvana' }).click();
  await expect(page).toHaveURL(/\/acerca\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(PAGES[0]!.h1);
});

test('robots.txt points to the sitemap, and every page in it is served', async ({ page }) => {
  const robots = await (await page.request.get('/robots.txt')).text();
  expect(robots).toContain('Sitemap: https://pdf.jorgegrajales.dev/sitemap.xml');
  const sitemap = await (await page.request.get('/sitemap.xml')).text();
  const locs = [...sitemap.matchAll(/<loc>https:\/\/pdf\.jorgegrajales\.dev(\/[^<]*)<\/loc>/g)].map((m) => m[1]!);
  expect(locs).toEqual(['/acerca/', '/en/about/', '/', '/privacidad/', '/en/privacy/', '/terminos/', '/en/terms/', '/precios/', '/en/pricing/', '/reembolsos/', '/en/refund/', '/seguridad/', '/en/security/',
    '/unir-pdf/', '/en/merge-pdf/', '/comprimir-pdf/', '/en/compress-pdf/', '/pdf-a-word/', '/en/pdf-to-word/',
    '/firmar-pdf/', '/en/sign-pdf/', '/interior-libro-kdp/', '/en/kdp-book-interior/', '/comprobar-que-no-se-suben/', '/en/check-files-stay-local/',
    '/dividir-pdf/', '/en/split-pdf/', '/jpg-a-pdf/', '/en/jpg-to-pdf/', '/pdf-a-jpg/', '/en/pdf-to-jpg/', '/ocr-pdf/', '/en/ocr-pdf/', '/tachar-datos-pdf/', '/en/redact-pdf/', '/quitar-contrasena-pdf/', '/en/remove-pdf-password/', '/proteger-pdf/', '/en/password-protect-pdf/', '/rellenar-formulario-pdf/', '/en/fill-pdf-form/', '/numerar-paginas-pdf/', '/en/add-page-numbers-pdf/', '/marca-de-agua-pdf/', '/en/watermark-pdf/', '/word-a-pdf/', '/en/word-to-pdf/', '/rotar-pdf/', '/en/rotate-pdf/', '/recortar-pdf/', '/en/crop-pdf/', '/extraer-paginas-pdf/', '/en/extract-pdf-pages/', '/extraer-imagenes-pdf/', '/en/extract-images-from-pdf/', '/pdf-a-excel/', '/en/pdf-to-excel/']);
  for (const loc of locs) expect((await page.request.get(loc)).status(), loc).toBe(200);
});

test('the app\'s own address shows a share card, and /favicon.ico is served', async ({ page }) => {
  const html = await readFile(path.join(dist, 'index.html'), 'utf8');
  for (const tag of [
    '<meta property="og:image" content="https://pdf.jorgegrajales.dev/acerca/share.jpg"',
    '<meta property="og:url" content="https://pdf.jorgegrajales.dev/"',
    '<meta name="twitter:card" content="summary_large_image"',
    '<link rel="canonical" href="https://pdf.jorgegrajales.dev/"',
    '<link rel="alternate" hreflang="en" href="https://pdf.jorgegrajales.dev/?lang=en"',
  ]) expect(html, tag).toContain(tag);
  const ico = await page.request.get('/favicon.ico');
  expect(ico.status()).toBe(200);
  expect([...(await ico.body()).subarray(0, 4)]).toEqual([0, 0, 1, 0]); // an icon file, not the app's page
});

test('on a short laptop window nothing in the product page runs over the next section', async ({ page }) => {
  // 1366 × 620: a laptop with its browser bars. The kit fixed sections at one screen from 1280 up, so the
  // questions slid under the footer and the name set large covered the footer's columns.
  await page.setViewportSize({ width: 1366, height: 620 });
  for (const url of ['/acerca/', '/en/about/']) {
    await page.goto(url);
    const r = await page.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      return {
        word: box('.close__word').bottom, links: box('.closing__links').top,
        legal: box('.footer__legal').bottom, footer: box('footer.closing').bottom,
        faq: box('#preguntas').bottom, privacy: box('#privacidad').bottom,
      };
    });
    expect(r.word, url).toBeLessThanOrEqual(r.links);
    expect(r.legal, url).toBeLessThanOrEqual(r.footer);
    expect(r.faq, url).toBeLessThanOrEqual(r.privacy);
  }
});

test('the product page opens the app in its own language, whatever the browser says', async ({ browser }) => {
  for (const [locale, url, open, title] of [
    ['es-CO', '/en/about/', 'Open Hilvana', 'Merge PDF'],
    ['en-US', '/acerca/', 'Abrir Hilvana', 'Unir PDF'],
  ] as const) {
    const context = await browser.newContext({ locale });
    const page = await context.newPage();
    await page.goto(url);
    await page.locator('main').getByRole('link', { name: open }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(page).toHaveURL(/\/#\/merge$/); // the parameter leaves the address once read
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title); // and stays the choice
    await context.close();
  }
});

test('each tool card on the product page opens its tool', async ({ page }) => {
  await page.goto('/en/about/');
  await page.locator('#herramientas').getByRole('link', { name: 'Redact a PDF for real', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Redact');
  // Leaving before the service worker script finishes makes WebKit report that the load was blocked.
  await page.evaluate(async () => { if ('serviceWorker' in navigator) await navigator.serviceWorker.ready; });
  await page.goto('/acerca/');
  await expect(page.getByRole('link', { name: 'Ver herramientas' })).toHaveAttribute('href', '#herramientas');
});
