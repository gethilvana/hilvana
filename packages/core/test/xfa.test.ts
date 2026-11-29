/** Labels from XFA templates (Adobe LiveCycle forms such as the IRS's), matched to their AcroForm fields. */
import { describe, expect, it, vi } from 'vitest';
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import { fillForm, inspect } from '@hilvana/core';
import { xfaLabels } from '../src/xfa.js';

const TEMPLATE = `<?xml version="1.0"?>
<template xmlns="http://www.xfa.org/schema/xfa-template/2.8/">
  <subform name="topmostSubform">
    <pageSet><pageArea name="Page1"/></pageSet>
    <subform name="Page1">
      <draw name="title"><caption><value><text>Not a field</text></value></caption></draw>
      <field name="f1_1"><caption><value><exData contentType="text/html"><body xmlns="http://www.w3.org/1999/xhtml"><p><b>1</b> Nombre &amp; apellido <span>(obligatorio)</span></p></body></exData></value></caption></field>
      <subform><!-- unnamed: transparent -->
        <field name="c1_1"><caption><value><text>Caption only</text></value></caption><assist><toolTip>Individuo</toolTip></assist></field>
        <field name="c1_1"><assist><speak>Empresa</speak></assist></field>
      </subform>
      <subform name="SSN">
        <field name="f1_2"><caption><value><text>Primeros 3 dígitos</text></value></caption></field>
      </subform>
      <field name="f1_3"/>
    </subform>
  </subform>
</template>`;

describe('XFA labels', () => {
  it("builds each field's SOM path the way its AcroForm twin is named, preferring tooltip, then speak, then caption", () => {
    const labels = xfaLabels(TEMPLATE);
    expect(Object.fromEntries(labels)).toEqual({
      'topmostSubform[0].Page1[0].f1_1[0]': '1 Nombre & apellido (obligatorio)',
      'topmostSubform[0].Page1[0].c1_1[0]': 'Individuo',
      'topmostSubform[0].Page1[0].c1_1[1]': 'Empresa',
      'topmostSubform[0].Page1[0].SSN[0].f1_2[0]': 'Primeros 3 dígitos',
    });
  });

  it('shortens long captions at a word', () => {
    const long = 'palabra '.repeat(60);
    const label = xfaLabels(`<template><subform name="a"><field name="x"><caption><value><text>${long}</text></value></caption></field></subform></template>`).get('a[0].x[0]')!;
    expect(label.length).toBeLessThanOrEqual(161);
    expect(label).toMatch(/palabra…$/);
  });

  it('labels the fields of a PDF that carries XFA, drops the XFA quietly when filling, and keeps working without it', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    const form = doc.getForm();
    form.createTextField('one').addToPage(page, { x: 50, y: 700, width: 200, height: 20 });
    form.createTextField('two').addToPage(page, { x: 50, y: 660, width: 200, height: 20 });
    // pdf-lib cannot create dotted names directly: give the fields the hierarchical /T the IRS forms use.
    const fields = form.getFields();
    fields[0]!.acroField.dict.set(PDFName.of('T'), PDFString.of('topmostSubform[0].Page1[0].f1_1[0]'));
    fields[1]!.acroField.dict.set(PDFName.of('T'), PDFString.of('topmostSubform[0].Page1[0].SSN[0].f1_2[0]'));
    const stream = doc.context.flateStream(new TextEncoder().encode(TEMPLATE));
    const acro = doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict);
    acro.set(PDFName.of('XFA'), doc.context.obj([PDFHexString.fromText('template'), doc.context.register(stream)]));
    const bytes = await doc.save({ updateFieldAppearances: false }); // with it, pdf-lib would drop the XFA we just added

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const info = (await inspect(bytes)).form!;
    expect(info.xfa).toBe(true);
    expect(info.fields.map((f) => f.label)).toEqual(['1 Nombre & apellido (obligatorio)', 'Primeros 3 dígitos']);
    const { report } = await fillForm(bytes, { 'topmostSubform[0].Page1[0].f1_1[0]': 'Ana' });
    expect(report.xfaRemoved).toBe(true);
    // The labels outlive the XFA part: they become each field's standard tooltip (/TU).
    const after = (await inspect((await fillForm(bytes, { 'topmostSubform[0].Page1[0].f1_1[0]': 'Ana' })).bytes)).form!;
    expect(after.xfa).toBe(false);
    expect(after.fields.map((f) => f.label)).toEqual(['1 Nombre & apellido (obligatorio)', 'Primeros 3 dígitos']);
    expect(warn).not.toHaveBeenCalled(); // pdf-lib's "Removing XFA" notice never reaches stdout or the console
    warn.mockRestore();
  });
});

describe('Adobe usage rights (/Perms /UR3)', () => {
  it('are not counted as a signature, and are removed when a form is filled', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    doc.getForm().createTextField('nombre').addToPage(page, { x: 50, y: 700, width: 200, height: 20 });
    const ur3 = doc.context.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'adbe.pkcs7.detached', ByteRange: [0, 0, 0, 0], Contents: PDFHexString.of('00') });
    doc.catalog.set(PDFName.of('Perms'), doc.context.obj({ UR3: doc.context.register(ur3) }));
    const bytes = await doc.save();
    expect((await inspect(bytes)).signatures).toBe(0);
    const { bytes: filled } = await fillForm(bytes, { nombre: 'Ana' });
    expect((await PDFDocument.load(filled)).catalog.get(PDFName.of('Perms'))).toBeUndefined();
  });
});
