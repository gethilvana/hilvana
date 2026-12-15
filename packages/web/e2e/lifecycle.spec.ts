// R5 · Offline use and updates. R11 · What gets deployed.
import { test, expect } from './test';
import { createServer, type Server } from 'node:http';
import { cp, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { addFiles, download, fx, open, pageTexts, runTool } from './helpers';

const dist = new URL('../dist/', import.meta.url).pathname;

test('Word conversion works offline once its fonts were used', async ({ page, context }) => {
  await open(page, 'word');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await addFiles(page, 'contrato.docx'); // online: fonts are fetched and kept
  await context.setOffline(true);
  await page.reload();
  await addFiles(page, 'contrato.docx');
  await runTool(page);
  expect((await pageTexts((await download(page)).bytes))[0]).toContain('Contrato de prestación de servicios');
});

// QA report of 7 December 2026 (R13b, EX-01): offline before Word's fonts were ever fetched, the row showed
// "No font files found for carlito" in English and stayed broken after reconnecting; in Merge the result
// said "Done" with the Word file missing.
test('Word offline before its first use: says to connect, retries by itself, and Merge says the PDF is partial', async ({ page, context, browserName }) => {
  // Firefox's offline emulation does not reach the service worker's own requests: they still get through.
  test.skip(browserName === 'firefox', 'offline emulation does not cover service worker requests in Firefox');
  test.setTimeout(120_000); // converts the same Word file twice, the second time after reconnecting
  await open(page, 'merge');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await addFiles(page, 'factura-octubre.pdf', 'contrato.docx', 'factura-noviembre.pdf');
  const row = page.locator('.file', { hasText: 'contrato.docx' });
  await expect(row.locator('.file-error')).toContainText('Conéctate a internet');
  await runTool(page);
  await expect(page.locator('#result-title')).toHaveText('PDF parcial · faltan archivos de la lista');
  expect((await download(page)).pdf.getPageCount()).toBe(5);
  // Back online, the same row converts without being added again.
  await context.setOffline(false);
  await expect(row.locator('.file-error')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator('.file-meta', { hasText: /Leyendo|Reading/ })).toHaveCount(0, { timeout: 30_000 });
  await runTool(page);
  await expect(page.locator('#result-title')).not.toContainText('parcial');
  expect((await download(page)).pdf.getPageCount()).toBeGreaterThan(5);
});

// EX-03: offline, the policy pages loaded the app's page under their own folder and stayed blank.
test('offline, the policy pages open, and other pages say they need a connection', async ({ page, context, browserName }) => {
  // Firefox's offline emulation does not reach the service worker's own requests: they still get through.
  test.skip(browserName === 'firefox', 'offline emulation does not cover service worker requests in Firefox');
  await open(page, 'merge');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.goto('./terminos/');
  await expect(page.locator('h1')).toContainText('Términos');
  await page.goto('./en/privacy/');
  await expect(page.locator('h1')).toContainText('Privacy');
  await page.goto('./acerca/');
  await expect(page.locator('h1')).toHaveText('No disponible sin conexión');
  await page.getByRole('link', { name: 'Volver a las herramientas' }).click();
  await expect(page.locator('.drop')).toBeVisible();
});

test('OCR works offline once it was used', async ({ page, context }) => {
  await open(page, 'ocr');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await addFiles(page, 'escaneo-ocr.pdf');
  await runTool(page); // online: the engine and the Spanish model are fetched and kept
  await context.setOffline(true);
  await page.reload();
  await addFiles(page, 'escaneo-ocr.pdf');
  await runTool(page);
  expect((await pageTexts((await download(page)).bytes))[0]).toContain('123 456 789');
});

test('the service worker never stores documents or results', async ({ page }) => {
  await open(page, 'merge');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await addFiles(page, 'factura-octubre.pdf', 'contrato.docx');
  await runTool(page);
  await download(page);
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) urls.push(new URL(r.url).pathname);
    return urls;
  });
  expect(cached.length).toBeGreaterThan(5);
  for (const u of cached) expect(u).toMatch(/^\/($|index\.html|404\.html$|manifest\.webmanifest|icon[\w-]*\.(svg|png)|favicon\.ico$|assets\/|fonts\/|pdfjs\/|legal\/legal\.css$|(privacidad|terminos|reembolsos|precios|seguridad|en\/(privacy|terms|refund|pricing|security))\/$)/);
});

