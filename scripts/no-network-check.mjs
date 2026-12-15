// Runs the whole engine with the network blocked (node --import ./scripts/deny-net.mjs): Word to PDF,
// merge, number, stamp, sign with an image and with a certificate, compress (MozJPEG) and its size estimate, OCR (Tesseract, bundled models), redact,
// protect and unlock, metadata, split, forms, KDP (prepare and coloring book), crop, flatten, sanitize, blank pages, deskew, repair and image extraction (pdf.js WebAssembly decoders included). Prints one JSON line; the test reads it. Run `npm run build` first.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { run } from '@hilvana/recipes';
import { estimateCompression, extractImages, pdfToExcel, pdfToWord } from '@hilvana/core';

const fx = (name) => readFileSync(fileURLToPath(new URL(name.endsWith('.p12') ? `../packages/core/test/fixtures/certificates/${name}` : `../packages/web/e2e/fixtures/${name}`, import.meta.url)));
const results = {};
// A small form, built here: the fixtures have none.
const formDoc = await PDFDocument.create();
const formPage = formDoc.addPage([612, 792]);
formDoc.getForm().createTextField('nombre').addToPage(formPage, { x: 50, y: 700, width: 300, height: 20 });
formDoc.getForm().createCheckBox('acepta').addToPage(formPage, { x: 50, y: 660, width: 15, height: 15 });
const formBytes = await formDoc.save();
// A damaged copy, built here too: junk before the header and the end cut off before the cross-reference table.
const whole = fx('factura-noviembre.pdf');
const cut = Buffer.from(whole).lastIndexOf('xref');
const damagedBytes = new Uint8Array([...new TextEncoder().encode('basura\n'), ...whole.subarray(0, cut > 0 ? cut : whole.length - 40)]);
let blocked = false;
try { await fetch('https://example.com'); } catch (e) { blocked = e.code === 'HILVANA_NETWORK_DENIED'; }

