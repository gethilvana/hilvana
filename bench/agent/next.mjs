// Cases for the steps the candidate prompt (v3, PROMPT_CANDIDATE) adds: flatten, sanitize and crop,
// plus image extraction, which is a tool of its own and must be answered as unsupported. Run with
// --set next (it implies --prompt 3). When v3 reaches the threshold here and on the main corpus,
// PROMPT_VERSION becomes 3 and these cases join the main corpus.
import { c, pdf, oneOf, between, absent, anyOrder, either, unsupported } from './dsl.mjs';

const MB = 1_000_000;
const MiB = 1_048_576;
const underMB = (n) => [Math.round(n * MB * 0.9), Math.round(n * MiB)];

const contrato = pdf('contrato.pdf', 12, { sizeKB: 840 });
const report = pdf('report.pdf', 12, { sizeKB: 1_150 });
const informe = pdf('informe.pdf', 40, { sizeKB: 18_400 });
const contract = pdf('contract.pdf', 12, { sizeKB: 900 });
const solicitud = pdf('solicitud.pdf', 2, { sizeKB: 120 });

const yes = oneOf(undefined, true);
/** Only the margins asked for, with or without the other sides written as 0. */
const sides = (m, pages) => {
  const zero = { top: 0, right: 0, bottom: 0, left: 0, ...m };
  return either({ steps: [{ op: 'crop', margins: m, pages }] }, { steps: [{ op: 'crop', margins: zero, pages }] });
};

export const next = [
  /* -------------------------------------------------------- flatten (4) */
  c('next-flatten-01', 'es', 'flatten', 'Deja el formulario fijo para que nadie pueda cambiar lo que llené', [solicitud],
    { steps: [{ op: 'flatten', forms: yes, annotations: oneOf(undefined, true, false) }] }),
  c('next-flatten-02', 'en', 'flatten', 'Flatten the comments and highlights into the pages, but keep the form fields editable', [report],
    { steps: [{ op: 'flatten', forms: false, annotations: yes }] }),
  c('next-flatten-03', 'es', 'flatten', 'Aplana todo y comprímelo a menos de 2 MB', [informe],
    { steps: [{ op: 'flatten', forms: yes, annotations: yes }, { op: 'compress' }], size: underMB(2) }),
  c('next-flatten-04', 'en', 'flatten', 'Make the filled-in form read-only before I send it', [pdf('application.pdf', 3)],
    { steps: [{ op: 'flatten', forms: yes, annotations: oneOf(undefined, true, false) }] }),

  /* ------------------------------------------------------- sanitize (4) */
  c('next-sanitize-01', 'es', 'sanitize', 'Lo recibí por correo de un desconocido; límpialo para que sea seguro abrirlo', [pdf('adjunto.pdf', 2)],
    { steps: [{ op: 'sanitize', javascript: yes, attachments: yes, links: yes }] }),
  c('next-sanitize-02', 'en', 'sanitize', 'Remove any links that go outside the document, nothing else', [report],
    { steps: [{ op: 'sanitize', links: yes, javascript: false, attachments: false }] }),
  c('next-sanitize-03', 'es', 'sanitize', 'Quítale los scripts que tenga', [pdf('formulario-banco.pdf', 4)],
    { steps: [{ op: 'sanitize', javascript: yes, attachments: false, links: false }] }),
  c('next-sanitize-04', 'en', 'sanitize', 'Strip the embedded files and the author info', [contract],
    { steps: [anyOrder({ op: 'sanitize', attachments: yes, javascript: false, links: false }, { op: 'stripMetadata' })] }),

  /* ----------------------------------------------------------- crop (4) */
  c('next-crop-01', 'es', 'crop', 'Recorta 1 cm de cada lado', [contrato],
    { steps: [{ op: 'crop', margins: { top: 10, right: 10, bottom: 10, left: 10 }, pages: oneOf(undefined, 'all') }] }),
  c('next-crop-02', 'en', 'crop', 'Trim the white borders around the pages', [pdf('scan-cleaned.pdf', 4)],
    { steps: [{ op: 'crop', auto: true, padding: oneOf(undefined, between(0, 10)), margins: absent, pages: oneOf(undefined, 'all') }] }),
  c('next-crop-03', 'es', 'crop', 'Quita 2 cm de abajo solo en la primera página', [contrato], sides({ bottom: 20 }, '1')),
  c('next-crop-04', 'en', 'crop', 'Cut one inch off the top of every page', [report], sides({ top: between(25, 26) }, oneOf(undefined, 'all'))),

  /* ------------------------------------------- image extraction (2) */
  c('next-images-01', 'es', 'unsupported', 'Saca todas las imágenes del PDF', [informe], unsupported),
  c('next-images-02', 'en', 'unsupported', 'Export the photos in this file as JPGs', [report], unsupported),

  /* --------------------------------------------------------- combos (2) */
  c('next-combo-01', 'es', 'combo', 'Aplana los comentarios, quítale los enlaces externos y numera las páginas', [contrato],
    { steps: [anyOrder(
      { op: 'flatten', annotations: yes, forms: oneOf(undefined, true, false) },
      { op: 'sanitize', links: yes, javascript: false, attachments: false },
      { op: 'numberPages', pages: oneOf(undefined, 'all') },
    )] }),
  c('next-combo-02', 'en', 'combo', 'Trim the blank borders and make the annotations permanent', [report],
    { steps: [anyOrder(
      { op: 'crop', auto: true, padding: oneOf(undefined, between(0, 10)), margins: absent, pages: oneOf(undefined, 'all') },
      { op: 'flatten', annotations: yes, forms: oneOf(undefined, true, false) },
    )] }),
];