/** Serves a copy of the build from a temp folder, so a test can "deploy" a new version. */
async function serveCopy(): Promise<{ root: string; url: string; server: Server }> {
  const root = await mkdtemp(path.join(tmpdir(), 'hilvana-site-'));
  await cp(dist, root, { recursive: true });
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff': 'font/woff', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
  const server = createServer(async (req, res) => {
    const p = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
    const file = path.join(root, p.endsWith('/') ? `${p}index.html` : p);
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as { port: number }).port;
  return { root, url: `http://localhost:${port}/`, server };
}

test('a new deployment replaces the cached app, keeps the previous one for open tabs, and drops older ones', async ({ page }) => {
  const site = await serveCopy();
  const shells = () => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('hilvana-shell-')).sort());
  // A new worker names its cache as soon as it starts installing, before it has the files and takes over.
  // So the cache list alone can show the new version while the old worker still answers the page.
  const settled = () => page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    return !!r && !r.installing && !r.waiting && r.active?.state === 'activated';
  });
  const index = path.join(site.root, 'index.html');
  const swPath = path.join(site.root, 'sw.js');
  /** A deploy: new page title, new service worker version and build time. */
  async function deploy(title: string, version: string, built: string) {
    await writeFile(index, (await readFile(index, 'utf8')).replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`));
    await writeFile(swPath, (await readFile(swPath, 'utf8'))
      .replace(/const VERSION = '[^']+'/, `const VERSION = '${version}'`)
      .replace(/const BUILT = '[^']+'/, `const BUILT = '${built}'`));
  }
  try {
    await page.goto(`${site.url}?lang=es#/merge`);
    await page.evaluate(() => navigator.serviceWorker.ready);
    const [first] = await shells();
    expect(first).toMatch(/^hilvana-shell-\d{14}-/);

    await deploy('Hilvana v2', 'v2', '29990101000000');
    await page.reload(); // the browser notices the new service worker, which takes over at once
    // The cache name exists as soon as it is opened, before every file is stored and before the
    // new worker takes over. Wait until it is the one answering.
    const served = () => page.evaluate(async () => (await (await fetch('./')).text()).match(/<title>([^<]*)<\/title>/)?.[1]);
    await expect.poll(shells, { timeout: 15_000 }).toEqual([first, 'hilvana-shell-29990101000000-v2']);
    await expect.poll(settled, { timeout: 15_000 }).toBe(true);
    await expect.poll(served, { timeout: 15_000 }).toBe('Hilvana v2');

    await deploy('Hilvana v3', 'v3', '29990102000000');
    await page.reload();
    await expect.poll(shells, { timeout: 15_000 }).toEqual(['hilvana-shell-29990101000000-v2', 'hilvana-shell-29990102000000-v3']);
    await expect.poll(settled, { timeout: 15_000 }).toBe(true);
    await expect.poll(served, { timeout: 15_000 }).toBe('Hilvana v3');
  } finally {
    site.server.close();
    await rm(site.root, { recursive: true, force: true });
  }
});

test('a tab opened before a deploy can still start its engine', async ({ page }) => {
  const site = await serveCopy();
  try {
    await page.goto(`${site.url}?lang=es#/merge`);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload(); // now the service worker controls the page
    // Deploy while the tab stays open: new service worker, and the old engine file is gone from the site.
    const assets = path.join(site.root, 'assets');
    const engineFile = (await readdir(assets)).find((f) => /^worker-.*\.js$/.test(f))!;
    // The new version ships its engine under a new name; the old file is no longer on the site.
    const newEngine = engineFile.replace('worker-', 'worker-next');
    await rename(path.join(assets, engineFile), path.join(assets, newEngine));
    await writeFile(path.join(site.root, 'sw.js'), (await readFile(path.join(site.root, 'sw.js'), 'utf8'))
      .replaceAll(engineFile, newEngine)
      .replace(/const VERSION = '[^']+'/, "const VERSION = 'v2'").replace(/const BUILT = '[^']+'/, "const BUILT = '29990101000000'"));
    // The new service worker cleans up old caches and then takes control: wait for that hand-over.
    await page.evaluate(async () => {
      const changed = new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
      await (await navigator.serviceWorker.ready).update();
      await changed;
    });
    // The old page adds its first file: the engine loads from the previous version's cache.
    await page.locator('.drop input[type=file]').setInputFiles(fx('factura-noviembre.pdf'));
    await expect(page.locator('.file').first()).toContainText('3 páginas');
  } finally {
    site.server.close();
    await rm(site.root, { recursive: true, force: true });
  }
});

test.describe(() => {
  // Without the service worker, which would serve the engine from its cache.
  test.use({ serviceWorkers: 'block' });
  test('says to reload when the engine cannot start, instead of reading forever', async ({ page }) => {
    await page.route(/\/assets\/worker-[^/]+\.js$/, (r) => r.fulfill({ status: 404, body: '' }));
    await open(page, 'merge');
    await addFiles(page, 'factura-noviembre.pdf', 'factura-octubre.pdf');
    await expect(page.locator('.file-error')).toHaveCount(2);
    await expect(page.locator('.file-error').first()).toHaveText('Hilvana se actualizó mientras esta página estaba abierta. Recarga la página y vuelve a agregar los archivos.');
  });
});

