// Forms tool: one input per field, only changed fields in the recipe, values checked and filled on the device.
import { test, expect } from './test';
import { PDFDocument } from 'pdf-lib';
import { addFiles, download, open, recipe, runTool } from './helpers';

test('fills in a form: text, dropdown, radio and check box; untouched fields stay as they were', async ({ page }) => {
  const net = await open(page, 'form');
  await addFiles(page, 'formulario.pdf');
  await expect(page.locator('.blocker')).toHaveText('Llena al menos un campo.');
  await expect(page.getByLabel('radicado')).toBeDisabled();
  await expect(page.getByText('Solo lectura: el formulario no deja cambiarlo.')).toBeVisible();
  await page.getByLabel('nombre (obligatorio)').fill('José Peña');
  await page.getByLabel('Número de documento').fill('1020304050999'); // the field allows 10 characters
  await page.getByLabel('ciudad').selectOption('Medellín');
  await page.getByLabel('Empresa').check();
  await page.getByLabel('acepta').check();
  await page.getByLabel('observaciones').fill('Primera línea\nSegunda línea');
  await expect(page.locator('.form-fill [role=status]')).toHaveText('6 de 6 campos con cambios.');
  await runTool(page);
  const out = await download(page);
  expect(out.name).toBe('formulario-lleno.pdf');
  const form = (await PDFDocument.load(out.bytes)).getForm();
  expect(form.getTextField('nombre').getText()).toBe('José Peña');
  expect(form.getTextField('documento').getText()).toBe('1020304050');
  expect(form.getDropdown('ciudad').getSelected()).toEqual(['Medellín']);
  expect(form.getRadioGroup('tipo').getSelected()).toBe('Empresa');
  expect(form.getCheckBox('acepta').isChecked()).toBe(true);
  expect(form.getTextField('radicado').getText()).toBe('R-2026-0042');
  const r = await recipe(page);
  expect(r.steps).toEqual([{ op: 'fillForm', values: { nombre: 'José Peña', documento: '1020304050', ciudad: 'Medellín', tipo: 'Empresa', acepta: true, observaciones: 'Primera línea\nSegunda línea' } }]);
  expect(net.external()).toEqual([]);
});

test('flattens the filled form when asked, in English too', async ({ page }) => {
  await open(page, 'form', 'en');
  await addFiles(page, 'formulario.pdf');
  await page.getByLabel('nombre (required)').fill('Ana');
  await page.getByLabel('Lock it (flatten)').check();
  await runTool(page);
  const out = await download(page);
  expect(out.pdf.getForm().getFields()).toHaveLength(0);
  await expect(page.locator('.result')).toContainText('flattened the form');
});

test('explains when a PDF has no fields', async ({ page }) => {
  await open(page, 'form');
  await addFiles(page, 'factura-octubre.pdf');
  await expect(page.locator('.blocker')).toContainText('Este PDF no tiene campos para llenar.');
});

// QA, 7 December 2026: a field that came filled in could only be replaced, not emptied; and a name in
// Latin Extended letters ("Žofie Dvořáková") was refused with advice to split alphabets.
async function prefilled() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const form = doc.getForm();
  const contact = form.createTextField('contact');
  contact.setText('HILVANA FIELD QA 6273');
  contact.addToPage(page, { x: 20, y: 220, width: 300, height: 24 });
  const city = form.createDropdown('ciudad');
  city.addOptions(['Bogotá', 'Medellín']);
  city.select('Bogotá');
  city.addToPage(page, { x: 20, y: 170, width: 200, height: 24 });
  form.createTextField('nombre').addToPage(page, { x: 20, y: 120, width: 300, height: 24 });
  return { name: 'prellenado.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) };
}

test('a field that came filled in can be emptied, and names in Latin Extended letters are filled', async ({ page }) => {
  await open(page, 'form');
  await page.locator('.drop input[type=file]').setInputFiles([await prefilled()]);
  await expect(page.locator('.file-meta', { hasText: /Leyendo/ })).toHaveCount(0);
  await expect(page.getByText('si lo dejas en blanco, se conserva').first()).toBeVisible();
  await page.getByRole('checkbox', { name: 'Vaciar este campo' }).first().check();
  await expect(page.getByLabel('contact', { exact: true })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Vaciar este campo' }).nth(1).check();
  await page.getByLabel('nombre', { exact: true }).fill('Žofie Dvořáková');
  await expect(page.locator('.form-fill [role=status]')).toHaveText('3 de 3 campos con cambios.');
  await runTool(page);
  const form = (await download(page)).pdf.getForm();
  expect(form.getTextField('contact').getText() ?? '').toBe('');
  expect(form.getDropdown('ciudad').getSelected()).toEqual([]);
  expect(form.getTextField('nombre').getText()).toBe('Žofie Dvořáková');
  expect((await recipe(page)).steps).toEqual([{ op: 'fillForm', values: { contact: '', ciudad: '', nombre: 'Žofie Dvořáková' } }]);
});
