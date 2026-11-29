// Regenerates formulario.pdf: node e2e/fixtures/make-form.mjs e2e/fixtures (from the repo root, where pdf-lib is installed).
import { PDFDocument, PDFHexString, PDFName, StandardFonts } from 'pdf-lib';
import fs from 'node:fs';
// A request form with every kind of field (forms tool).
async function formulario(file) {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.HelveticaBold);
  const r = await d.embedFont(StandardFonts.Helvetica);
  const p = d.addPage([612, 792]);
  p.drawText('Solicitud de certificado', { x: 50, y: 730, size: 20, font: f });
  const form = d.getForm();
  const label = (t, y) => p.drawText(t, { x: 50, y, size: 11, font: r });
  label('Nombre completo *', 690); const nombre = form.createTextField('nombre'); nombre.enableRequired(); nombre.addToPage(p, { x: 200, y: 684, width: 330, height: 20 });
  label('Documento', 650); const doc = form.createTextField('documento'); doc.acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText('Número de documento')); doc.setMaxLength(10); doc.addToPage(p, { x: 200, y: 644, width: 150, height: 20 });
  label('Ciudad', 610); const ciudad = form.createDropdown('ciudad'); ciudad.addOptions(['Bogotá', 'Medellín', 'Cali', 'Barranquilla']); ciudad.addToPage(p, { x: 200, y: 604, width: 150, height: 20 });
  label('Tipo de solicitante', 570); const tipo = form.createRadioGroup('tipo');
  tipo.addOptionToPage('Persona natural', p, { x: 200, y: 566, width: 14, height: 14 }); p.drawText('Persona natural', { x: 220, y: 569, size: 10, font: r });
  tipo.addOptionToPage('Empresa', p, { x: 330, y: 566, width: 14, height: 14 }); p.drawText('Empresa', { x: 350, y: 569, size: 10, font: r });
  label('Observaciones', 530); const obs = form.createTextField('observaciones'); obs.enableMultiline(); obs.addToPage(p, { x: 200, y: 470, width: 330, height: 70 });
  label('Radicado', 440); const rad = form.createTextField('radicado'); rad.setText('R-2026-0042'); rad.enableReadOnly(); rad.addToPage(p, { x: 200, y: 434, width: 150, height: 20 });
  const acepta = form.createCheckBox('acepta'); acepta.addToPage(p, { x: 50, y: 400, width: 14, height: 14 }); p.drawText('Acepto el tratamiento de datos', { x: 70, y: 403, size: 10, font: r });
  fs.writeFileSync(file, await d.save());
}
await formulario(`${process.argv[2]}/formulario.pdf`);
