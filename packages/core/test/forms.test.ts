/** PDF forms: describing fields without their values, and filling them safely. */
import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFName, PDFRef, PDFString, StandardFonts } from 'pdf-lib';
import { HilvanaError, checkFormValue, fillForm, formFields, inspect, rotate } from '@hilvana/core';
import { sampleForm } from './helpers.js';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const greekFonts = () => {
  const require = createRequire(import.meta.url);
  const dir = path.join(path.dirname(require.resolve('@fontsource/carlito/package.json')), 'files');
  return ['latin', 'greek'].map((s) => new Uint8Array(readFileSync(path.join(dir, `carlito-${s}-400-normal.woff`))));
};

describe('forms', () => {
  it('describes every field with its type, page and options, never its value', async () => {
    const info = (await inspect(await sampleForm())).form!;
    expect(info.xfa).toBe(false);
    const byName = Object.fromEntries(info.fields.map((f) => [f.name, f]));
    expect(byName.nombre).toMatchObject({ type: 'text', pages: [1], required: true, hasValue: false });
    expect(byName.cedula).toMatchObject({ maxLength: 10 });
    expect(byName.observaciones).toMatchObject({ pages: [2], multiline: true, hasValue: true });
    expect(byName.tipo).toMatchObject({ type: 'radio', options: ['Persona natural', 'Empresa'] });
    expect(byName.ciudad).toMatchObject({ type: 'dropdown', options: ['Bogotá', 'Medellín', 'Cali'] });
    expect(byName.dias).toMatchObject({ type: 'list', multiple: true });
    expect(byName.radicado).toMatchObject({ readOnly: true, hasValue: true });
    expect(JSON.stringify(info)).not.toMatch(/Texto previo|R-001/);
  });

  it('reads the field description (/TU) as its label', async () => {
    const { PDFHexString, PDFName } = await import('pdf-lib');
    const doc = await PDFDocument.load(await sampleForm());
    doc.getForm().getTextField('cedula').acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText('Número de cédula'));
    const info = (await inspect(await doc.save())).form!;
    expect(info.fields.find((f) => f.name === 'cedula')).toMatchObject({ label: 'Número de cédula' });
    expect(info.fields.find((f) => f.name === 'nombre')!.label).toBeUndefined();
  });

  it('has no form info for a document without fields', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    expect((await inspect(await doc.save())).form).toBeUndefined();
    expect(await formFields(await doc.save())).toBeUndefined();
  });

  it('fills every kind of field, matching options without case or accents', async () => {
    const { bytes, report } = await fillForm(await sampleForm(), {
      nombre: 'José Peña', cedula: '1020304050', acepta: 'sí', tipo: 'empresa', ciudad: 'medellin', dias: ['Lunes', 'miercoles'],
      observaciones: 'Primera línea\nSegunda línea',
    });
    expect(report.filled).toHaveLength(7);
    const form = (await PDFDocument.load(bytes)).getForm();
    expect(form.getTextField('nombre').getText()).toBe('José Peña');
    expect(form.getCheckBox('acepta').isChecked()).toBe(true);
    expect(form.getRadioGroup('tipo').getSelected()).toBe('Empresa');
    expect(form.getDropdown('ciudad').getSelected()).toEqual(['Medellín']);
    expect(form.getOptionList('dias').getSelected()).toEqual(['Lunes', 'Miércoles']);
  });

  it('refuses values that do not fit, before writing anything', async () => {
    const pdf = await sampleForm();
    const code = async (values: Record<string, unknown>) => (await fillForm(pdf, values as never).catch((e: HilvanaError) => e)) as HilvanaError;
    expect((await code({ apellido: 'x' })).code).toBe('FORM_UNKNOWN_FIELD');
    expect((await code({ cedula: '12345678901' })).code).toBe('FORM_TOO_LONG');
    expect((await code({ ciudad: 'Quito' })).code).toBe('FORM_UNKNOWN_OPTION');
    expect((await code({ radicado: 'R-999' })).code).toBe('FORM_READ_ONLY');
    expect((await code({ acepta: 'tal vez' })).code).toBe('FORM_VALUE_TYPE');
    expect((await code({ nombre: 'a\nb' })).code).toBe('FORM_NOT_MULTILINE');
    expect((await code({ tipo: ['Empresa', 'Persona natural'] })).code).toBe('FORM_ONE_OPTION');
    expect(checkFormValue({ name: 'x', type: 'text', pages: [1], required: false, readOnly: false, hasValue: false }, 'ok')).toBeUndefined();
  });

  it('flattens the form into the page when asked: the values stay, the fields go', async () => {
    const { bytes, report } = await fillForm(await sampleForm(), { nombre: 'Ana', acepta: true }, { flatten: true });
    expect(report.flattened).toBe(true);
    expect((await inspect(bytes)).form).toBeUndefined();
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const page = await (await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise).getPage(1);
    const text = (await page.getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join(' ');
    expect(text).toContain('Ana');
  });

  it('draws values outside the standard fonts with a font that has them', async () => {
    await expect(fillForm(await sampleForm(), { nombre: 'Ελένη' })).rejects.toMatchObject({ code: 'UNSUPPORTED_CHARACTERS' });
    const { bytes } = await fillForm(await sampleForm(), { nombre: 'Ελένη' }, { fonts: greekFonts() });
    expect((await PDFDocument.load(bytes)).getForm().getTextField('nombre').getText()).toBe('Ελένη');
    // One font per field: Greek and Latin letters together have no single font among the bundled subsets.
    await expect(fillForm(await sampleForm(), { nombre: 'Peña Ελένη' }, { fonts: greekFonts() })).rejects.toMatchObject({ code: 'FORM_MIXED_SCRIPTS' });
  });
});

