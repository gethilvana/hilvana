import { test, expect } from './test';
import type { Page } from '@playwright/test';
import { addFiles, open, pageTexts, runTool } from './helpers';
import { readFile } from 'node:fs/promises';

const KEY = 'hilvana.recipes.v1';
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

async function seed(page: Page, recipes: unknown[]) {
  await page.goto('./?lang=es#/recipes');
  await page.evaluate(([key, list]) => localStorage.setItem(key as string, JSON.stringify(list)), [KEY, recipes] as const);
  await page.reload();
}

const stored = (page: Page) => page.evaluate((key) => localStorage.getItem(key) ?? '[]', KEY);

test('shares a recipe saved through the UI and applies it only after recipient consent', async ({ page, browser }) => {
  const title = 'Marcar pagado';
  const stamp = 'Sello sintético QA';
  await open(page, 'stamp', 'es');
  await addFiles(page, 'factura-octubre.pdf');
  await page.getByLabel('Texto').fill(stamp);
  await runTool(page);
  await page.getByRole('button', { name: 'Guardar receta' }).click();
  await page.getByLabel('Nombre de la receta').fill(title);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.locator('.result')).toContainText('Guardada como "Marcar pagado"');
  await page.goto('./?lang=es#/recipes');
  await page.getByRole('button', { name: 'Compartir la receta Marcar pagado con un enlace' }).click();
  const dialog = page.getByRole('dialog', { name: 'Compartir «Marcar pagado»' });
  await expect(dialog).toContainText('No lleva tus archivos ni sus nombres');
  await expect(dialog).toContainText('el texto de sellos y marcas de agua');
  await expect(dialog.locator('.share-steps')).toContainText(stamp);
  const link = await dialog.getByLabel('Enlace de la receta').inputValue();
  expect(link).toMatch(/^http:\/\/localhost:4173\/\?r=1#\/recipes\/[\w-]+$/);
  const payload = Buffer.from(link.split('#/recipes/')[1]!, 'base64url').toString('utf8');
  expect(payload).toContain(stamp);
  expect(payload).not.toContain('factura-octubre');
  const receiver = await browser.newContext({ locale: 'es-CO', acceptDownloads: true });
  try {
    const p = await receiver.newPage();
    await p.goto(link);
    const got = p.getByRole('dialog', { name: 'Te compartieron una receta' });
    await expect(got).toContainText('Receta: Marcar pagado');
    await expect(got).toContainText(stamp);
    await expect(got).toContainText('Nada se ejecuta al abrir el enlace');
    await expect(p).toHaveURL('http://localhost:4173/#/recipes');
    expect(await stored(p)).toBe('[]');
    await expect(p.locator('.result')).toHaveCount(0);
    await got.getByRole('button', { name: 'Guardar en Mis recetas' }).click();
    await expect(got).toBeHidden();
    await expect(p.locator('.saved-item')).toHaveCount(1);
    await expect(p.locator('.saved-item')).toContainText(title);
    await addFiles(p, 'factura-noviembre.pdf');
    await runTool(p);
    const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('.result .output .btn-download').first().click()]);
    const output = await pageTexts(new Uint8Array(await readFile((await dl.path())!)));
    expect(output[0]).toContain(stamp);
    expect(dl.suggestedFilename()).toBe('factura-noviembre-sellado.pdf');
  } finally {
    await receiver.close();
  }
});

test('a saved merge recipe without an inner name opens under the generic label, without source file names', async ({ page }) => {
  await seed(page, [{
    id: 'r1', name: 'Nombre exterior', savedAt: '',
    recipe: { version: 1, steps: [{ op: 'merge', files: ['factura-octubre.pdf'] }] },
  }]);
  await page.getByRole('button', { name: 'Compartir la receta Nombre exterior con un enlace' }).click();
  const dialog = page.getByRole('dialog', { name: 'Compartir «Nombre exterior»' });
  await expect(dialog.locator('.share-steps')).not.toContainText('factura-octubre');
  const link = await dialog.getByLabel('Enlace de la receta').inputValue();
  expect(JSON.parse(Buffer.from(link.split('#/recipes/')[1]!, 'base64url').toString('utf8')).steps)
    .toEqual([{ op: 'merge' }]);
  await page.goto('about:blank');
  await page.goto(link);
  const got = page.getByRole('dialog', { name: 'Te compartieron una receta' });
  await expect(got).toContainText('Receta compartida');
  await expect(got).not.toContainText('Nombre exterior');
});

