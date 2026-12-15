/**
 * Runs the real `hilvana` binary (built dist) end to end: behavior, exit codes and safety rules.
 * Requires `npm run build` first (CI does it).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TINY_PNG, makePdf, sampleForm } from '../../core/test/helpers.js';
import { sampleContract } from '../../office/test/fixtures.js';

const BIN = fileURLToPath(new URL('../dist/main.js', import.meta.url));
let dir: string;

function hilvana(...args: string[]): Promise<{ code: number; out: string; err: string }> {
  return hilvanaWith({}, ...args);
}
function hilvanaWith(env: Record<string, string>, ...args: string[]): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [BIN, ...args], { cwd: dir, env: { ...process.env, LANG: 'es_CO.UTF-8', HILVANA_LANG: '', ...env } }, (error, stdout, stderr) => {
      resolve({ code: error ? (error as { code?: number }).code ?? 1 : 0, out: stdout, err: stderr });
    });
  });
}
const md5 = async (f: string) => (await import('node:crypto')).createHash('md5').update(await fs.readFile(path.join(dir, f))).digest('hex');

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hilvana cli ñ-'));
  await fs.writeFile(path.join(dir, 'a.pdf'), await makePdf(3, { author: 'Ana' }));
  await fs.writeFile(path.join(dir, 'b con espacio.pdf'), await makePdf(2));
  await fs.writeFile(path.join(dir, 'firma.png'), TINY_PNG);
  await fs.writeFile(path.join(dir, 'contrato.docx'), await sampleContract());
  await fs.copyFile(fileURLToPath(new URL('../../core/test/fixtures/certificates/ana.p12', import.meta.url)), path.join(dir, 'ana.p12'));
});
afterAll(async () => { await fs.rm(dir, { recursive: true, force: true }); });

describe('hilvana CLI', { timeout: 60_000 }, () => {
  it('prints help in Spanish or English', async () => {
    expect((await hilvana('--help')).out).toContain('flujos de PDF privados');
    expect((await hilvana('--help', '--lang', 'en')).out).toContain('private PDF workflows');
  });

  it('merges, including Word and paths with spaces and accents', async () => {
    const r = await hilvana('merge', 'a.pdf', 'b con espacio.pdf', 'contrato.docx', '-o', 'todo ñ.pdf');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/todo ñ\.pdf · 7 páginas/);
  });

  it('converts Word, stamps unicode text, numbers, signs, compresses', async () => {
    expect((await hilvana('word', 'contrato.docx')).out).toMatch(/contrato\.pdf · 2 páginas/);
    expect((await hilvana('stamp', 'a.pdf', '--text', '✓ Aprobado Ελλάδα', '-o', 's.pdf')).code).toBe(0);
    expect((await hilvana('number', 'a.pdf', '--format', 'Página {n} de {total}', '-o', 'n.pdf')).code).toBe(0);
    expect((await hilvana('sign', 'a.pdf', '--image', 'firma.png', '-o', 'f.pdf')).code).toBe(0);
    expect((await hilvana('compress', 'a.pdf', '--target', '1MB', '-o', 'c.pdf')).out).toMatch(/→/);
  });

  it('crops by margins or to the content, flattens and sanitizes', async () => {
    const crop = await hilvana('crop', 'a.pdf', '--margins', '10,15', '-o', 'recortado.pdf');
    expect(crop.code).toBe(0);
    expect(crop.out).toMatch(/Se recortaron las páginas 1, 2, 3/);
    expect(crop.out).toMatch(/no lo borra del archivo/);
    expect((await hilvana('crop', 'a.pdf', '-o', 'x.pdf')).err).toMatch(/--margins o --auto/);
    expect((await hilvana('crop', 'a.pdf', '--auto', '-o', 'auto.pdf')).code).toBe(0);
    await fs.writeFile(path.join(dir, 'form.pdf'), await sampleForm());
    const flat = await hilvana('flatten', 'form.pdf', '-o', 'plano.pdf');
    expect(flat.out).toMatch(/Se aplanaron \d+ campos/);
    expect((await hilvana('inspect', 'plano.pdf', '--json')).out).not.toContain('"form"');
    const clean = await hilvana('sanitize', 'a.pdf', '-o', 'limpio.pdf', '--lang', 'en');
    expect(clean.out).toContain('The file had no scripts, attachments or external links.');
    expect((await hilvana('sanitize', 'a.pdf', '--keep', 'cookies', '-o', 'y.pdf')).code).toBe(2);
  });

  it('extracts embedded images into a folder', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    doc.addPage([300, 300]).drawImage(await doc.embedPng(TINY_PNG), { x: 0, y: 0, width: 100, height: 100 });
    await fs.writeFile(path.join(dir, 'foto.pdf'), await doc.save());
    const r = await hilvana('extract-images', 'foto.pdf', '--min-size', '1');
    expect(r.code).toBe(0);
    expect(r.out).toContain('Se extrajo 1 imagen.');
    expect((await fs.readdir(path.join(dir, 'foto-imagenes')))).toEqual(['foto-pagina-1-imagen-1.png']);
    expect((await hilvana('extract-images', 'foto.pdf', '--min-size', '1')).code).toBe(2); // exists: needs --force
  });

  it('turns a PDF into an Excel workbook', async () => {
    const r = await hilvana('to-excel', 'a.pdf', '--sheets', 'single');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/a\.xlsx · 3 páginas/);
    expect(r.out).toContain('No encontré tablas');
    const xlsx = await fs.readFile(path.join(dir, 'a.xlsx'));
    expect([...xlsx.subarray(0, 2)]).toEqual([0x50, 0x4b]); // a zip, as every .xlsx
    expect((await hilvana('to-excel', 'a.pdf')).code).toBe(2); // exists: needs --force
    expect((await hilvana('to-excel', 'a.pdf', '--sheets', 'tabs', '-o', 'x.xlsx')).code).toBe(2);
    expect((await hilvana('to-excel', 'a.pdf', '--decimal', 'semicolon', '-o', 'x.xlsx')).code).toBe(2);
  });

  it('never overwrites an input, not even with --force or through a link', async () => {
    const before = await md5('a.pdf');
    expect((await hilvana('rotate', 'a.pdf', '-o', './a.pdf', '--force')).err).toMatch(/No sobrescribo archivos de entrada/);
    try {
      await fs.link(path.join(dir, 'a.pdf'), path.join(dir, 'duro.pdf'));
      expect((await hilvana('rotate', 'a.pdf', '-o', 'duro.pdf', '--force')).err).toMatch(/No sobrescribo/);
    } catch { /* hard links unsupported on this filesystem */ }
    try {
      await fs.symlink('a.pdf', path.join(dir, 'enlace.pdf'));
      expect((await hilvana('rotate', 'a.pdf', '-o', 'enlace.pdf', '--force')).err).toMatch(/enlace simbólico/);
    } catch { /* symlinks need admin rights on Windows */ }
    expect(await md5('a.pdf')).toBe(before);
  });

  it('does not replace existing outputs without --force', async () => {
    await hilvana('rotate', 'a.pdf', '--angle', '90', '-o', 'r.pdf');
    const r = await hilvana('rotate', 'a.pdf', '--angle', '90', '-o', 'r.pdf');
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/ya existe/);
  });

  it('keeps recipe output names inside the input folder (D5)', async () => {
    await fs.writeFile(path.join(dir, 'mala.json'), JSON.stringify({ version: 1, steps: [{ op: 'rotate', angle: 90 }], output: { filename: '../../ESCAPE' } }));
    const r = await hilvana('run', 'mala.json', 'a.pdf');
    expect(r.code).toBe(0);
    await expect(fs.stat(path.join(dir, 'ESCAPE.pdf'))).resolves.toBeTruthy();
  });

  it('asks for confirmation on destructive recipes and accepts --yes', async () => {
    await fs.writeFile(path.join(dir, 'borrar.json'), JSON.stringify({ version: 1, steps: [{ op: 'remove', pages: '1' }] }));
    const no = await hilvana('run', 'borrar.json', 'a.pdf', '-o', 'x1.pdf');
    expect(no.code).toBe(1);
    expect(no.err).toMatch(/usa --yes/);
    expect((await hilvana('run', 'borrar.json', 'a.pdf', '-o', 'x1.pdf', '--yes')).out).toMatch(/2 páginas/);
  });

  it('gives clear errors and exit codes (D8–D10)', async () => {
    expect(await hilvana('noexiste.pdf')).toMatchObject({ code: 2, err: expect.stringMatching(/Comando desconocido/) });
    expect(await hilvana('rotate', 'a.pdf', '--angle', '45', '-o', 'z.pdf')).toMatchObject({ code: 2, err: expect.stringMatching(/90, 180 o 270/) });
    expect(await hilvana('compress', 'a.pdf', '--target', '2XB')).toMatchObject({ code: 2 });
    expect(await hilvana('inspect', 'no-esta.pdf')).toMatchObject({ code: 1, err: expect.stringMatching(/No encuentro el archivo/) });
    await fs.writeFile(path.join(dir, 'rota.json'), '{malo');
    expect((await hilvana('run', 'rota.json', 'a.pdf')).err).toMatch(/no es un JSON válido/);
    await fs.writeFile(path.join(dir, 'falso.pdf'), 'hola');
    expect((await hilvana('inspect', 'falso.pdf')).err).toMatch(/no es un PDF válido/);
    expect((await hilvana('word', 'a.pdf')).err).toMatch(/no es un documento de Word/);
  });

  it('exits 3 when a recipe runs but misses a goal', async () => {
    await fs.writeFile(path.join(dir, 'meta.json'), JSON.stringify({ version: 1, steps: [{ op: 'rotate', angle: 90 }], goals: { pageCount: 99 } }));
    expect((await hilvana('run', 'meta.json', 'a.pdf', '-o', 'm.pdf')).code).toBe(3);
  });
});