describe('values in other alphabets, and clearing', () => {
  const textFont = () => [new Uint8Array(readFileSync(new URL('../../office/fonts/hilvana-text-400-normal.woff', import.meta.url)))];
  async function prefilled() {
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 300]);
    const form = doc.getForm();
    const t = form.createTextField('contact'); t.setText('HILVANA FIELD QA 6273'); t.addToPage(page, { x: 20, y: 220, width: 300, height: 24 });
    const d = form.createDropdown('ciudad'); d.addOptions(['Bogotá', 'Medellín']); d.select('Bogotá'); d.addToPage(page, { x: 20, y: 170, width: 200, height: 24 });
    const r = form.createRadioGroup('tipo'); r.addOptionToPage('A', page, { x: 20, y: 120 }); r.addOptionToPage('B', page, { x: 60, y: 120 }); r.select('A');
    form.createTextField('nombre').addToPage(page, { x: 20, y: 60, width: 300, height: 24 });
    return doc.save();
  }

  // QA, 7 December 2026: refused with "separate the alphabets" although every letter is Latin.
  it('fills Latin Extended, Greek and Cyrillic in one field with one font', async () => {
    const { bytes } = await fillForm(await prefilled(), { nombre: 'Žofie Dvořáková · Ελένη · Ольга' }, { fonts: textFont });
    expect((await PDFDocument.load(bytes)).getForm().getTextField('nombre').getText()).toBe('Žofie Dvořáková · Ελένη · Ольга');
  });

  it('characters no font has are named, without asking to split the field', async () => {
    await expect(fillForm(await prefilled(), { nombre: 'José 日本' }, { fonts: textFont })).rejects.toMatchObject({ code: 'UNSUPPORTED_CHARACTERS', details: { chars: '日本' } });
  });

  it('an empty value clears a text field, a dropdown and radio buttons that came filled in', async () => {
    const { bytes } = await fillForm(await prefilled(), { contact: '', ciudad: '', tipo: [] });
    const form = (await PDFDocument.load(bytes)).getForm();
    expect(form.getTextField('contact').getText() ?? '').toBe('');
    expect(form.getDropdown('ciudad').getSelected()).toEqual([]);
    expect(form.getRadioGroup('tipo').getSelected()).toBeUndefined();
  });
});

