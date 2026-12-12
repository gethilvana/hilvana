import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { test, expect } from './test';
import { addFiles, download, fx, open, runTool } from './helpers';

/*
 * "Ask in words" (PRD F-12) against a simulated /api/plan. The real Worker and model are covered by
 * packages/worker's tests and scripts/agent-smoke.mjs; here the page's side: what it sends, how it
 * checks and shows the plan, and that it runs in the browser.
 */

// Playwright cannot route requests from a page a service worker controls in WebKit. The app's
// service worker ignores POSTs anyway, so these tests run without it.
test.use({ serviceWorkers: 'block' });

type Reply = { status?: number; body: Record<string, unknown> };
const recipe = (r: unknown, extra: Record<string, unknown> = {}): Reply => ({ body: { answer: JSON.stringify({ recipe: r, ...extra }), model: 'gpt-oss-120b', promptVersion: 2 } });
const said = (key: 'question' | 'unsupported', text: string): Reply => ({ body: { answer: JSON.stringify({ [key]: text }), model: 'gpt-oss-120b', promptVersion: 2 } });

/** Turns the agent on for this browser (test key) and answers /api/plan with the replies in order. */
async function withAgent(page: Page, ...replies: Reply[]) {
  const bodies: { raw: string; json: Record<string, any>; headers: Record<string, string> }[] = [];
  await page.addInitScript(() => localStorage.setItem('hilvana.agentKey', 'test-key'));
  await page.route('**/api/plan', async (route) => {
    const raw = route.request().postData() ?? '';
    bodies.push({ raw, json: JSON.parse(raw), headers: route.request().headers() });
    const reply = replies.shift() ?? { status: 503, body: { error: 'UNAVAILABLE' } };
    await route.fulfill({ status: reply.status ?? 200, contentType: 'application/json', body: JSON.stringify(reply.body) });
  });
  return bodies;
}

async function askFor(page: Page, request: string) {
  await page.getByLabel('¿Qué quieres hacer con estos archivos?').fill(request);
  await page.getByRole('button', { name: 'Armar el plan' }).click();
}

// Open to everyone since 7 December 2026: the build sets VITE_AGENT=true (.env.production).
test('is listed and opens from its address', async ({ page }) => {
  await open(page, 'merge');
  await expect(page.getByRole('link', { name: 'Pídelo en palabras' })).toHaveCount(1);
  await page.goto('./?lang=es#/agent');
  await expect(page.locator('h1')).toHaveText('Pídelo en palabras');
});

test('plans from structure only, checks the plan, and runs it in the browser', async ({ page }) => {
  const bodies = await withAgent(page, recipe({ version: 1, steps: [{ op: 'merge', files: ['file-2.pdf', 'file-1.pdf'] }, { op: 'numberPages', format: '{n}/{total}' }] }));
  const net = await open(page, 'agent');
  await addFiles(page, 'factura-noviembre.pdf', 'factura-octubre.pdf');
  await expect(page.locator('.blocker')).toHaveText('Describe lo que quieres hacer y arma el plan.');
  await askFor(page, 'Une las facturas en orden y numera las páginas');

  const plan = page.locator('.agent-plan');
  await expect(plan.locator('.agent-steps li')).toHaveCount(2);
  await expect(plan).toContainText('Resultado: 5 páginas');
  await expect(plan).toContainText('gpt-oss-120b');

  // What travelled: the request, and per file an alias, kind, pages and size. Nothing else (D19).
  await expect(page.getByLabel('Ocultar los nombres de archivo')).toBeChecked();
  expect(bodies).toHaveLength(1);
  const sent = bodies[0]!;
  expect(sent.headers['x-hilvana-test-key']).toBe('test-key');
  expect(Object.keys(sent.json).sort()).toEqual(['inputs', 'promptVersion', 'request']);
  expect(sent.json.inputs).toEqual([
    { name: 'file-1.pdf', kind: 'pdf', pages: 3, sizeKB: expect.any(Number) },
    { name: 'file-2.pdf', kind: 'pdf', pages: 2, sizeKB: expect.any(Number) },
  ]);
  // The request travels as typed (it says «facturas»); the file names do not.
  expect(sent.raw).not.toContain('factura-');
  for (const input of sent.json.inputs) expect(Object.keys(input).sort()).toEqual(['kind', 'name', 'pages', 'sizeKB']);
  expect(sent.raw.length).toBeLessThan(1_000);
  expect(sent.raw).not.toContain('%PDF');
  // Not a single run of 32 bytes from either document appears in the body.
  for (const name of ['factura-noviembre.pdf', 'factura-octubre.pdf']) {
    const bytes = await readFile(fx(name));
    for (let at = 0; at + 32 <= bytes.length; at += 4096) expect(sent.raw).not.toContain(bytes.subarray(at, at + 32).toString('latin1'));
  }

  await runTool(page);
  const out = await download(page);
  expect(out.pdf.getPageCount()).toBe(5);
  expect(net.external()).toEqual([]);
});

