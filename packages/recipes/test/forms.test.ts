/** The fillForm step: checked against the real form when planning, filled when running. */
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { plan, plannerSchema, run } from '@hilvana/recipes';
import { makePdf, sampleForm } from '../../core/test/helpers.js';

const fill = (values: Record<string, unknown>, flatten?: boolean) => ({ version: 1, steps: [{ op: 'fillForm', values, ...(flatten ? { flatten } : {}) }] });

describe('fillForm step', { timeout: 60_000 }, () => {
  it('plans against the real form: describes the step, warns about overwrites and empty required fields', async () => {
    const p = await plan(fill({ cedula: '123', observaciones: 'Nueva', acepta: true }), [{ name: 'solicitud.pdf', bytes: await sampleForm() }], 'es');
    expect(p.ok).toBe(true);
    expect(p.destructiveSteps).toEqual([]);
    expect(p.steps[1]).toBe('2. Llenar el formulario (3 campos: "cedula", "observaciones", "acepta")');
    expect(p.warnings).toContain('Estos campos ya tenían un valor y se reemplazará en el resultado: "observaciones".');
    expect(p.warnings).toContain('Campos obligatorios que quedarán vacíos: "nombre".');
  });

  it('names fields by their label when the form has one, as people see them', async () => {
    const { PDFDocument, PDFHexString, PDFName } = await import('pdf-lib');
    const doc = await PDFDocument.load(await sampleForm());
    doc.getForm().getTextField('cedula').acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText('Número de cédula de ciudadanía del titular de la cuenta bancaria:'));
    const files = [{ name: 'f.pdf', bytes: await doc.save() }];
    const p = await plan(fill({ cedula: '123456789012' }), files, 'es');
    expect(p.issues[0]!.message).toBe('El valor para «Número de cédula de ciudadanía del titular de…» supera los 10 caracteres que admite el campo.');
    const ok = await plan(fill({ cedula: '123' }), files, 'es');
    expect(ok.steps[1]).toBe('2. Llenar el formulario (1 campo: «Número de cédula de ciudadanía del titular de…»)');
  });

  it('refuses unknown fields, bad options and several documents before running', async () => {
    const form = await sampleForm();
    const p = await plan(fill({ apellido: 'x', ciudad: 'Quito' }), [{ name: 'f.pdf', bytes: form }], 'en');
    expect(p.issues.map((i) => i.code)).toEqual(['FORM_UNKNOWN_FIELD', 'FORM_UNKNOWN_OPTION']);
    expect(p.issues[1]!.message).toBe('Field "ciudad" does not offer "Quito". Options: Bogotá, Medellín, Cali.');
    const two = await plan(fill({ nombre: 'x' }), [{ name: 'a.pdf', bytes: form }, { name: 'b.pdf', bytes: form }], 'en');
    expect(two.issues.map((i) => i.code)).toEqual(['FORM_ONE_DOCUMENT']);
    const none = await plan(fill({ nombre: 'x' }), [{ name: 'plano.pdf', bytes: await makePdf(1) }], 'es');
    expect(none.issues[0]!.message).toBe('"plano.pdf" no tiene campos de formulario para llenar.');
  });

  it('fills in the form, and needs confirmation only to flatten it', async () => {
    const files = [{ name: 'solicitud.pdf', bytes: await sampleForm() }];
    const res = await run(fill({ nombre: 'Ana Gómez', tipo: 'Empresa' }), files, { lang: 'es' });
    expect(res.notes).toContain('Se llenaron 2 campos del formulario.');
    expect((await PDFDocument.load(res.bytes)).getForm().getTextField('nombre').getText()).toBe('Ana Gómez');

    await expect(run(fill({ nombre: 'Ana' }, true), files, { lang: 'es' })).rejects.toMatchObject({ issues: [{ code: 'CONFIRMATION_REQUIRED' }] });
    const flat = await run(fill({ nombre: 'Ana' }, true), files, { lang: 'es', confirmed: true });
    expect(flat.notes).toContain('Se llenó 1 campo y el formulario quedó aplanado: ya no se puede editar.');
  });

  it('is not offered to the integrated agent yet (the harness has not measured it)', () => {
    expect(JSON.stringify(plannerSchema())).not.toContain('fillForm');
  });
});
