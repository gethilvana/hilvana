// R8 · Accessibility: automated WCAG 2.1 AA checks on every tool, plus a keyboard-only flow.
import { test, expect } from './test';
import AxeBuilder from '@axe-core/playwright';
import { addFiles, open, runTool } from './helpers';

const TOOLS: [string, string[]][] = [
  ['merge', ['factura-octubre.pdf', 'contrato.docx']], ['pages', ['escaneo.pdf']], ['split', ['escaneo.pdf']], ['rotate', ['escaneo.pdf']],
  ['word', ['contrato.docx']], ['images', ['foto.png']], ['sign', ['factura-octubre.pdf']], ['stamp', ['factura-octubre.pdf']],
  ['number', ['factura-octubre.pdf']], ['watermark', ['factura-octubre.pdf']], ['compress', ['escaneo.pdf']], ['metadata', ['factura-octubre.pdf']], ['kdp', ['escaneo.pdf']], ['coloring', ['foto.png']], ['form', ['formulario.pdf']], ['toimages', ['escaneo.pdf']], ['extract', ['factura-octubre.pdf']], ['toword', ['factura-octubre.pdf']], ['toexcel', ['factura-octubre.pdf']], ['crop', ['factura-octubre.pdf']], ['scans', ['escaneo.pdf']], ['flatten', ['formulario.pdf']], ['sanitize', ['factura-octubre.pdf']],
];

const axe = (page: import('@playwright/test').Page) => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
const summary = (r: Awaited<ReturnType<typeof axe>>) => r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);

for (const [tool, files] of TOOLS) {
  test(`${tool}: no WCAG 2.1 AA violations, empty and with files`, async ({ page }) => {
    await open(page, tool);
    expect(summary(await axe(page))).toEqual([]);
    await addFiles(page, ...files);
    expect(summary(await axe(page))).toEqual([]);
  });
}