describe('signed PDFs', () => {
  it('inspect counts signatures, and changing one warns that the signature is not kept', async () => {
    const { makeSignedPdf } = await import('../../core/test/helpers.js');
    await fs.writeFile(path.join(dir, 'firmado.pdf'), await makeSignedPdf(2));
    expect((await hilvana('inspect', 'firmado.pdf')).out).toMatch(/Firmas digitales: 1/);
    const r = await hilvana('stamp', 'firmado.pdf', '--text', 'Recibido', '-o', 'firmado-sellado.pdf');
    expect(r.code).toBe(0);
    expect(r.err).toMatch(/"firmado.pdf" está firmado digitalmente/);
    expect((await hilvana('inspect', 'firmado-sellado.pdf')).out).toMatch(/Firmas digitales: 0/);
  });
});

describe('protected PDFs', () => {
  const enc = (n: string) => fs.readFile(new URL(`../../core/test/fixtures/encrypted/${n}`, import.meta.url));
  it('open files with only restrictions on their own, saying so', async () => {
    await fs.writeFile(path.join(dir, 'extracto.pdf'), await enc('permisos-aes256.pdf'));
    expect((await hilvana('inspect', 'extracto.pdf')).out).toMatch(/Protegido: sí, solo restricciones de uso/);
    const r = await hilvana('number', 'extracto.pdf', '-o', 'extracto-num.pdf');
    expect(r.code).toBe(0);
    expect(r.err).toMatch(/tenía restricciones de uso/);
  });
  it('ask for --password, reject a wrong one, open with the right one', async () => {
    await fs.writeFile(path.join(dir, 'privado.pdf'), await enc('contrasena-aes256.pdf'));
    const none = await hilvana('rotate', 'privado.pdf', '--angle', '90', '-o', 'p1.pdf');
    expect(none.code).not.toBe(0);
    expect(none.err).toMatch(/necesita una contraseña[\s\S]*--password/);
    expect((await hilvana('rotate', 'privado.pdf', '--angle', '90', '--password', 'mala', '-o', 'p2.pdf')).err).toMatch(/La contraseña no abre/);
    const ok = await hilvana('rotate', 'privado.pdf', '--angle', '90', '--password', 'abierto', '-o', 'p3.pdf');
    expect(ok.code).toBe(0);
    expect((await hilvana('inspect', 'p3.pdf')).out).toMatch(/Protegido: no/);
  });
  it('unlock removes the password or restrictions and changes nothing else', async () => {
    await fs.writeFile(path.join(dir, 'privado2.pdf'), await enc('contrasena-aes256.pdf'));
    const ok = await hilvanaWith({ HILVANA_PDF_PASSWORD: 'abierto' }, 'unlock', 'privado2.pdf', '-o', 'privado2-libre.pdf');
    expect(ok.code).toBe(0);
    expect(ok.err).toMatch(/se abrió con su contraseña/);
    expect((await hilvana('inspect', 'privado2-libre.pdf')).out).toMatch(/Páginas: 3[\s\S]*Protegido: no/);
    const plain = await hilvana('unlock', 'a.pdf', '-o', 'a-libre.pdf');
    expect(plain.code).toBe(0);
    expect(plain.err).toMatch(/no tiene contraseña ni restricciones/);
  });
  it('repair recovers a file with junk before its header and leaves a healthy one alone', async () => {
    const good = await fs.readFile(path.join(dir, 'a.pdf'));
    const junk = new Uint8Array([...new TextEncoder().encode('basura\n'), ...good]);
    await fs.writeFile(path.join(dir, 'roto.pdf'), junk);
    const fixed = await hilvana('repair', 'roto.pdf', '-o', 'roto-ok.pdf');
    expect(fixed.code).toBe(0);
    expect(fixed.out).toMatch(/Se reparó "roto.pdf"/);
    expect((await hilvana('inspect', 'roto-ok.pdf')).out).toMatch(/Páginas: \d/);
    const healthy = await hilvana('repair', 'a.pdf', '-o', 'a-ok.pdf');
    expect(healthy.code).toBe(0);
    expect(healthy.out).toMatch(/no tenía nada que reparar/);
    await expect(fs.access(path.join(dir, 'a-ok.pdf'))).rejects.toThrow();
  });
});