test('a shared recipe is not saved unless the person asks', async ({ page }) => {
  await page.goto(`./?r=1#/recipes/${b64({ version: 1, name: 'Comprimir', steps: [{ op: 'compress' }] })}`);
  const got = page.getByRole('dialog', { name: 'Te compartieron una receta' });
  await expect(got).toContainText('Receta: Comprimir');
  await got.getByRole('button', { name: 'No guardar' }).click();
  await expect(got).toBeHidden();
  await expect(page.locator('.saved-item')).toHaveCount(0);
  expect(await stored(page)).toBe('[]');
  // A reload does not bring it back: the link left the address.
  await page.reload();
  await expect(page.getByRole('dialog', { name: 'Te compartieron una receta' })).toBeHidden();
});

test('refuses broken and hostile links, and strips file names from crafted ones', async ({ page }) => {
  const got = page.getByRole('dialog', { name: 'Te compartieron una receta' });
  const cases: [string, RegExp][] = [
    ['nada-de-esto-es-una-receta', /no trae una receta de Hilvana válida/],
    [b64({ version: 1, steps: [{ op: 'compress', run: 'now' }] }), /no trae una receta de Hilvana válida/],
    [b64({ version: 1, steps: [{ op: 'fillForm', values: { nombre: 'Ana' } }] }), /no debe llevar/],
    [b64({ version: 1, steps: [{ op: 'protect', password: 'x' }] }), /no debe llevar/],
    [b64({ version: 1, steps: [{ op: 'redact', terms: ['1234'] }] }), /no debe llevar/],
  ];
  for (const [payload, message] of cases) {
    await page.goto('about:blank');
    await page.goto(`./?lang=es&r=1#/recipes/${payload}`);
    await expect(got.getByRole('alert')).toHaveText(message);
    await expect(got.getByRole('button', { name: 'Guardar en Mis recetas' })).toHaveCount(0);
    await got.getByRole('button', { name: 'Cerrar' }).click();
    expect(await stored(page)).toBe('[]');
  }

  // A link that names files (made by hand, not by Hilvana) is saved without them.
  await page.goto('about:blank');
  await page.goto(`./?lang=es&r=1#/recipes/${b64({ version: 1, name: '<img src=x onerror=alert(1)>', steps: [{ op: 'merge', files: ['nomina-ana.pdf'] }, { op: 'sign', image: 'firma-ana.png' }] })}`);
  await expect(got).toContainText('Receta: <img src=x onerror=alert(1)>'); // shown as text
  await got.getByRole('button', { name: 'Guardar en Mis recetas' }).click();
  const saved = await stored(page);
  expect(saved).not.toContain('nomina-ana');
  expect(saved).not.toContain('firma-ana');
  await expect(page.getByText('Imagen para "firma.png"')).toBeVisible();
});

test('does not offer a link for a recipe that carries what it redacts', async ({ page }) => {
  await seed(page, [{ id: 'r1', name: 'Tachar cédula', savedAt: '', recipe: { version: 1, steps: [{ op: 'redact', terms: ['79123456'] }] } }]);
  await page.getByRole('button', { name: 'Compartir la receta Tachar cédula con un enlace' }).click();
  const dialog = page.getByRole('dialog', { name: 'Compartir «Tachar cédula»' });
  await expect(dialog.getByRole('alert')).toContainText('lleva las palabras o números que tachas');
  await expect(dialog.getByLabel('Enlace de la receta')).toHaveCount(0);
});

test('a link pasted into an open tab opens the shared recipe', async ({ page }) => {
  await page.goto('./?lang=en#/compress');
  await page.evaluate((hash) => { location.hash = hash; }, `/recipes/${b64({ version: 1, name: 'Shrink', steps: [{ op: 'compress', level: 'strong' }] })}`);
  const got = page.getByRole('dialog', { name: 'Someone shared a recipe with you' });
  await expect(got).toContainText('Recipe: Shrink');
  await expect(page).toHaveURL('http://localhost:4173/#/recipes');
  await expect(page.locator('h1')).toHaveText('My recipes');
});