test('asks for confirmation before steps that remove content', async ({ page }) => {
  await withAgent(page, recipe({ version: 1, steps: [{ op: 'remove', pages: '1' }] }));
  await open(page, 'agent');
  await addFiles(page, 'factura-noviembre.pdf');
  await askFor(page, 'Quita la primera página');
  // One PDF: no merge line, just the removal, marked.
  await expect(page.locator('.agent-steps li')).toHaveCount(1);
  await expect(page.locator('.agent-steps .is-destructive')).toHaveText(/^1\. Eliminar la página 1 /);
  await expect(page.locator('.blocker')).toHaveText('Confirma los pasos que quitan o reemplazan contenido.');
  await expect(page.locator('.action .btn-primary')).toBeDisabled();
  await page.getByLabel('Entiendo que los pasos marcados quitan o reemplazan contenido').check();
  await runTool(page);
  expect((await download(page)).pdf.getPageCount()).toBe(2);
});

test('takes out metadata removal that nobody asked for, and says so', async ({ page }) => {
  await withAgent(page, recipe({ version: 1, steps: [{ op: 'compress', level: 'max' }, { op: 'stripMetadata' }] }));
  await open(page, 'agent');
  await addFiles(page, 'factura-noviembre.pdf');
  await askFor(page, 'Comprime este PDF al máximo');
  await expect(page.locator('.agent-steps li')).toHaveCount(1);
  await expect(page.locator('.agent-steps')).not.toContainText('metadatos');
  await expect(page.locator('.agent')).toContainText('Quité «eliminar metadatos» del plan: no lo pediste');
});

test('answers a question, then plans', async ({ page }) => {
  const bodies = await withAgent(page,
    said('question', '¿Qué páginas quieres quitar?'),
    recipe({ version: 1, steps: [{ op: 'remove', pages: '2' }] }));
  await open(page, 'agent');
  await addFiles(page, 'factura-noviembre.pdf');
  await askFor(page, 'Quita unas páginas');
  await expect(page.locator('.agent-said')).toHaveText('¿Qué páginas quieres quitar?');
  await page.getByLabel('Tu respuesta').fill('la 2');
  await page.getByRole('button', { name: 'Responder' }).click();
  await expect(page.locator('.agent-steps .is-destructive')).toHaveText(/Eliminar la página 2/);
  expect(bodies[1]!.json.history).toEqual([
    { role: 'assistant', content: '{"question":"¿Qué páginas quieres quitar?"}' },
    { role: 'user', content: 'la 2' },
  ]);
});