describe('Amazon KDP', () => {
  it('checks an interior, fixes it with --fix, and exits 1 while it does not meet KDP', async () => {
    const { PDFDocument, rgb } = await import('pdf-lib');
    const doc = await PDFDocument.create({ updateMetadata: false });
    for (let i = 0; i < 25; i++) doc.addPage([612, 792]).drawRectangle({ x: 2, y: 2, width: 608, height: 788, borderColor: rgb(0, 0, 0), borderWidth: 1 });
    await fs.writeFile(path.join(dir, 'libro.pdf'), await doc.save());
    const check = await hilvana('kdp', 'libro.pdf', '--trim', '6x9');
    expect(check.code).toBe(1);
    expect(check.out).toMatch(/el tamaño debe ser 6 × 9"/);
    expect((await hilvana('kdp', 'libro.pdf')).err).toMatch(/Falta --trim/);
    const fixed = await hilvana('kdp', 'libro.pdf', '--trim', '6x9', '--fix', '-o', 'libro-kdp.pdf');
    expect(fixed.code).toBe(0);
    expect(fixed.out).toMatch(/Se agregó una página en blanco al final/);
    expect(fixed.out).toMatch(/✓ Cumple los requisitos de KDP para tapa blanda 6x9" sin sangrado/);
    const json = JSON.parse((await hilvana('kdp', 'libro-kdp.pdf', '--trim', '6x9', '--json')).out);
    expect(json).toMatchObject({ ok: true, pageCount: 26 });
  });
});

describe('recipes that split', () => {
  it('write each part into the -o folder, creating it', async () => {
    await fs.writeFile(path.join(dir, 'dividir.json'), JSON.stringify({ version: 1, steps: [{ op: 'split', ranges: ['1', '2-last'] }] }));
    const r = await hilvana('run', 'dividir.json', 'a.pdf', '-o', 'partes');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Dividir en 2 archivos/);
    expect((await fs.readdir(path.join(dir, 'partes'))).sort()).toEqual(['a-hilvana-1.pdf', 'a-hilvana-2-last.pdf']);
    // Running again refuses to replace the parts unless --force.
    expect((await hilvana('run', 'dividir.json', 'a.pdf', '-o', 'partes')).err).toMatch(/ya existe/);
  });
});

describe('ocr', { timeout: 60_000 }, () => {
  it('makes a scan searchable, and says when nothing needs it', async () => {
    await fs.copyFile(fileURLToPath(new URL('../../office/test/fixtures/ocr/escaneo-jpeg.pdf', import.meta.url)), path.join(dir, 'escaneo.pdf'));
    const r = await hilvana('ocr', 'escaneo.pdf');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/escaneo-ocr\.pdf · 1 página/);
    expect(r.out).toMatch(/OCR: páginas 1, \d+ palabras/);
    const none = await hilvana('ocr', 'a.pdf');
    expect(none.out).toMatch(/ya tenían texto/);
    expect((await hilvana('ocr', 'escaneo.pdf', '--language', 'fra')).err).toMatch(/spa o eng/);
  });
});

