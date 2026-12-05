// Moving around the app with a long tool list: on a short window and with the keyboard.
import { test, expect } from './test';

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
