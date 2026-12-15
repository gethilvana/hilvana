// Moving around the app with a long tool list: on a short window and with the keyboard.
import { test, expect } from './test';
import { open } from './helpers';

test('a tool picked low in the list opens in view, with its title focused', async ({ page }) => {
  // 1366 × 620: a laptop with its browser bars. The list of 26 tools is taller than the window.
  await page.setViewportSize({ width: 1366, height: 620 });
  await page.goto('/#/merge');
  const nav = page.getByRole('navigation', { name: 'Herramientas' });
  for (const name of ['Mis recetas', 'Comprimir']) {
    await nav.getByRole('link', { name, exact: true }).click();
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(name);
    await expect(title).toBeFocused();
    await expect(title).toBeInViewport();
    await expect(nav.getByRole('link', { name, exact: true })).toBeInViewport(); // still visible in the list
    expect(await page.evaluate(() => scrollY)).toBe(0);
  }
  // the list scrolls on its own instead of the page
  const list = await nav.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight, overflow: getComputedStyle(el).overflowY }));
  expect(list.overflow).toBe('auto');
  expect(list.scroll).toBeGreaterThan(list.client);
});

test('the keyboard reaches "Choose files" in three Tabs, through the skip link', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Safari moves Tab between form controls only, unless the person turns on "Press Tab to highlight each item"');
  await page.goto('/#/merge');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Saltar a la herramienta' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(page).toHaveURL(/#\/merge$/); // the skip link does not change the tool
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Elegir archivos' })).toBeFocused();
});

test('after picking a tool with the keyboard, the next Tab goes into that tool', async ({ page }) => {
  await page.goto('/#/merge');
  const link = page.getByRole('navigation', { name: 'Herramientas' }).getByRole('link', { name: 'Comprimir', exact: true });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Elegir archivos' })).toBeFocused();
});

test('a direct link to a tool low in the list shows it marked in the list', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 620 });
  for (const [hash, name] of [['compress', 'Comprimir'], ['recipes', 'Mis recetas']] as const) {
    await page.goto(`/#/${hash}`);
    const link = page.getByRole('navigation', { name: 'Herramientas' }).getByRole('link', { name, exact: true });
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(link).toBeInViewport();
    // a direct link does not take the focus away from the page's start
    await expect(page.getByRole('heading', { level: 1 })).not.toBeFocused();
  }
});

test('an unknown tool address says so and opens Merge', async ({ page }) => {
  await page.goto('/#/nonexistent');
  await expect(page.locator('.route-note')).toHaveText('No hay una herramienta en esa dirección. Se abre Unir PDF.');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Unir PDF');
  await page.goto('/?lang=en#/not-a-tool');
  await expect(page.locator('.route-note')).toHaveText('There is no tool at that address. Merge PDF is open instead.');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Merge PDF');
});

for (const { label, lang, heading } of [
  { label: 'Volver a las herramientas', lang: 'es', heading: 'Unir PDF' },
  { label: 'Back to the tools', lang: 'en', heading: 'Merge PDF' },
]) {
  test(`cold static 404 at a deep path recovers to the root in ${lang}`, async ({ page }) => {
    // Emulate the static host serving its 404 page at the requested URL, without a redirect.
    const file = await page.request.get('/404.html');
    expect(file.ok()).toBe(true);
    const html = await file.text();
    const deepPath = '/en/not-a-page/';
    await page.route('**' + deepPath, (route) => route.fulfill({
      status: 404, contentType: 'text/html; charset=utf-8', body: html,
    }));
    const cssLoaded = page.waitForResponse((r) => new URL(r.url()).pathname === '/legal/legal.css' && r.ok());
    const response = await page.goto(deepPath);
    expect(response?.status()).toBe(404);
    expect(new URL(page.url()).pathname).toBe(deepPath);
    expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBe(null);
    await cssLoaded;
    const icon = await page.locator('link[rel="icon"]').evaluate((el: HTMLLinkElement) => el.href);
    expect(new URL(icon).pathname).toBe('/icon.svg');
    expect((await page.request.get(icon)).ok()).toBe(true);
    const back = page.getByRole('link', { name: label, exact: true });
    const target = new URL(await back.evaluate((el: HTMLAnchorElement) => el.href));
    expect(target.pathname).toBe('/');
    expect(target.searchParams.get('lang')).toBe(lang === 'en' ? 'en' : null);
    await back.click();
    // The app may remove the language hint from the URL after applying it.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    expect(new URL(page.url()).pathname).toBe('/');
  });
}

test('an unknown address is a page in both languages, and the service worker does not download it', async ({ page }) => {
  const file = await page.request.get('/404.html');
  expect(file.status()).toBe(200);
  const html = await file.text();
  expect(html).toContain('Página no encontrada');
  expect(html).toContain('Page not found');
  expect(html).toContain('href="/"');
  expect(html).toContain('href="/?lang=en"');

  await page.goto('/#/merge');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  let downloaded = false;
  page.on('download', () => { downloaded = true; });
  const response = await page.goto('/does-not-exist/');
  expect(response?.status()).toBe(404);
  expect(response?.headers()['content-type'] ?? '').toContain('text/html');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Página no encontrada');
  await expect(page.getByRole('link', { name: 'Volver a las herramientas' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to the tools' })).toBeVisible();
  expect(downloaded).toBe(false);

  const en = await page.goto('/en/not-a-page/');
  expect(en?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('Arrange pages can save a one-page file before any thumbnail is required', async ({ page }) => {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage().drawText('Only page', { x: 72, y: 700, size: 24, font });
  await open(page, 'pages');
  await page.locator('.drop input[type=file]').setInputFiles({ name: 'solo.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) });
  await expect(page.locator('.file-meta')).toContainText('1 página');
  await expect(page.locator('.grid-wrap .hint').last()).toContainText('una sola página');
  const save = page.getByRole('button', { name: 'Guardar páginas' });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.locator('#result-title')).toHaveText('Listo');
});