describe('redact', { timeout: 60_000 }, () => {
  it('lists, then removes text for real, and rejects bad areas', async () => {
    const { PDFDocument, StandardFonts } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc.addPage([400, 200]).drawText('Cuenta 555 666 777 y correo ana@example.com', { x: 20, y: 100, size: 12, font });
    await fs.writeFile(path.join(dir, 'datos.pdf'), await doc.save());
    const list = await hilvana('redact', 'datos.pdf', '--find', '555666777', '--pattern', 'email', '--list');
    expect(list.code).toBe(0);
    expect(list.out).toMatch(/pág\. 1: 555 666 777/);
    expect(list.out).toMatch(/2 coincidencias, 0 áreas/);
    await expect(fs.stat(path.join(dir, 'datos-redacted.pdf'))).rejects.toThrow();
    const r = await hilvana('redact', 'datos.pdf', '--find', '555666777', '--pattern', 'email', '--area', '1:0,0,10,10');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Verificado/);
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = pdfjs.getDocument({ data: new Uint8Array(await fs.readFile(path.join(dir, 'datos-redacted.pdf'))), verbosity: 0 });
    const text = (await (await (await task.promise).getPage(1)).getTextContent()).items.map((x) => ('str' in x ? x.str : '')).join(' ');
    await task.destroy();
    expect(text).toContain('Cuenta');
    expect(text).not.toMatch(/555|666|777|ana@example/);
    expect((await hilvana('redact', 'datos.pdf', '--area', '1:abc')).err).toMatch(/Área no válida/);
    expect((await hilvana('redact', 'datos.pdf', '--pattern', 'dni')).err).toMatch(/--pattern acepta/);
  });
});