test('sends the engine\'s objections back once when a plan does not fit the files', async ({ page }) => {
  const bodies = await withAgent(page,
    recipe({ version: 1, steps: [{ op: 'remove', pages: '9' }] }),
    recipe({ version: 1, steps: [{ op: 'remove', pages: '3' }] }));
  await open(page, 'agent');
  await addFiles(page, 'factura-noviembre.pdf');
  await askFor(page, 'Quita la última página');
  await expect(page.locator('.agent-steps .is-destructive')).toHaveText(/Eliminar la página 3/);
  expect(bodies).toHaveLength(2);
  // The person sees that the plan changed, and why.
  await expect(page.locator('.agent-adjusted')).toContainText('El asistente ajustó el plan');
  await expect(page.locator('.agent-adjusted li')).toContainText('9');
  const retry = bodies[1]!.json.history;
  expect(retry[0]).toEqual({ role: 'assistant', content: '{"recipe":{"version":1,"steps":[{"op":"remove","pages":"9"}]}}' });
  expect(retry[1].content).toMatch(/rejected it:\n- .*9/);
  // The retry is the model's fault, not the person's: it does not use up a plan.
  await expect(page.getByRole('status').filter({ hasText: 'planes gratis' })).toHaveText('Te quedan 19 de 20 planes gratis este mes en este navegador.');
});

test('gives up after one retry and points to the tools', async ({ page }) => {
  await withAgent(page,
    recipe({ version: 1, steps: [{ op: 'remove', pages: '9' }] }),
    recipe({ version: 1, steps: [{ op: 'remove', pages: '8' }] }));
  await open(page, 'agent');
  await addFiles(page, 'factura-noviembre.pdf');
  await askFor(page, 'Quita la página 9');
  await expect(page.locator('.agent-box[role=alert]')).toContainText('no logró armar un plan válido');
  await expect(page.locator('.action .btn-primary')).toBeDisabled();
});

test('asks for the result\'s password on the device; it never travels', async ({ page }) => {
  const bodies = await withAgent(page, recipe({ version: 1, steps: [{ op: 'protect' }] }, { passwordOnDevice: true }));
  await open(page, 'agent');
  await addFiles(page, 'factura-noviembre.pdf');
  await askFor(page, 'Ponle contraseña');
  await expect(page.locator('.blocker')).toHaveText('Escribe la contraseña para el resultado.');
  await page.getByLabel('Contraseña para el resultado').fill('Gato2026!');
  await page.getByLabel('Repite la contraseña').fill('Gato2026!');
  await page.locator('.action .btn-primary').click();
  await expect(page.locator('.result')).toBeVisible({ timeout: 45_000 });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.result .output .btn-download').first().click()]);
  const bytes = await readFile((await dl.path())!);
  expect(bytes.toString('latin1')).toContain('/Encrypt');
  expect(bodies.map((b) => b.raw).join('')).not.toContain('Gato2026!');
  // The recipe shown and saved has no password either.
  await page.locator('.recipe summary').click();
  await expect(page.locator('.recipe pre')).not.toContainText('Gato2026!');
});

test('sends the real file names only when the person turns off hiding them', async ({ page }) => {
  const bodies = await withAgent(page, recipe({ version: 1, steps: [{ op: 'merge', files: ['factura-octubre.pdf', 'factura-noviembre.pdf'] }] }));
  await open(page, 'agent');
  await addFiles(page, 'factura-noviembre.pdf', 'factura-octubre.pdf');
  await page.getByLabel('Ocultar los nombres de archivo').uncheck();
  await askFor(page, 'Une las facturas en orden por fecha');
  await expect(page.locator('.agent-steps li')).toHaveCount(1);
  expect(bodies[0]!.json.inputs.map((i: { name: string }) => i.name)).toEqual(['factura-noviembre.pdf', 'factura-octubre.pdf']);
  await runTool(page);
  expect((await download(page)).pdf.getPageCount()).toBe(5);
});