// QA, 7 December 2026 (EX-02): on short screens the dialog opened scrolled down to its link, title out of view.
test('on a short screen, the privacy dialog opens at its title', async ({ page }) => {
  for (const size of [{ width: 390, height: 600 }, { width: 667, height: 375 }, { width: 320, height: 640 }]) {
    await page.setViewportSize(size);
    await open(page, 'merge');
    await page.getByRole('button', { name: 'Cómo comprobarlo' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('#dialog-title')).toBeFocused();
    expect(await dialog.evaluate((d) => d.scrollTop)).toBe(0);
    await expect(dialog.locator('#dialog-title')).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Cómo comprobarlo' })).toBeFocused();
  }
});

test('result panel and privacy dialog have no violations', async ({ page }) => {
  await open(page, 'merge');
  await addFiles(page, 'factura-octubre.pdf', 'factura-noviembre.pdf');
  await runTool(page);
  await page.locator('.recipe summary').click();
  expect(summary(await axe(page))).toEqual([]);
  await page.getByRole('button', { name: 'Cómo comprobarlo' }).click();
  expect(summary(await axe(page))).toEqual([]);
});

// The dark appearance (prefers-color-scheme: dark) holds the same contrast: every tool, with files.
test.describe('dark appearance', () => {
  test.use({ colorScheme: 'dark' });
  for (const [tool, files] of TOOLS) {
    test(`${tool}: no WCAG 2.1 AA violations in dark mode`, async ({ page }) => {
      await open(page, tool);
      await addFiles(page, ...files);
      expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(15, 22, 33)');
      expect(summary(await axe(page))).toEqual([]);
    });
  }
  test('result panel and privacy dialog in dark mode', async ({ page }) => {
    await open(page, 'merge');
    await addFiles(page, 'factura-octubre.pdf', 'factura-noviembre.pdf');
    await runTool(page);
    await page.locator('.recipe summary').click();
    expect(summary(await axe(page))).toEqual([]);
    await page.getByRole('button', { name: 'Cómo comprobarlo' }).click();
    expect(summary(await axe(page))).toEqual([]);
  });
});

test('English pages have no violations either', async ({ page }) => {
  await open(page, 'stamp', 'en');
  await addFiles(page, 'factura-octubre.pdf');
  expect(summary(await axe(page))).toEqual([]);
});

test('merging works with the keyboard alone, and focus lands on the result', async ({ page }) => {
  await open(page, 'merge');
  await addFiles(page, 'factura-octubre.pdf', 'factura-noviembre.pdf');
  // Reorder with the keyboard: focus "move down" on the first file and press Enter.
  await page.getByRole('button', { name: 'Bajar factura-octubre.pdf' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.file-name')).toHaveText(['factura-noviembre.pdf', 'factura-octubre.pdf']);
  // Tab forward to the main button.
  for (let i = 0; i < 12; i++) {
    if (await page.locator('.action .btn-primary').evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(page.locator('.action .btn-primary')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#result')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Descargar' })).toBeFocused();
});

test('pages can be removed and moved with the keyboard', async ({ page }) => {
  await open(page, 'pages');
  await addFiles(page, 'factura-noviembre.pdf');
  await page.getByRole('button', { name: 'Página 1', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Página 1, Se quita' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Mover la página 3 antes' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.page-num')).toHaveText(['1', '3', '2']);
  // The focus stays on the page just moved, so it can keep moving (QA 6 Dec, second pass).
  await expect(page.getByRole('button', { name: 'Mover la página 3 antes' })).toBeFocused();
  await expect(page.getByText('Página 3 en la posición 2 de 3')).toBeAttached();
  await page.keyboard.press('Enter');
  await expect(page.locator('.page-num')).toHaveText(['3', '1', '2']);
  // At the start its "earlier" button is disabled: the focus moves to its "later" one, not out of the grid.
  await expect(page.getByRole('button', { name: 'Mover la página 3 después' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Página 1, Se quita' })).toBeFocused();
});

test('visible focus on every interactive element', async ({ page }) => {
  await open(page, 'stamp');
  await addFiles(page, 'factura-octubre.pdf');
  const missing: string[] = [];
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const visible = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2;
      return { visible, label: `${el.tagName.toLowerCase()} ${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30) ?? ''}` };
    });
    if (info && !info.visible) missing.push(info.label);
  }
  expect(missing).toEqual([]);
});

test.describe('motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('the working stitch does not animate when reduced motion is requested', async ({ page }) => {
    await open(page, 'merge');
    await addFiles(page, 'factura-octubre.pdf', 'factura-noviembre.pdf');
    const anim = await page.locator('.action-stitch line').evaluate((el) => getComputedStyle(el).animationName);
    expect(anim).toBe('none');
  });
});

test.describe(() => {
  // As in agent.spec.ts: WebKit cannot route /api/plan from a page its service worker controls.
  test.use({ serviceWorkers: 'block' });
  test('ask in words: no violations with a question, a plan and the password fields', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('hilvana.agentKey', 'test-key'));
    const answers = [
      { question: '¿Qué páginas quieres quitar?' },
      { recipe: { version: 1, steps: [{ op: 'remove', pages: '2' }, { op: 'protect' }] }, passwordOnDevice: true },
    ];
    await page.route('**/api/plan', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ model: 'gpt-oss-120b', answer: JSON.stringify(answers.shift()) }) }));
    await open(page, 'agent');
    expect(summary(await axe(page))).toEqual([]);
    await addFiles(page, 'factura-noviembre.pdf');
    await page.getByLabel('¿Qué quieres hacer con estos archivos?').fill('Quita unas páginas y ponle contraseña');
    await page.getByRole('button', { name: 'Armar el plan' }).click();
    await page.getByLabel('Tu respuesta').waitFor();
    expect(summary(await axe(page))).toEqual([]);
    await page.getByLabel('Tu respuesta').fill('la 2');
    await page.getByRole('button', { name: 'Responder' }).click();
    await page.locator('.agent-plan').waitFor();
    expect(summary(await axe(page))).toEqual([]);
    await page.getByRole('button', { name: 'Cómo comprobarlo' }).click();
    await expect(page.getByRole('dialog')).toContainText('Pídelo en palabras es la única parte que usa internet');
  });
});

for (const url of ['/acerca/', '/en/about/']) {
  test(`product page ${url}: no WCAG 2.1 AA violations, at the top and after scrolling through it`, async ({ page }) => {
    await page.goto(url);
    // the hero's entrance fades its words and buttons in: check them once they are whole
    for (const part of ['h1', '.hero__lead', '.hero .btn--primary']) await expect(page.locator(part)).toHaveCSS('opacity', '1');
    expect(summary(await axe(page))).toEqual([]);
    for (let y = 0; y < 12; y++) { await page.mouse.wheel(0, 700); await page.waitForTimeout(100); }
    expect(summary(await axe(page))).toEqual([]);
  });
}