describe('run --each', { timeout: 60_000 }, () => {
  it('applies a recipe to each document into a folder, and keeps going past a failing one', async () => {
    await fs.writeFile(path.join(dir, 'numerar.json'), JSON.stringify({ version: 1, steps: [{ op: 'numberPages' }], output: { filename: '{name}-num' } }));
    const r = await hilvana('run', 'numerar.json', 'a.pdf', 'b con espacio.pdf', 'contrato.docx', '--each', '-o', 'lote');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Para cada uno de 3 documentos/);
    expect(r.out).toMatch(/3 de 3 archivos procesados/);
    expect((await fs.readdir(path.join(dir, 'lote'))).sort()).toEqual(['a-num.pdf', 'b con espacio-num.pdf', 'contrato-num.pdf']);

    await fs.writeFile(path.join(dir, 'quitar3.json'), JSON.stringify({ version: 1, steps: [{ op: 'remove', pages: '3' }] }));
    const partial = await hilvana('run', 'quitar3.json', 'a.pdf', 'b con espacio.pdf', '--each', '--yes', '-o', 'lote2');
    expect(partial.code).toBe(1);
    expect(partial.err).toMatch(/"b con espacio\.pdf": La página 3 no existe/);
    expect(await fs.readdir(path.join(dir, 'lote2'))).toEqual(['a-hilvana.pdf']);
  });

  it('refuses a recipe that names documents', async () => {
    await fs.writeFile(path.join(dir, 'nombrada.json'), JSON.stringify({ version: 1, steps: [{ op: 'merge', files: ['a.pdf'] }] }));
    const r = await hilvana('run', 'nombrada.json', 'a.pdf', '--each', '-o', 'lote3');
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/no puede nombrar archivos/);
  });
});

