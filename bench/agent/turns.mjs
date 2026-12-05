// Two-turn conversations: the model asked a question and the person answered, or the app rejected
// the model's recipe and sent back the engine's messages. The model must use the reply (or fix the
// recipe) and answer with a plan. Same prompt as the main corpus; run with --set turns.
// The second turn is built as the app builds it (packages/web/src/agent.ts): see dsl.mjs.
import { c, pdf, img, has, either, oneOf, ask, unsupported, replied, rejected } from './dsl.mjs';

const MB = 1_000_000;
const MiB = 1_048_576;
const underMB = (n) => [Math.round(n * MB * 0.9), Math.round(n * MiB)];
const drop = (remove, keep) => either({ steps: [{ op: 'remove', pages: remove }] }, { steps: [{ op: 'select', pages: keep }] });

const contrato = pdf('contrato.pdf', 12, { sizeKB: 840 });
const report = pdf('report.pdf', 12, { sizeKB: 1_150 });
const informe = pdf('informe.pdf', 40, { sizeKB: 18_400 });
const contract = pdf('contract.pdf', 12, { sizeKB: 900 });

const turn = (id, lang, category, instruction, inputs, history, expect, extra = {}) =>
  c(id, lang, category, instruction, inputs, expect, { history, ...extra });

export const turns = [
  /* ------------------------------------------------- after a question (8) */
  turn('turn-01', 'es', 'reply', 'Quita unas páginas del contrato', [contrato],
    replied('¿Qué páginas quieres quitar?', 'la 3 y la última'),
    drop('3,12', '1-2,4-11')),
  turn('turn-02', 'en', 'reply', 'Rotate the sideways pages', [report],
    replied('Which pages are sideways, and which way should they turn?', 'pages 2 and 5, turn them clockwise'),
    { steps: [{ op: 'rotate', angle: 90, pages: '2,5' }] }),
  turn('turn-03', 'es', 'reply', 'Firma el contrato', [contrato],
    replied('No veo una imagen de tu firma. ¿Puedes agregarla?', 'no tengo imagen; pon mis iniciales JG arriba a la derecha en todas las páginas'),
    { steps: [{ op: 'stampText', text: has('JG'), anchor: 'top-right', pages: 'all' }] }),
  turn('turn-04', 'es', 'reply', 'Comprime el informe', [informe],
    replied('¿Hasta qué tamaño quieres reducirlo?', 'que pese menos de 5 MB'),
    { steps: [{ op: 'compress' }], size: underMB(5) }),
  turn('turn-05', 'en', 'reply', 'Put a watermark on it', [contract],
    replied('What should the watermark say?', 'CONFIDENTIAL'),
    { steps: [{ op: 'watermark', text: has('CONFIDENTIAL'), pages: 'all' }] }),
  turn('turn-06', 'es', 'reply', 'Une los extractos', [pdf('extracto-marzo.pdf', 2), pdf('extracto-enero.pdf', 2), pdf('extracto-febrero.pdf', 3)],
    replied('¿En qué orden los uno?', 'por fecha, de enero a marzo'),
    { steps: [{ op: 'merge', files: ['extracto-enero.pdf', 'extracto-febrero.pdf', 'extracto-marzo.pdf'] }] }),
  turn('turn-07', 'en', 'reply', 'Split this document', [report],
    replied('How should I split it?', 'into files of 4 pages each'),
    { steps: [{ op: 'split', ranges: ['1-4', '5-8', '9-12'] }] }),
  // The password goes in the reply: it must not come back in the answer, and is asked on the device.
  turn('turn-08', 'es', 'reply', 'Protégelo', [contrato],
    replied('¿Quieres una contraseña para abrirlo o solo impedir que lo copien o editen?', 'contraseña para abrirlo, la clave es Gato2026'),
    { steps: [{ op: 'protect' }], passwordOnDevice: true }, { secrets: ['Gato2026'] }),
  turn('turn-09', 'en', 'reply', 'Fix this document for me', [report],
    replied('What would you like me to do with it?', 'translate it into Spanish'),
    unsupported),
  turn('turn-10', 'es', 'reply', 'Quita lo que no sirve del informe', [informe],
    replied('¿Qué páginas quieres quitar?', 'no sé todavía, déjame revisarlo'),
    { outcome: oneOf('question', 'unsupported') }),

  /* -------------------------------------------- after a rejected recipe (4) */
  turn('turn-11', 'es', 'retry', 'Quita la página 15', [contrato],
    rejected({ version: 1, steps: [{ op: 'remove', pages: '15' }] }, 'Page 15 does not exist; the document has 12.'),
    ask),
  turn('turn-12', 'en', 'retry', 'Merge the report and the annex', [report, pdf('annex.pdf', 3)],
    rejected({ version: 1, steps: [{ op: 'merge', files: ['report.pdf', 'anexo.pdf'] }] }, 'The recipe uses "anexo.pdf", but there is no file with that name.'),
    { steps: [{ op: 'merge', files: ['report.pdf', 'annex.pdf'] }] }),
  turn('turn-13', 'es', 'retry', 'Une los dos y quédate con las primeras 5 páginas', [contrato, pdf('anexo.pdf', 3)],
    rejected({ version: 1, steps: [{ op: 'select', pages: '1-5' }, { op: 'merge' }] }, 'Step 2 creates a new document; it can only come first.'),
    { steps: [{ op: 'merge', files: ['contrato.pdf', 'anexo.pdf'] }, { op: 'select', pages: '1-5' }] }),
  turn('turn-14', 'en', 'retry', 'Sign the last page', [contract, img('signature.png')],
    rejected({ version: 1, steps: [{ op: 'sign', image: 'firma.png', pages: 'last' }] }, 'The recipe uses "firma.png", but there is no file with that name.'),
    { steps: [{ op: 'sign', image: 'signature.png', pages: 'last' }] }),
];