const cases = {
  word: [{ version: 1, steps: [{ op: 'merge' }] }, [['contrato.docx']]],
  mergeNumberStamp: [{ version: 1, steps: [{ op: 'merge' }, { op: 'numberPages' }, { op: 'stampText', text: 'Copia ✓ {date}' }, { op: 'watermark', text: 'BORRADOR' }] }, [['factura-octubre.pdf'], ['factura-noviembre.pdf']]],
  signImage: [{ version: 1, steps: [{ op: 'sign', image: 'foto.png', pages: 'last' }] }, [['factura-octubre.pdf'], ['foto.png']]],
  compress: [{ version: 1, steps: [{ op: 'compress', level: 'strong' }] }, [['escaneo.pdf']]],
  ocr: [{ version: 1, steps: [{ op: 'ocr', language: 'spa', force: true }] }, [['escaneo-ocr.pdf']]],
  redact: [{ version: 1, steps: [{ op: 'redact', patterns: ['email', 'number'] }] }, [['factura-octubre.pdf']]],
  protect: [{ version: 1, steps: [{ op: 'stripMetadata' }, { op: 'protect', password: 'prueba-sin-red' }] }, [['factura-noviembre.pdf']]],
  unlock: [{ version: 1, steps: [{ op: 'unlock' }] }, [['con-contrasena.pdf', 'abierto']]],
  signDigital: [{ version: 1, steps: [{ op: 'signDigital', certificate: 'ana.p12' }] }, [['factura-octubre.pdf'], ['ana.p12', 'clave-ana']]],
  split: [{ version: 1, steps: [{ op: 'split' }] }, [['factura-noviembre.pdf']]],
  fillForm: [{ version: 1, steps: [{ op: 'fillForm', values: { nombre: 'José Peña', acepta: true }, flatten: true }] }, [['solicitud.pdf']]],
  kdp: [{ version: 1, steps: [{ op: 'kdpPrepare', binding: 'paperback', trim: '8.5x11', padToMinimum: true }] }, [['escaneo.pdf']]],
  kdpColoring: [{ version: 1, steps: [{ op: 'kdpColoring', binding: 'paperback', trim: '8.5x11' }] }, [['foto.png']]],
  repair: [{ version: 1, steps: [{ op: 'repair' }, { op: 'numberPages' }] }, [['roto.pdf']]],
  cropFlattenSanitize: [{ version: 1, steps: [{ op: 'crop', auto: true }, { op: 'fillForm', values: { nombre: 'Ana' } }, { op: 'flatten' }, { op: 'sanitize' }] }, [['solicitud.pdf']]],
  blankDeskew: [{ version: 1, steps: [{ op: 'deskew' }, { op: 'removeBlank' }] }, [['escaneo.pdf']]],
};
for (const [name, [recipe, files]] of Object.entries(cases)) {
  try {
    const res = await run(recipe, files.map(([f, password]) => ({ name: f, bytes: f === 'solicitud.pdf' ? formBytes : f === 'roto.pdf' ? damagedBytes : fx(f), ...(password ? { password } : {}) })), { confirmed: true, lang: 'en' });
    results[name] = { ok: true, outputs: res.outputs.length, pages: res.pageCount };
  } catch (e) {
    results[name] = { ok: false, error: String(e.message).slice(0, 300) };
  }
}
// Image extraction is not a recipe step: called directly. A JPEG 2000 image goes through pdf.js's WebAssembly decoder.
try {
  const imgDoc = await PDFDocument.create();
  imgDoc.addPage([300, 300]).drawImage(await imgDoc.embedPng(fx('foto.png')), { x: 0, y: 0, width: 200, height: 200 });
  const r = await extractImages(await imgDoc.save(), { minSize: 1 });
  let jpx = 0;
  try { jpx = (await extractImages(new Uint8Array(readFileSync(fileURLToPath(new URL('../bench/.cache/pdfjs/test/pdfs/bug_jpx.pdf', import.meta.url)))))).images.length; } catch { jpx = -1; }
  results.extractImages = { ok: r.images.length === 1 && jpx !== 0, outputs: r.images.length, jpx };
} catch (e) {
  results.extractImages = { ok: false, error: String(e.message).slice(0, 300) };
}
// PDF to Word is not a recipe step either: text, a picture and a .docx out.
try {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 300]);
  page.drawImage(await doc.embedPng(fx('foto.png')), { x: 20, y: 120, width: 100, height: 100 });
  page.drawText('Hola', { x: 20, y: 60, size: 14 });
  const r = await pdfToWord(await doc.save());
  results.pdfToWord = { ok: r.report.paragraphs === 1 && r.report.images === 1 && r.bytes.byteLength > 0, paragraphs: r.report.paragraphs, images: r.report.images };
} catch (e) {
  results.pdfToWord = { ok: false, error: String(e.message).slice(0, 300) };
}
// PDF to Excel is not a recipe step either: a table and an .xlsx out.
try {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  [['Item', 'Cant', 'Valor'], ['A', '1', '1.250,50'], ['B', '2', '300,00'], ['C', '3', '12,00']].forEach((row, r) => row.forEach((t, c) => page.drawText(t, { x: 40 + c * 110, y: 240 - r * 16, size: 11 })));
  const r = await pdfToExcel(await doc.save());
  results.pdfToExcel = { ok: r.report.tables === 1 && r.report.numbers === 6 && r.bytes.byteLength > 0, tables: r.report.tables, numbers: r.report.numbers };
} catch (e) {
  results.pdfToExcel = { ok: false, error: String(e.message).slice(0, 300) };
}
// The size estimate the compress tool shows before running is not a recipe step either.
try {
  // escaneo-ocr.pdf holds a scanned page as an image: the estimate decodes it and encodes it with MozJPEG.
  const e = await estimateCompression(new Uint8Array(fx('escaneo-ocr.pdf')));
  results.estimateCompression = { ok: e.images.measured === 1 && e.levels.strong < e.before, before: e.before, strong: e.levels.strong };
} catch (e) {
  results.estimateCompression = { ok: false, error: String(e.message).slice(0, 300) };
}
console.log(JSON.stringify({ blocked, attempts: globalThis.__hilvanaNetworkAttempts ?? [], results }));