describe('protect and certify', { timeout: 60_000 }, () => {
  it('protects with a password from the environment, never from a flag', async () => {
    const r = await hilvanaWith({ HILVANA_NEW_PASSWORD: 'secreto' }, 'protect', 'a.pdf', '-o', 'protegido.pdf');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/protegido\.pdf · 3 páginas/);
    expect(r.out).toContain('no hay forma de recuperarla');
    expect((await hilvana('inspect', 'protegido.pdf')).err).toMatch(/necesita una contraseña/);
    expect((await hilvanaWith({ HILVANA_PDF_PASSWORD: 'secreto' }, 'inspect', 'protegido.pdf')).out).toMatch(/Protegido: sí, con contraseña/);
  });

  it('restricts use without a password, and refuses when there is nothing to protect', async () => {
    const r = await hilvana('protect', 'a.pdf', '--restrict', 'copy,modify', '-o', 'restringido.pdf');
    expect(r.code).toBe(0);
    expect((await hilvana('inspect', 'restringido.pdf')).out).toMatch(/solo restricciones de uso/);
    const none = await hilvana('protect', 'a.pdf', '-o', 'nada.pdf');
    expect(none.code).toBe(2);
    expect(none.err).toMatch(/Nada que proteger/);
    expect((await hilvana('protect', 'a.pdf', '--restrict', 'imprimir')).err).toMatch(/--restrict acepta/);
  });

  it('signs with a certificate whose password comes from the environment', async () => {
    const r = await hilvanaWith({ HILVANA_CERT_PASSWORD: 'clave-ana' }, 'certify', 'a.pdf', '--cert', 'ana.p12', '--reason', 'Aprobado', '-o', 'con-certificado.pdf');
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.err).toBe('');
    expect(r.out).toMatch(/Firmado por Ana Prueba/);
    expect(r.out).toMatch(/autofirmado/);
    expect((await hilvana('inspect', 'con-certificado.pdf')).out).toMatch(/Firmas digitales: 1/);
    // A second signature keeps the first one.
    const again = await hilvanaWith({ HILVANA_CERT_PASSWORD: 'clave-ana' }, 'certify', 'con-certificado.pdf', '--cert', 'ana.p12', '-o', 'con-certificado-2.pdf');
    expect(again.out).toMatch(/ya tiene firmas/);
    expect((await hilvana('inspect', 'con-certificado-2.pdf')).out).toMatch(/Firmas digitales: 2/);
  });

  it('explains a missing or wrong certificate password', async () => {
    const missing = await hilvana('certify', 'a.pdf', '--cert', 'ana.p12', '-o', 'x.pdf');
    expect(missing.code).toBe(2);
    expect(missing.err).toMatch(/HILVANA_CERT_PASSWORD/);
    const wrong = await hilvanaWith({ HILVANA_CERT_PASSWORD: 'mala' }, 'certify', 'a.pdf', '--cert', 'ana.p12', '-o', 'x.pdf');
    expect(wrong.code).toBe(1);
    expect(wrong.err).toMatch(/La contraseña no abre el certificado/);
  });

  it('runs a recipe that signs, giving the certificate as an input', async () => {
    await fs.writeFile(path.join(dir, 'firmar.json'), JSON.stringify({ version: 1, steps: [{ op: 'numberPages' }, { op: 'signDigital', certificate: 'ana.p12' }] }));
    const r = await hilvanaWith({ HILVANA_CERT_PASSWORD: 'clave-ana' }, 'run', 'firmar.json', 'a.pdf', 'ana.p12', '-o', 'receta-firmada.pdf');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Firmar digitalmente con el certificado "ana\.p12"/);
    expect((await hilvana('inspect', 'receta-firmada.pdf')).out).toMatch(/Páginas: 3\nTamaño: .*\n.*\n.*\nFirmas digitales: 1/);
  });

  it('runs a recipe that protects, checking the result with its password', async () => {
    await fs.writeFile(path.join(dir, 'proteger.json'), JSON.stringify({ version: 1, steps: [{ op: 'protect', password: 'abc' }], goals: { pageCount: 3 } }));
    const r = await hilvana('run', 'proteger.json', 'a.pdf', '-o', 'receta-protegida.pdf');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/✓ Tiene exactamente 3 páginas/);
  });
});