test('the engine\'s objections go back to the model with the aliases, not the real names', async ({ page }) => {
  const bodies = await withAgent(page,
    // A PDF as the signature image: the engine checks the real file and names it.
    recipe({ version: 1, steps: [{ op: 'sign', image: 'file-1.pdf', pages: 'last' }] }),
    recipe({ version: 1, steps: [{ op: 'numberPages' }] }));
  await open(page, 'agent');
  await addFiles(page, 'factura-noviembre.pdf');
  await askFor(page, 'Numera las páginas');
  await expect(page.locator('.agent-steps li')).toHaveCount(1);
  expect(bodies).toHaveLength(2);
  expect(bodies[1]!.raw).not.toContain('factura');
  expect(bodies[1]!.json.history[1].content).toMatch(/rejected it:\n- .*file-1\.pdf/);
});

test('a plan that fails or comes back unreadable does not use up a free plan', async ({ page }) => {
  await withAgent(page,
    { status: 503, body: { error: 'UNAVAILABLE' } },
    { body: { answer: 'Lo siento, no puedo', model: 'gpt-oss-120b', promptVersion: 2 } },
    { body: { answer: '', model: 'gpt-oss-120b', promptVersion: 2 } },
    recipe({ version: 1, steps: [{ op: 'numberPages' }] }));
  await open(page, 'agent');
  await addFiles(page, 'factura-noviembre.pdf');
  const guide = page.getByRole('status').filter({ hasText: 'planes gratis' });
  await askFor(page, 'Numera las páginas');
  await expect(page.locator('.agent .error')).toHaveText('El asistente no respondió. Intenta de nuevo en un momento.');
  await expect(guide).toHaveText('Te quedan 20 de 20 planes gratis este mes en este navegador.');
  // Two unreadable answers in a row: the page gives up, and the guide stays where it was.
  await page.getByRole('button', { name: 'Armar el plan' }).click();
  await expect(page.locator('.agent-box[role=alert]')).toContainText('no logró armar un plan válido');
  await expect(guide).toHaveText('Te quedan 20 de 20 planes gratis este mes en este navegador.');
  await page.getByRole('button', { name: 'Armar el plan' }).click();
  await expect(page.locator('.agent-steps li')).toHaveCount(1);
  await expect(guide).toHaveText('Te quedan 19 de 20 planes gratis este mes en este navegador.');
});

test('explains what the model cannot do, and when the agent is paused', async ({ page }) => {
  await withAgent(page,
    said('unsupported', 'No puedo traducir documentos.'),
    { status: 503, body: { error: 'BUDGET' } });
  await open(page, 'agent');
  await addFiles(page, 'factura-noviembre.pdf');
  await askFor(page, 'Tradúcelo al inglés');
  await expect(page.locator('.agent-box')).toContainText('No puedo traducir documentos.');
  await page.getByRole('button', { name: 'Armar el plan' }).click();
  await expect(page.locator('.agent .error')).toHaveText('El asistente se pausó hasta el próximo mes. Las herramientas de la izquierda siguen funcionando.');
});

test('saves the plan as a recipe in My recipes', async ({ page }) => {
  await withAgent(page, recipe({ version: 1, steps: [{ op: 'compress', level: 'strong' }] }));
  await open(page, 'agent');
  await addFiles(page, 'factura-noviembre.pdf');
  await askFor(page, 'Hazlo más liviano');
  await page.getByRole('button', { name: 'Guardar como receta' }).click();
  await expect(page.locator('.agent-foot')).toContainText('Guardada en Mis recetas como «Hazlo más liviano».');
  await page.getByRole('link', { name: 'Mis recetas' }).click();
  await expect(page.locator('.saved-name')).toHaveText('Hazlo más liviano');
});