test.describe('the build that gets deployed', () => {
  test('sends the same strict policy as a header, plus frame and referrer protection', async () => {
    const headers = await readFile(path.join(dist, '_headers'), 'utf8');
    const html = await readFile(path.join(dist, 'index.html'), 'utf8');
    const meta = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)![1]!;
    expect(headers).toContain(`Content-Security-Policy: ${meta}; frame-ancestors 'none'`);
    for (const h of ['X-Content-Type-Options: nosniff', 'Referrer-Policy: no-referrer', 'Permissions-Policy: camera=()']) expect(headers).toContain(h);
    expect(meta).not.toMatch(/'unsafe-inline'|'unsafe-eval'|https?:|\*/);
  });

  test('contains no address of any other site in code or styles', async () => {
    const files = (await readdir(path.join(dist, 'assets'))).filter((f) => /\.(js|mjs|css)$/.test(f));
    const html = await readFile(path.join(dist, 'index.html'), 'utf8');
    // Tripwire for new domains. Known identifiers that are never fetched: links people may click,
    // XML/XFA namespaces, JSON-Schema ids (zod), license comments and examples inside library code.
    // https://localhost is the placeholder @jsquash/jpeg (MozJPEG) uses for import.meta.url where it
    // is missing; it is never fetched. Polar checkout links and GitHub Sponsors (docs/cobro.md) are links people
    // click to pay, opened in a new tab. Even if code tried to load one, the Content-Security-Policy would block it.
    const allowed = /^https?:\/\/(github\.com\/gethilvana\/hilvana|(sandbox-api|api|buy)\.polar\.sh\/(v1\/checkout-links\/|)|github\.com\/sponsors\/|www\.w3\.org\/|ns\.adobe\.com\/|purl\.org\/|schemas\.openxmlformats\.org\/|schemas\.microsoft\.com\/|mozilla\.github\.io\/pdf\.js|github\.com\/mozilla\/pdf\.js|github\.com\/tesseract-ocr\/tesseract\/|www\.leptonica\.org\/papers\/|bugzil\.la|crbug\.com|github\.com\/Hopding\/pdf-lib|feross\.org|github\.com\/ashtuchkin\/iconv-lite\/wiki|github\.com\/nodeca\/pako|www\.xfa\.org\/schema\/|json-schema\.org\/draft|www\.apache\.org\/licenses\/|example\.com|foo\.bar|localhost$|\$\{|\[\$\{)/;
    const found = new Set<string>();
    for (const f of [...files.map((x) => path.join(dist, 'assets', x))]) {
      for (const m of (await readFile(f, 'utf8')).matchAll(/https?:\/\/[^\s"'`)<>\\]+/g)) if (!allowed.test(m[0])) found.add(m[0]);
    }
    // The page names its own address for link previews and search engines (canonical, hreflang); nothing is loaded from it.
    for (const m of html.matchAll(/(?:src|href)="(https?:[^"]+)"/g)) if (!/^https:\/\/pdf\.jorgegrajales\.dev\/(\?lang=en)?$/.test(m[1]!)) found.add(m[1]!);
    expect([...found]).toEqual([]);
  });

  test('includes the license of every bundled third-party package, linked from the page', async ({ page }) => {
    const notices = await readFile(path.join(dist, 'THIRD_PARTY_NOTICES.txt'), 'utf8');
    for (const name of ['pdf-lib', 'pdfjs-dist', 'jpeg-js', 'fflate', 'preact', 'zod', '@pdf-lib/fontkit', '@fontsource/carlito', '@fontsource-variable/bricolage-grotesque', '@jsquash/jpeg']) {
      expect(notices, name).toContain(`\n- ${name} `);
    }
    expect(notices).toContain('SIL Open Font License');
    expect(notices).toContain('Apache License');
    expect(notices).toContain('standard_fonts/LICENSE_FOXIT');
    await page.goto('./?lang=es#/merge');
    const href = await page.getByRole('link', { name: 'Licencias de terceros' }).getAttribute('href');
    const res = await page.request.get(new URL(href!, page.url()).href);
    expect(res.ok()).toBe(true);
  });

  test('ships no source maps', async () => {
    test.skip(process.env.COVERAGE === '1', 'coverage builds include maps on purpose');
    const files = await readdir(path.join(dist, 'assets'));
    expect(files.filter((f) => f.endsWith('.map'))).toEqual([]);
  });
});
