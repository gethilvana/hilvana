import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';

async function withinViewport(locator: Locator) {
  await expect(locator).toBeVisible();
  await expect(locator).toBeInViewport({ ratio: 0.98 });
  const inside = await locator.evaluate((el) => {
    const { top, right, bottom, left } = el.getBoundingClientRect();
    const viewport = document.documentElement;
    return top >= -1 && left >= -1 && bottom <= viewport.clientHeight + 1 && right <= viewport.clientWidth + 1;
  });
  expect(inside, 'el elemento no debe quedar recortado').toBe(true);
}

async function noHorizontalOverflow(page: Page) {
  const widths = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(widths.content, 'la página no debe requerir desplazamiento horizontal').toBeLessThanOrEqual(widths.viewport + 1);
}

async function showMerge(page: Page, lang: 'es' | 'en') {
  await page.goto('./?lang=' + lang + '#/merge');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(lang === 'es' ? 'Unir PDF' : 'Merge PDF');
  await page.evaluate(() => document.fonts.ready.then(() => true));
}

async function attachScreenshot(page: Page, testInfo: TestInfo, name: string) {
  const options = { animations: 'disabled', caret: 'hide', scale: 'css' } as const;
  await testInfo.attach(name, { body: await page.screenshot(options), contentType: 'image/png' });
  // Pixel comparisons are opt-in; browser/font/platform differences must not break structural checks.
  if (process.env.HILVANA_VISUAL_BASELINES === '1') {
    await expect(page).toHaveScreenshot(`${name}.png`, options);
  }
}

async function contrastRatio(label: Locator) {
  return label.evaluate((el) => {
    const { color, backgroundColor } = getComputedStyle(el);
    const luminance = (rgb: string) => {
      // Chromium renders the application's opaque sRGB color tokens as rgb(r, g, b).
      const values = rgb.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/)?.slice(1).map(Number);
      if (!values) throw new Error('Expected opaque sRGB color, got: ' + rgb);
      const [r, g, b] = values.map((n) => {
        const s = n / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return r! * 0.2126 + g! * 0.7152 + b! * 0.0722;
    };
    const levels = [luminance(color), luminance(backgroundColor)].sort((a, z) => z - a);
    return (levels[0]! + 0.05) / (levels[1]! + 0.05);
  });
}

const desktop = { width: 1280, height: 900 };
for (const colorScheme of ['light', 'dark'] as const) {
  test(`VIS-01 escritorio ES ${colorScheme}: jerarquía, acción de carga y contraste`, async ({ page }, testInfo) => {
    await page.setViewportSize(desktop);
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await showMerge(page, 'es');

    const heading = page.getByRole('heading', { level: 1 });
    const upload = page.getByRole('button', { name: 'Elegir archivos' });
    await expect(page.getByRole('navigation', { name: 'Herramientas' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Herramientas' })).toBeHidden();
    await withinViewport(heading);
    await withinViewport(upload);
    await upload.click({ trial: true });
    await noHorizontalOverflow(page);
    expect(await contrastRatio(upload), 'contraste del texto de la acción principal').toBeGreaterThanOrEqual(4.5);
    await attachScreenshot(page, testInfo, 'unir-pdf-es-desktop-' + colorScheme);
  });
}

test.describe('pantallas táctiles simuladas', () => {
  test.use({ hasTouch: true, deviceScaleFactor: 1 });

  test('VIS-02 móvil ES 320×640: selector y acción de carga sin recortes', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await showMerge(page, 'es');

    const tools = page.getByRole('combobox', { name: 'Herramientas' });
    const upload = page.getByRole('button', { name: 'Elegir archivos' });
    await expect(page.getByRole('navigation', { name: 'Herramientas' })).toBeHidden();
    await expect(page.getByText('Agrega tus archivos', { exact: true })).toBeVisible();
    await withinViewport(tools);
    await withinViewport(upload);
    expect((await tools.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await upload.click({ trial: true });
    await noHorizontalOverflow(page);
    await attachScreenshot(page, testInfo, 'unir-pdf-es-mobile-320');
  });

  test('VIS-03 / EX-02 diálogo de privacidad EN visible al inicio y foco restaurado', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 667, height: 375 });
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await showMerge(page, 'en');

    const trigger = page.getByRole('button', { name: 'How to check', exact: true });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'How to check that nothing leaves your device' });
    const title = dialog.getByRole('heading', { level: 2 });
    await expect(title).toBeFocused();
    await withinViewport(title);
    await expect.poll(() => dialog.evaluate((el) => el.scrollTop)).toBe(0);
    await noHorizontalOverflow(page);
    await attachScreenshot(page, testInfo, 'privacy-en-landscape-667');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });
});

test('VIS-04 teclado EN: salto al contenido con foco visible', async ({ page }, testInfo) => {
  await page.setViewportSize(desktop);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await showMerge(page, 'en');
  await page.keyboard.press('Tab');
  const skip = page.locator('a.skip');
  await expect(skip).toBeFocused();
  await withinViewport(skip);
  await page.keyboard.press('Enter');

  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toBeFocused();
  await withinViewport(heading);
  await expect(heading).toHaveCSS('outline-style', 'solid');
  expect(await heading.evaluate((el) => Number.parseFloat(getComputedStyle(el).outlineWidth))).toBeGreaterThanOrEqual(2);
  await attachScreenshot(page, testInfo, 'merge-keyboard-focus-en');
});