// D24: the version was hard-coded and stayed at 0.1.0 in the 0.1.1 release.
describe('version', () => {
  it('CLI and MCP server report the version of their package', async () => {
    const { execFileSync } = await import('node:child_process');
    const { readFileSync } = await import('node:fs');
    const root = new URL('../../', import.meta.url);
    for (const [pkg, bin] of [['cli', 'dist/main.js'], ['mcp', 'dist/main.js']] as const) {
      const expected = JSON.parse(readFileSync(new URL(`${pkg}/package.json`, root), 'utf8')).version;
      // fileURLToPath, not URL.pathname: on Windows pathname is "/D:/..." and breaks the path.
      const { fileURLToPath } = await import('node:url');
      const out = execFileSync(process.execPath, [fileURLToPath(new URL(`${pkg}/${bin}`, root)), '--version'], { encoding: 'utf8' }).trim();
      expect(out).toBe(expected);
    }
  });
});

describe('forms', () => {
  it('lists the fields without their values, and fills them from --set or a JSON file', async () => {
    await fs.writeFile(path.join(dir, 'solicitud.pdf'), await sampleForm());
    const list = await hilvana('form', 'solicitud.pdf');
    expect(list.out).toMatch(/ciudad {2}\(dropdown; p\. 1\): Bogotá \| Medellín \| Cali/);
    expect(list.out).toMatch(/nombre {2}\(text, obligatorio; p\. 1\)/);
    expect(list.out).not.toMatch(/Texto previo|R-001/);
    const filled = await hilvana('form', 'solicitud.pdf', '--set', 'nombre=José Peña', '--set', 'ciudad=cali', '-o', 'llena.pdf');
    expect(filled.code).toBe(0);
    expect(filled.out).toMatch(/Se llenaron 2 campos del formulario/);
    await fs.writeFile(path.join(dir, 'valores.json'), JSON.stringify({ nombre: 'Ana', acepta: true, dias: ['Lunes'] }));
    const flat = await hilvana('form', 'solicitud.pdf', '--values', 'valores.json', '--flatten', '-o', 'plana.pdf');
    expect(flat.out).toMatch(/formulario quedó aplanado/);
    expect((await hilvana('form', 'plana.pdf')).out).toMatch(/no tiene campos de formulario/);
    const bad = await hilvana('form', 'solicitud.pdf', '--set', 'ciudad=Quito', '-o', 'mal.pdf');
    expect(bad.code).not.toBe(0);
    expect(bad.err).toMatch(/no ofrece la opción "Quito"/);
  });
});