describe('files from other tools', () => {
  // QA, 7 December 2026 (EX-09): a form whose resources name Helvetica "/Helv" came back with fields
  // set in "/Helvetica", a name the form did not define; Poppler: "Unknown font tag 'Helvetica'".
  it('the font a filled field names is defined in the form resources', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 200]);
    const field = doc.getForm().createTextField('contact');
    field.setText('ya lleno');
    field.addToPage(page, { x: 20, y: 100, width: 200, height: 24 });
    const helv = await doc.embedFont(StandardFonts.Helvetica);
    const acro = doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict);
    acro.set(PDFName.of('DR'), doc.context.obj({ Font: { Helv: helv.ref } }));
    acro.set(PDFName.of('NeedAppearances'), doc.context.obj(true));
    field.acroField.dict.set(PDFName.of('DA'), PDFString.of('/Helv 10 Tf 0 g'));
    const { bytes } = await fillForm(await doc.save({ updateFieldAppearances: false }), { contact: 'CONTROL DE TEXTO 5041' });
    const out = await PDFDocument.load(bytes);
    const da = out.getForm().getTextField('contact').acroField.getDefaultAppearance()!;
    const name = /\/(\S+)\s+[\d.]+\s+Tf/.exec(da)![1]!;
    const fonts = out.catalog.lookup(PDFName.of('AcroForm'), PDFDict).lookup(PDFName.of('DR'), PDFDict).lookup(PDFName.of('Font'), PDFDict);
    expect(fonts.has(PDFName.of(name))).toBe(true);
    expect(fonts.has(PDFName.of('Helv'))).toBe(true); // what the form had stays
  });

  /** A form whose radio kids repeat /FT /Btn, as ReportLab writes them. */
  async function reportlabRadios() {
    const doc = await PDFDocument.create();
    const page = doc.addPage([450, 650]);
    const form = doc.getForm();
    form.createTextField('nombre').addToPage(page, { x: 40, y: 560, width: 200, height: 20 });
    const tipo = form.createRadioGroup('tipo');
    tipo.addOptionToPage('A', page, { x: 40, y: 330, width: 20, height: 20 });
    tipo.addOptionToPage('B', page, { x: 40, y: 300, width: 20, height: 20 });
    for (const w of tipo.acroField.getWidgets()) w.dict.set(PDFName.of('FT'), PDFName.of('Btn'));
    return doc.save();
  }

  /** Every reference on the page and in the form points at an object that exists. */
  async function noDangling(bytes: Uint8Array) {
    const doc = await PDFDocument.load(bytes);
    const refs = [...(doc.getPage(0).node.Annots()?.asArray() ?? []), ...(doc.catalog.getAcroForm()?.Fields()?.asArray() ?? [])];
    return refs.filter((r) => r instanceof PDFRef && !doc.context.lookup(r)).map(String);
  }

  it('flattening radio buttons leaves no references to deleted widgets', async () => {
    const { bytes } = await fillForm(await reportlabRadios(), { nombre: 'Jorge', tipo: 'B' }, { flatten: true });
    expect(await noDangling(bytes)).toEqual([]);
  });

  it('saves a file whose catalog has generation 1 (edited in place by another tool)', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    const ctx = doc.context;
    const root = ctx.trailerInfo.Root as PDFRef;
    const moved = PDFRef.of(root.objectNumber + 100, 1);
    ctx.assign(moved, ctx.lookup(root)!);
    ctx.delete(root);
    ctx.trailerInfo.Root = moved;
    const before = await doc.save({ useObjectStreams: false });
    expect(new TextDecoder('latin1').decode(before)).toContain(`/Root ${moved.objectNumber} 1 R`);

    const rotated = await rotate(before, 90);
    const reread = await PDFDocument.load(rotated);
    expect(reread.getPageCount()).toBe(1);
    expect(String(reread.context.trailerInfo.Root)).toMatch(/ 0 R$/);
  });
});
