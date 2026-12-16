import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PROMPT_VERSION, aliasInputs, dropUnasked, plan, plannerSchema, readAnswer, systemPrompt, userMessage, type PlannerInput } from '@hilvana/recipes';
import { PDFDocument } from 'pdf-lib';

/**
 * SHA-256 of the system prompt for each version measured by the agent harness. Changing the prompt
 * means a new PROMPT_VERSION, a new harness run (docs/agent-benchmark.md) and a new line here.
 */
const MEASURED: Record<number, string> = {
  2: 'e58e0d0c98a560d5eae9f024e8c3d15ac456f8263464f1d4a46384cf33559c9e',
  3: 'e7678912a36e8aa477d11e2fa52fa8906873151f55e955d6635ce97957653e92',
};

const pdf = async (pages: number) => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage();
  return doc.save();
};

describe('planner contract', () => {
  it('only changes together with PROMPT_VERSION and a harness run', () => {
    expect(createHash('sha256').update(systemPrompt()).digest('hex')).toBe(MEASURED[PROMPT_VERSION]);
  });

  it('never offers steps that need a secret', () => {
    const ops = plannerSchema().properties.steps.items.oneOf.map((s: any) => s.properties.op.const);
    expect(ops).not.toContain('signDigital');
    expect(ops).toContain('protect');
    expect(systemPrompt()).not.toContain('signDigital');
  });

  it('sends only the planner fields of each input', () => {
    const input = { name: 'a.pdf', kind: 'pdf', pages: 3, protected: 'password', password: 'hunter2', bytes: new Uint8Array(3) } as unknown as PlannerInput;
    const msg = JSON.parse(userMessage('Unlock it', [input]));
    expect(msg).toEqual({ request: 'Unlock it', inputs: [{ name: 'a.pdf', kind: 'PDF', pages: 3, protected: 'needs a password to open' }] });
    expect(userMessage('x', [input])).not.toContain('hunter2');
  });
});

describe('reading answers', () => {
  it('reads the three outcomes, with or without a fence', () => {
    expect(readAnswer('{"recipe":{"version":1,"steps":[{"op":"optimize"}]}}')).toEqual({ kind: 'recipe', recipe: { version: 1, steps: [{ op: 'optimize' }] }, passwordOnDevice: false });
    expect(readAnswer('Sure:\n```json\n{"recipe":{"version":1,"steps":[{"op":"protect"}]},"passwordOnDevice":true}\n```')).toMatchObject({ kind: 'recipe', passwordOnDevice: true });
    expect(readAnswer('{"question":" ¿Qué páginas? "}')).toEqual({ kind: 'question', text: '¿Qué páginas?' });
    expect(readAnswer('{"unsupported":"Hilvana no traduce."}')).toEqual({ kind: 'unsupported', text: 'Hilvana no traduce.' });
  });

  it('accepts a bare recipe and rejects everything else', () => {
    expect(readAnswer('{"version":1,"steps":[{"op":"optimize"}]}')).toMatchObject({ kind: 'recipe' });
    expect(readAnswer('')).toMatchObject({ kind: 'error' });
    expect(readAnswer('no json')).toMatchObject({ kind: 'error' });
    expect(readAnswer('{"recipe":{},"question":"x"}')).toMatchObject({ kind: 'error' });
    expect(readAnswer('{"question":""}')).toMatchObject({ kind: 'error' });
    expect(readAnswer('{"recipe":[1]}')).toMatchObject({ kind: 'error' });
  });
});

describe('hidden names (D19)', () => {
  const inputs: PlannerInput[] = [
    { name: 'extracto Juan Pérez.pdf', kind: 'pdf', pages: 2 },
    { name: 'Anexo.DOCX', kind: 'word', pages: 1 },
    { name: 'firma.png', kind: 'image' },
  ];

  it('sends aliases that keep only the extension', () => {
    const { inputs: aliased } = aliasInputs(inputs);
    expect(aliased.map((i) => i.name)).toEqual(['file-1.pdf', 'file-2.docx', 'file-3.png']);
    expect(userMessage('une', aliased)).not.toContain('Juan');
  });

  it('maps the aliases in a recipe back to the real names, which plan() accepts', async () => {
    const { restore } = aliasInputs(inputs);
    const recipe = restore({ version: 1, steps: [{ op: 'merge', files: ['file-1.pdf'] }, { op: 'sign', image: 'file-3.png', pages: 'last' }] });
    expect(recipe).toEqual({ version: 1, steps: [{ op: 'merge', files: ['extracto Juan Pérez.pdf'] }, { op: 'sign', image: 'firma.png', pages: 'last' }] });
    const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
    const checked = await plan(recipe, [{ name: 'extracto Juan Pérez.pdf', bytes: await pdf(2) }, { name: 'firma.png', bytes: png }]);
    expect(checked.issues).toEqual([]);
  });

  it('swaps the real names in the engine\'s messages for their aliases, so the retry does not leak them', async () => {
    const { restore, conceal } = aliasInputs(inputs);
    // The model picks a PDF as the signature image; the engine checks the real files and names one.
    const recipe = restore({ version: 1, steps: [{ op: 'sign', image: 'file-1.pdf', pages: 'last' }] });
    const checked = await plan(recipe, [{ name: 'extracto Juan Pérez.pdf', bytes: await pdf(2) }], 'en');
    const messages = checked.issues.map((i) => i.message);
    expect(messages.join('\n')).toContain('extracto Juan Pérez.pdf');
    const sent = messages.map(conceal).join('\n');
    expect(sent).not.toContain('Juan');
    expect(sent).toContain('file-1.pdf');
  });

  it('conceals longer names first and leaves other text alone', () => {
    const { conceal } = aliasInputs([{ name: 'a.pdf', kind: 'pdf', sizeKB: 1 }, { name: 'factura a.pdf', kind: 'pdf', sizeKB: 1 }, { name: 'x(1).pdf', kind: 'pdf', sizeKB: 1 }]);
    expect(conceal('"factura a.pdf" and "a.pdf" and "x(1).pdf": step 2')).toBe('"file-2.pdf" and "file-1.pdf" and "file-3.pdf": step 2');
    expect(conceal('nothing to hide')).toBe('nothing to hide');
  });

  it('leaves unknown names and non-recipes alone', () => {
    const { restore } = aliasInputs(inputs);
    expect(restore({ version: 1, steps: [{ op: 'merge', files: ['otro.pdf'] }] })).toEqual({ version: 1, steps: [{ op: 'merge', files: ['otro.pdf'] }] });
    expect(restore('nope')).toBe('nope');
  });
});

describe('steps nobody asked for', () => {
  const compressStrip = { version: 1, steps: [{ op: 'compress', level: 'max' }, { op: 'stripMetadata' }] };

  it('drops metadata removal that "compress as much as possible" did not ask for', () => {
    const out = dropUnasked(compressStrip, 'Comprime este PDF al máximo');
    expect(out.dropped).toEqual(['stripMetadata']);
    expect((out.recipe as any).steps).toEqual([{ op: 'compress', level: 'max' }]);
  });

  it('keeps it when the request or a reply mentions it, or when it is the whole recipe', () => {
    for (const text of ['Comprime al máximo y quita los metadatos', 'compress it and remove the author', 'reduce el tamaño\nsí, borra las propiedades']) {
      expect(dropUnasked(compressStrip, text).dropped).toEqual([]);
    }
    const only = { version: 1, steps: [{ op: 'stripMetadata' }] };
    expect(dropUnasked(only, 'déjalo limpio').recipe).toBe(only);
    expect(dropUnasked('nonsense', 'x').recipe).toBe('nonsense');
  });
});
