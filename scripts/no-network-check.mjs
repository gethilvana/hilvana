// Runs the whole engine with the network blocked (node --import ./scripts/deny-net.mjs): Word to PDF,
// merge, number, stamp, sign with an image and with a certificate, compress (MozJPEG), OCR (Tesseract, bundled models), redact,
// protect and unlock, metadata, split, forms and KDP. Prints one JSON line; the test reads it. Run `npm run build` first.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { run } from '@hilvana/recipes';

const fx = (name) => readFileSync(fileURLToPath(new URL(name.endsWith('.p12') ? `../packages/core/test/fixtures/certificates/${name}` : `../packages/web/e2e/fixtures/${name}`, import.meta.url)));
const results = {};
// A small form, built here: the fixtures have none.
const formDoc = await PDFDocument.create();
const formPage = formDoc.addPage([612, 792]);
formDoc.getForm().createTextField('nombre').addToPage(formPage, { x: 50, y: 700, width: 300, height: 20 });
formDoc.getForm().createCheckBox('acepta').addToPage(formPage, { x: 50, y: 660, width: 15, height: 15 });
const formBytes = await formDoc.save();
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
  cropFlattenSanitize: [{ version: 1, steps: [{ op: 'crop', auto: true }, { op: 'fillForm', values: { nombre: 'Ana' } }, { op: 'flatten' }, { op: 'sanitize' }] }, [['solicitud.pdf']]],
};
for (const [name, [recipe, files]] of Object.entries(cases)) {
  try {
    const res = await run(recipe, files.map(([f, password]) => ({ name: f, bytes: f === 'solicitud.pdf' ? formBytes : fx(f), ...(password ? { password } : {}) })), { confirmed: true, lang: 'en' });
    results[name] = { ok: true, outputs: res.outputs.length, pages: res.pageCount };
  } catch (e) {
    results[name] = { ok: false, error: String(e.message).slice(0, 300) };
  }
}
console.log(JSON.stringify({ blocked, attempts: globalThis.__hilvanaNetworkAttempts ?? [], results }));
