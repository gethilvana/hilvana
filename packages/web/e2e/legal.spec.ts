// The privacy, terms and security pages of the site itself (legal.ts), the footer links and contact,
// and "Delete this browser's data" (PRIVACY.md, "Tus datos y cómo borrarlos").
import { test, expect } from './test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { open } from './helpers';

const dist = new URL('../dist/', import.meta.url).pathname;
const PAGES = [
  { url: '/privacidad/', lang: 'es', h1: 'Privacidad', must: 'Tus datos y cómo borrarlos', other: '../en/privacy/' },
  { url: '/en/privacy/', lang: 'en', h1: 'Privacy', must: 'Your data and how to delete it', other: '../../privacidad/' },
  { url: '/terminos/', lang: 'es', h1: 'Términos de uso', must: 'Qué es gratis', other: '../en/terms/' },
  { url: '/en/terms/', lang: 'en', h1: 'Terms of use', must: 'What is free', other: '../../terminos/' },
  { url: '/seguridad/', lang: 'es', h1: 'Seguridad', must: 'vulnerabilidad', other: '../en/security/' },
  { url: '/en/security/', lang: 'en', h1: 'Security', must: 'vulnerability', other: '../../seguridad/' },
  { url: '/reembolsos/', lang: 'es', h1: 'Reembolsos y cancelación', must: 'polar.sh/hilvana/portal', other: '../en/refund/' },
  { url: '/en/refund/', lang: 'en', h1: 'Refunds and cancellation', must: 'next billing date', other: '../../reembolsos/' },
  { url: '/precios/', lang: 'es', h1: 'Precios', must: 'USD 36 al año', other: '../en/pricing/' },
  { url: '/en/pricing/', lang: 'en', h1: 'Pricing', must: 'USD 36 a year', other: '../../precios/' },
];

for (const p of PAGES) {
  test(`${p.url} is a page of the site, in its language, with the contact`, async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
    page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
    await page.goto(p.url);
    await expect(page.locator('html')).toHaveAttribute('lang', p.lang);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(p.h1);
    await expect(page.locator('main')).toContainText(p.must);
    await expect(page.locator('footer a[href="mailto:jorge@jorgegrajales.dev"]')).toHaveCount(1);
    await expect(page.locator(`header a[href="${p.other}"]`)).toHaveCount(1);
    // The stylesheet and fonts load (they are this site's own).
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Atkinson');
    expect(problems).toEqual([]);
  });
}

test('the policy pages carry the app\'s Content-Security-Policy and nothing inline', async () => {
  const app = await readFile(path.join(dist, 'index.html'), 'utf8');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(app)![1]!;
  for (const p of PAGES) {
    const html = await readFile(path.join(dist, p.url, 'index.html'), 'utf8');
    expect(/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1], p.url).toBe(csp);
    expect(html, p.url).not.toMatch(/<script|<style[\s>]|\sstyle="/);
  }
});

test('the footer leads to the privacy and terms pages and shows the contact', async ({ page }) => {
  await open(page, 'merge');
  const foot = page.locator('.foot');
  await expect(foot.getByRole('link', { name: 'Contacto' })).toHaveAttribute('href', 'mailto:jorge@jorgegrajales.dev');
  await foot.getByRole('link', { name: 'Privacidad' }).click();
  await expect(page).toHaveURL(/\/privacidad\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacidad');
  await page.goBack();
  await page.locator('.foot').getByRole('link', { name: 'Términos' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Términos de uso');
  await page.goBack();
  await page.locator('.foot').getByRole('link', { name: 'Precios' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Precios');
  await expect(page.locator('main')).toContainText('USD 36 al año');
  await page.goBack();
  await page.locator('.foot').getByRole('link', { name: 'Reembolsos' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reembolsos y cancelación');
});

test.describe('deleting this browser\'s data', () => {
  // The stubs below answer /api/license; nothing should sit between the page and them.
  test.use({ serviceWorkers: 'block' });
  const seed = async (page: import('@playwright/test').Page, license = true) => {
    await page.evaluate((withKey) => {
      localStorage.setItem('hilvana.lang', 'es');
      localStorage.setItem('hilvana.recipes.v1', JSON.stringify([{ name: 'Facturas', recipe: { version: 1, steps: [{ op: 'merge' }] } }]));
      localStorage.setItem('hilvana.agentPlans', JSON.stringify({ month: '2026-12', used: 3 }));
      if (withKey) localStorage.setItem('hilvana.license', 'POLAR-TEST-KEY-1234');
      localStorage.setItem('other-site-thing', 'stays');
    }, license);
  };
  const hilvanaKeys = (page: import('@playwright/test').Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hilvana.')).sort());

  test('deletes everything Hilvana keeps and asks the site to forget the license', async ({ page }) => {
    await open(page, 'merge');
    await seed(page);
    const forgets: { method: string; key: string | null }[] = [];
    await page.context().route('**/api/license', async (route) => {
      forgets.push({ method: route.request().method(), key: route.request().headers()['x-hilvana-license'] ?? null });
      // The Worker answers 204 (packages/worker/test); WebKit's test driver mishandles a stubbed 204.
      await route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    });
    await page.getByRole('button', { name: 'Cómo comprobarlo' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('No usa cookies');
    await dialog.getByRole('button', { name: 'Borrar los datos de este navegador' }).click();
    // Nothing goes before the person confirms.
    expect(await hilvanaKeys(page)).toHaveLength(4);
    await dialog.getByRole('button', { name: 'Sí, borrar' }).click();
    await expect(dialog.getByRole('status')).toHaveText('Listo: se borraron 4 datos. Recarga la página para verla sin ellos.');
    expect(await hilvanaKeys(page)).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('other-site-thing'))).toBe('stays');
    expect(forgets).toEqual([{ method: 'DELETE', key: 'POLAR-TEST-KEY-1234' }]);
  });

  test('keeps the license key to try again when the site cannot be reached, and deletes the rest', async ({ page }) => {
    await open(page, 'merge');
    await seed(page);
    await page.context().route('**/api/license', (route) => route.abort('internetdisconnected'));
    await page.getByRole('button', { name: 'Cómo comprobarlo' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Borrar los datos de este navegador' }).click();
    await dialog.getByRole('button', { name: 'Sí, borrar' }).click();
    await expect(dialog.getByRole('status')).toContainText('la clave sigue guardada');
    expect(await hilvanaKeys(page)).toEqual(['hilvana.license']);
  });

  test('says so when there is nothing to delete, and cancelling deletes nothing', async ({ page }) => {
    await open(page, 'merge');
    await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('hilvana.')) localStorage.removeItem(k); });
    await page.getByRole('button', { name: 'Cómo comprobarlo' }).click();
    await expect(page.getByRole('dialog')).toContainText('no tiene datos de Hilvana guardados');
    await page.getByRole('button', { name: 'Cerrar' }).click();
    await seed(page, false);
    await page.getByRole('button', { name: 'Cómo comprobarlo' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Borrar los datos de este navegador' }).click();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    expect(await hilvanaKeys(page)).toHaveLength(3);
  });
});