test('a license: checked without spending a plan, sent with each plan, and the free guide no longer counts', async ({ page }) => {
  const KEY = 'PRO-1C285B2D-6CE6-4BC7-B8BE-ADB6A7E304DA';
  const bodies = await withAgent(page,
    { body: { ...recipe({ version: 1, steps: [{ op: 'numberPages' }] }).body, license: { kind: 'pro', left: 499 } } });
  const checks: Record<string, string>[] = [];
  await page.route('**/api/license', async (route) => {
    checks.push(route.request().headers());
    const ok = route.request().headers()['x-hilvana-license'] === KEY;
    await route.fulfill({ status: ok ? 200 : 402, contentType: 'application/json', body: JSON.stringify(ok ? { kind: 'pro', left: 500 } : { error: 'LICENSE_INVALID' }) });
  });
  await open(page, 'agent');
  await addFiles(page, 'factura-noviembre.pdf');
  await expect(page.getByRole('status').filter({ hasText: 'planes' })).toHaveText('Te quedan 20 de 20 planes gratis este mes en este navegador.');

  await page.getByText('¿Tienes una licencia?').click();
  await page.getByLabel('Clave de licencia').fill('mal');
  await page.getByRole('button', { name: 'Usar licencia' }).click();
  await expect(page.locator('.agent-license .error')).toHaveText('Eso no parece una clave de licencia. Cópiala completa del correo de compra.');
  expect(checks).toHaveLength(0); // a typo never leaves the page
  await page.getByLabel('Clave de licencia').fill('OTRA-CLAVE-QUE-NO-EXISTE');
  await page.getByRole('button', { name: 'Usar licencia' }).click();
  await expect(page.locator('.agent-license .error')).toHaveText('Esa licencia no es válida o ya venció.');
  await page.getByLabel('Clave de licencia').fill(KEY);
  await page.getByRole('button', { name: 'Usar licencia' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Pro' })).toHaveText('Hilvana Pro: te quedan 500 planes este mes.');

  await askFor(page, 'Numera las páginas');
  await expect(page.locator('.agent-steps li')).toHaveCount(1);
  expect(bodies[0]!.headers['x-hilvana-license']).toBe(KEY);
  // The key travels only as a header, never in what the model reads.
  expect(bodies[0]!.raw).not.toContain(KEY);
  await expect(page.getByRole('status').filter({ hasText: 'Pro' })).toHaveText('Hilvana Pro: te quedan 499 planes este mes.');
  expect(await page.evaluate(() => localStorage.getItem('hilvana.agentPlans'))).toBeNull();

  // It stays in this browser until removed.
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'Pro' })).toHaveText('Hilvana Pro: te quedan 500 planes este mes.');
  await page.getByText('Tu licencia').click();
  await page.getByRole('button', { name: 'Quitar la licencia de este navegador' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'planes' })).toHaveText('Te quedan 20 de 20 planes gratis este mes en este navegador.');
  expect(await page.evaluate(() => localStorage.getItem('hilvana.license'))).toBeNull();
});

test('when the free plans run out, a license still plans; an empty pack says so', async ({ page }) => {
  await page.addInitScript(() => {
    const d = new Date();
    localStorage.setItem('hilvana.agentPlans', JSON.stringify({ month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, used: 20 }));
  });
  await withAgent(page, { status: 402, body: { error: 'LICENSE_EMPTY' } });
  await page.route('**/api/license', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ kind: 'pack', left: 1 }) }));
  await open(page, 'agent');
  await addFiles(page, 'factura-noviembre.pdf');
  await page.getByLabel('¿Qué quieres hacer con estos archivos?').fill('Numera las páginas');
  await expect(page.getByRole('status').filter({ hasText: 'gratis' })).toHaveText('Usaste los 20 planes gratis de este mes en este navegador. Las herramientas de la izquierda siguen funcionando gratis y sin límite.');
  await expect(page.getByRole('button', { name: 'Armar el plan' })).toBeDisabled();
  await page.getByText('¿Tienes una licencia?').click();
  await page.getByLabel('Clave de licencia').fill('PACK-2D396C3E-7DF7-4CD8-C9CF-BEC7B8F415EB');
  await page.getByRole('button', { name: 'Usar licencia' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Paquete' })).toHaveText('Paquete de planes: te quedan 1.');
  await page.getByRole('button', { name: 'Armar el plan' }).click();
  await expect(page.locator('.agent .error')).toHaveText('Tu paquete ya no tiene planes. Puedes comprar otro, o quitar la licencia para usar los planes gratis del mes.');
});
