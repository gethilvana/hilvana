import { promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { HilvanaError, inspect, kdpCheck, pdfToExcel, pdfToWord } from '@hilvana/core';
import { convertWord, type WordEngine } from '@hilvana/office';
import { DESTRUCTIVE_OPS, RecipeError, Step, contentTokens, describeStep, kdpGoals, kindOf, plan, planBatch, recipeJsonSchema, run, runBatch, t, wordWarning, type InputFile, type Lang, type WordConverter } from '@hilvana/recipes';
import { FolderGuard } from './fsguard.js';
import { safeWrite } from './safewrite.js';
import type { RecipeShelf } from './recipes.js';

// Read from the package itself (dist/ sits next to package.json), so it never drifts from the release.
// The bundled server (the Claude plugin) has no package.json beside it: its build sets HILVANA_VERSION.
export const VERSION: string = process.env.HILVANA_VERSION || (createRequire(import.meta.url)('../package.json') as { version: string }).version;

const PRIVACY_NOTE =
  'All processing happens on this computer. Hilvana never uploads files and never returns page text or images, only structure (page count, sizes, metadata presence).';

const fileRef = z.object({
  path: z.string().describe('Path to the file, inside an allowed folder. Relative paths start at the first allowed folder.'),
  name: z.string().optional().describe('Name the recipe uses for this file. Defaults to the file name.'),
});

const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] });
const fail = (message: string) => ({ isError: true, content: [{ type: 'text' as const, text: message }] });

/**
 * Passwords never travel through this server: they would pass through the AI model's provider.
 * When a file needs one, tell the agent how the person can open it themselves.
 */
const PASSWORD_HINT = {
  es: 'El archivo necesita contraseña. No la pidas por el chat: la persona puede quitarla en https://pdf.jorgegrajales.dev (herramienta "Quitar contraseña") o con `npx hilvana unlock <archivo.pdf> --password …`, guardar la copia sin protección en la carpeta autorizada y volver a intentarlo.',
  en: 'The file needs a password. Do not ask for it in the chat: the person can remove it at https://pdf.jorgegrajales.dev ("Remove password" tool) or with `npx hilvana unlock <file.pdf> --password …`, save the unprotected copy in the allowed folder, and try again.',
};
/**
 * Signing with a certificate and protecting with a password need a secret, which would pass through
 * the AI model here. Those recipes are refused with a pointer to where the person can do it.
 * Restriction-only protection carries no secret and is allowed.
 */
const SECRET_REFUSAL = {
  es: 'Esta receta necesita un secreto (la contraseña de un certificado o una contraseña nueva para el PDF), y aquí pasaría por el modelo de IA. No la pidas por el chat: la persona puede hacer ese paso en https://pdf.jorgegrajales.dev o con `npx hilvana certify` / `npx hilvana protect`, que la piden en su equipo. Puedes preparar el resto de la receta sin ese paso.',
  en: 'This recipe needs a secret (a certificate password, or a new password for the PDF), and here it would pass through the AI model. Do not ask for it in the chat: the person can do that step at https://pdf.jorgegrajales.dev or with `npx hilvana certify` / `npx hilvana protect`, which ask for it on their own machine. You can prepare the rest of the recipe without that step.',
};
function needsSecret(recipe: unknown): boolean {
  const steps = (recipe as { steps?: unknown })?.steps;
  if (!Array.isArray(steps)) return false;
  return steps.some((s: { op?: unknown; password?: unknown }) => s?.op === 'signDigital' || (s?.op === 'protect' && s.password !== undefined));
}
/**
 * "{title}" and "{field:…}" put document content in the output name, and the result's names come back
 * to the model here: refused, as page text is (pillar M3). The CLI and the web fill them on the device.
 */
const CONTENT_NAME_REFUSAL = {
  es: 'El nombre de salida usa {tokens}, que copian contenido del documento (el título o el valor de un campo) en el nombre del archivo, y aquí ese nombre volvería al modelo de IA. Usa {name}, {date}, {n}, {pages} o {part}. Para nombrar con el título o un campo, la persona puede correr la receta con `npx hilvana run` o en https://pdf.jorgegrajales.dev.',
  en: 'The output name uses {tokens}, which copy document content (the title or a field value) into the file name, and here that name would come back to the AI model. Use {name}, {date}, {n}, {pages} or {part}. To name files by title or by a field, the person can run the recipe with `npx hilvana run` or at https://pdf.jorgegrajales.dev.',
};
function contentInName(recipe: unknown): string[] {
  const name = (recipe as { output?: { filename?: unknown } })?.output?.filename;
  return typeof name === 'string' ? contentTokens(name) : [];
}
const refuseContentName = (l: Lang, tokens: string[]) => fail(JSON.stringify({ ok: false, issues: [{ code: 'CONTENT_IN_NAME', message: CONTENT_NAME_REFUSAL[l].replace('{tokens}', tokens.join(', ')) }] }, null, 2));
const refuseSecret = (l: Lang) => fail(JSON.stringify({ ok: false, issues: [{ code: 'SECRET_NOT_ALLOWED', message: SECRET_REFUSAL[l] }] }, null, 2));

const withPasswordHint = (issues: { code: string }[], l: Lang) =>
  issues.some((i) => i.code === 'PASSWORD_REQUIRED') ? { ok: false, issues, hint: PASSWORD_HINT[l] } : { ok: false, issues };

async function loadFiles(guard: FolderGuard, refs: { path: string; name?: string }[]) {
  const files: InputFile[] = [];
  const realPaths: string[] = [];
  for (const ref of refs) {
    const real = await guard.readable(ref.path);
    realPaths.push(real);
    files.push({ name: ref.name ?? path.basename(real), bytes: new Uint8Array(await fs.readFile(real)) });
  }
  const names = files.map((f) => f.name);
  const dup = names.find((n, i) => names.indexOf(n) !== i);
  if (dup) throw new Error(`Two inputs share the name "${dup}". Give them distinct names.`);
  return { files, realPaths };
}

const engineInput = z.enum(['auto', 'native', 'libreoffice']).optional()
  .describe('Word engine. native: built-in; libreoffice: local LibreOffice install; auto (default): built-in, falling back to LibreOffice if content had to be dropped. All local.');

function converter(engine: WordEngine | undefined): WordConverter {
  return (docx) => convertWord(docx, { engine: engine ?? 'auto' });
}

/** Every recipe step, from the schema itself, so the instructions never fall behind. */
const STEP_OPS: string[] = Step.options.map((o) => o.shape.op.value);

export function createServer(guard: FolderGuard, defaults: { lang?: Lang; engine?: WordEngine; recipes?: RecipeShelf } = {}): McpServer {
  const shelf = defaults.recipes;
  const server = new McpServer(
    { name: 'hilvana', version: VERSION },
    {
      instructions: [
        `Hilvana runs PDF workflows locally as recipes: a JSON list of steps (${STEP_OPS.join(', ')}) plus optional goals (maxBytes, pageCount, maxPages, noMetadata). The full schema is the hilvana://recipe-schema resource.`,
        'Many tasks are a recipe with one step, run with recipe_run: sanitize (remove scripts, attachments and external links) {"op":"sanitize"}; flatten forms and annotations {"op":"flatten"}; remove usage restrictions {"op":"unlock"}; repair a damaged PDF {"op":"repair"}; compress {"op":"compress"}; make a scan searchable {"op":"ocr"}; remove metadata {"op":"stripMetadata"}; crop blank borders {"op":"crop","auto":true}; straighten slanted scans {"op":"deskew"} (before ocr); number pages {"op":"numberPages"}. Use recipe_plan first to show the person what will happen.',
        'There is deliberately no tool that returns page text or images: the content would end up in the model\'s context, and Hilvana\'s promise is that the agent sees structure, never content. When the person wants to read, edit or copy the text, use pdf_to_word: it writes an editable .docx into their folder without the text passing through the chat. For tables and figures (statements, invoices, reports), use pdf_to_excel: it writes an .xlsx with the tables in cells and the figures as numbers, also without the content passing through the chat. To search or redact text, use a recipe (redact with terms or patterns), which matches on the device.',
        'Scanned PDFs have no text until OCR: {"op":"ocr"} (language "spa" default, or "eng") adds an invisible text layer on this machine, after which pdf text can be searched and redacted by terms. OCR can misread: mention it when figures matter.',
        'To redact for real use the redact step: {"op":"redact","terms":["123456789"],"patterns":["email","number"]} removes the text, image pixels and shapes under each match from the file (not just covers them) and checks the result; "areas" (page, x, y, width, height in points from the bottom-left) covers scanned parts. It is destructive: show the plan and get the user\'s agreement first.',
        'To remove blank pages (empty pages, or scans with only dust or the faint show-through of the back) use {"op":"removeBlank"}. It is destructive: recipe_plan with the file lists the pages it would remove (in warnings and blankPages); show them and get the user\'s agreement first. Pages whose scan cannot be read always stay.',
        'To make files smaller use the compress step: {"op":"compress"} with goals.maxBytes aims for that size automatically; levels are lossless, balanced (150 dpi images, default), strong (110 dpi) and max (72 dpi). Text is never rasterized.',
        'Word documents (.docx) are accepted anywhere a PDF is: they are converted locally first. Use word_to_pdf for a plain conversion, or include .docx files in a recipe (e.g. merge a .docx with PDFs).',
        'Recipes can end with protect (allowPrint/allowCopy/allowModify false restricts use). Password protection and signDigital (certificate signatures) need a secret and are refused here: never ask for passwords in the chat; point the person to https://pdf.jorgegrajales.dev or `npx hilvana protect` / `npx hilvana certify`.',
        'Amazon KDP print books: kdp_check reports what KDP would reject (trim size, page count, margins and gutter, unembedded fonts, images under 300 DPI, annotations, bookmarks, metadata). To fix it, run a recipe with {"op":"kdpPrepare","binding":"paperback","trim":"8.5x11"} (binding paperback or hardcover; bleed true when art reaches the page edge; padToMinimum to add blank pages up to KDP\'s minimum). It is destructive (it scales content into the margins and removes bookmarks and metadata): show the plan and get the user\'s agreement first. The result is checked against KDP automatically.',
        'To remove usage restrictions from one PDF and change nothing else, use {"op":"unlock"} as the only step. Files that need a password to open cannot be unlocked here (see below).',
        'When a PDF is reported as damaged or not valid (INVALID_PDF), or pdf_inspect says pages could not be read, start the recipe with {"op":"repair"}: it rebuilds a broken cross-reference table, recovers what is left of a file cut short and rebuilds a broken page tree, locally. The run says which pages were recovered, left blank or lost: tell the person. Later steps work on the clean copy. If not a single page can be recovered it fails with UNREPAIRABLE.',
        ...(shelf ? [`The person keeps saved recipes in ${shelf.folder}: call recipe_list to see them, and pass saved="<id>" to recipe_plan and recipe_run instead of writing the recipe again. Prefer a saved recipe when one fits the request.`] : []),
        `Workflow: 1) pdf_list or pdf_inspect to learn page counts; 2) recipe_plan to validate and show the user the steps; 3) recipe_run. Destructive steps (${[...DESTRUCTIVE_OPS].join(', ')}, and fillForm with flatten) need confirm=true, and you should only set it after the user agrees.`,
        'Inputs are never modified; results are written to a new file. ' + PRIVACY_NOTE,
        `Allowed folders: ${guard.roots.join(', ')}`,
      ].join('\n'),
    },
  );

  server.registerResource(
    'recipe-schema',
    'hilvana://recipe-schema',
    { title: 'Hilvana recipe JSON Schema', description: 'The schema every recipe must follow (version 1).', mimeType: 'application/schema+json' },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'application/schema+json', text: JSON.stringify(recipeJsonSchema(), null, 2) }] }),
  );

  if (shelf) {
    server.registerResource(
      'saved-recipe',
      new ResourceTemplate('hilvana://recipes/{id}', {
        list: async () => ({
          resources: (await shelf.list()).filter((r) => r.recipe).map((r) => ({
            uri: `hilvana://recipes/${encodeURIComponent(r.id)}`,
            name: r.id,
            title: r.name,
            ...(r.description ? { description: r.description } : {}),
            mimeType: 'application/json',
          })),
        }),
      }),
      { title: 'Saved recipe', description: `A recipe the person saved in ${shelf.folder}. Passwords are never shown.`, mimeType: 'application/json' },
      async (uri, { id }) => {
        const saved = await shelf.get(decodeURIComponent(String(id)));
        if (!saved?.recipe) throw new Error(`No saved recipe "${String(id)}" in ${shelf.folder}.`);
        return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(saved.recipe, null, 2) }] };
      },
    );

    server.registerTool(
      'recipe_list',
      {
        title: 'List saved recipes',
        description: 'Lists the recipes the person saved (exported from the web app or written by hand), with their steps in plain language. Use one with saved="<id>" in recipe_plan and recipe_run. Reads recipe files only, never documents.',
        inputSchema: { lang: z.enum(['es', 'en']).optional().describe('Language for the step descriptions.') },
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      async ({ lang }) => {
        const l = lang ?? defaults.lang ?? 'es';
        try {
          const list = await shelf.list();
          return text({
            folder: shelf.folder,
            recipes: list.map((r) => r.recipe
              ? { id: r.id, name: r.name, ...(r.description ? { description: r.description } : {}), steps: r.recipe.steps.map((st) => describeStep(st, l)), needsSecret: needsSecret(r.recipe) }
              : { id: r.id, invalid: r.problem }),
          });
        } catch (err) {
          return fail(String((err as Error).message));
        }
      },
    );
  }

  server.registerTool(
    'pdf_list',
    {
      title: 'List PDFs and images',
      description: 'Lists PDF, Word (.docx) and image files (PNG/JPEG) in an allowed folder, with page counts for PDFs. Does not read content.',
      inputSchema: { folder: z.string().optional().describe('Folder to list. Defaults to the first allowed folder.') },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ folder }) => {
      try {
        const dir = await guard.folder(folder ?? guard.roots[0]!);
        const entries = await fs.readdir(dir, { withFileTypes: true });
        const rows: unknown[] = [];
        // Regular files only: symlinks are skipped so listing can never read outside the allowed folders.
        for (const e of entries.filter((x) => x.isFile()).sort((a, b) => a.name.localeCompare(b.name))) {
          if (!/\.(pdf|docx|png|jpe?g)$/i.test(e.name) || e.name.startsWith('~$')) continue;
          const full = path.join(dir, e.name);
          const bytes = new Uint8Array(await fs.readFile(full));
          const kind = kindOf(bytes);
          let pages: number | undefined;
          if (kind === 'pdf') pages = await inspect(bytes).then((i) => i.pageCount, () => undefined);
          rows.push({ name: e.name, path: full, kind, bytes: bytes.byteLength, pages });
        }
        return text({ folder: dir, files: rows });
      } catch (err) {
        return fail(String((err as Error).message));
      }
    },
  );

  server.registerTool(
    'pdf_inspect',
    {
      title: 'Inspect a PDF',
      description: 'Describes what a document is, for any PDF or Word file and any task; it does not judge it against a standard. Returns structure only: page count, page sizes and rotation, encryption, which metadata fields are set (names only, never their values), signatures, file size, and form fields when there is a form (name, type, pages, options, required, read-only, whether it already has a value; never the values). It also counts active content (active: scripts, embedded files, external links; never their code, names or addresses), which a sanitize step removes. Never returns text or images. Use form.fields to build a fillForm step. To check a book interior for Amazon KDP, use kdp_check instead.',
      inputSchema: { path: z.string() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ path: p }) => {
      try {
        const real = await guard.readable(p);
        // Metadata values (a title, an author's name) can be as confidential as the text: only say which are set.
        const { metadata, ...info } = await inspect(new Uint8Array(await fs.readFile(real)));
        return text({ path: real, ...info, metadataFields: Object.keys(metadata) });
      } catch (err) {
        if (err instanceof HilvanaError) {
          const l = defaults.lang ?? 'es';
          return fail(JSON.stringify({ code: err.code, message: t(l, err.code, err.details), ...(err.code === 'PASSWORD_REQUIRED' ? { hint: PASSWORD_HINT[l] } : {}) }, null, 2));
        }
        return fail(String((err as Error).message));
      }
    },
  );

  server.registerTool(
    'kdp_check',
    {
      title: 'Check a PDF for Amazon KDP',
      description: 'Only for a book interior that will be printed through Amazon KDP: answers whether KDP will accept it for a given trim size and binding, and what to fix. For anything else about a PDF (pages, protection, forms, signatures), use pdf_inspect. Checks against KDP requirements for a paperback or hardcover: page size (trim plus bleed), page count, margins and gutter by page count, embedded fonts, image resolution (300 DPI), transparency, annotations, bookmarks, metadata. Returns the findings by page; never page text or images. Read only: fix what it finds with a recipe that has a kdpPrepare step.',
      inputSchema: {
        path: z.string().describe('The PDF, inside an allowed folder.'),
        binding: z.enum(['paperback', 'hardcover']),
        trim: z.string().describe('Trim size in inches, e.g. "8.5x11" or "6x9".'),
        bleed: z.boolean().optional().describe('True when art reaches the page edge.'),
        ink: z.enum(['black-white', 'black-cream', 'black-groundwood', 'standard-color', 'premium-color']).optional(),
        lang: z.enum(['es', 'en']).optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ path: p, binding, trim, bleed, ink, lang }) => {
      const l = lang ?? defaults.lang ?? 'es';
      try {
        const real = await guard.readable(p);
        const spec = { binding, trim, ...(bleed ? { bleed } : {}), ...(ink ? { ink } : {}) };
        const report = await kdpCheck(new Uint8Array(await fs.readFile(real)), spec);
        return text({ path: real, ...report, summary: kdpGoals(report, spec, l).map((g) => g.message) });
      } catch (err) {
        if (err instanceof HilvanaError) {
          return fail(JSON.stringify({ code: err.code, message: t(l, err.code, err.details), ...(err.code === 'PASSWORD_REQUIRED' ? { hint: PASSWORD_HINT[l] } : {}) }, null, 2));
        }
        return fail(String((err as Error).message));
      }
    },
  );

  const recipeInput = z.record(z.string(), z.unknown()).optional().describe('A Hilvana recipe object (see resource hilvana://recipe-schema). Example: {"version":1,"steps":[{"op":"merge"},{"op":"sign","image":"firma.png"}],"goals":{"maxBytes":2000000}}');
  const langInput = z.enum(['es', 'en']).optional().describe('Language for the step descriptions and messages.');
  const savedInput = z.string().optional().describe(shelf ? 'Id of a saved recipe (see recipe_list), instead of recipe.' : 'Not available: no saved recipes folder is configured.');
  /** The recipe given inline, or the saved one named by `saved`. Exactly one of them. */
  async function chosenRecipe(recipe: Record<string, unknown> | undefined, saved: string | undefined): Promise<unknown> {
    if (!!recipe === !!saved) throw new Error('Give either recipe or saved (one of the two).');
    if (recipe) return recipe;
    if (!shelf) throw new Error('No saved recipes folder is configured. Start hilvana-mcp with --recipes <folder>.');
    const found = await shelf.get(saved!);
    if (!found) throw new Error(`No saved recipe "${saved}" in ${shelf.folder}. Call recipe_list to see them.`);
    if (!found.recipe) throw new Error(`The saved recipe "${saved}" is not valid: ${found.problem}`);
    return found.recipe;
  }
  const eachInput = z.boolean().optional().describe('Apply the recipe to each PDF/Word input separately (a batch). Other inputs, like a signature image, are shared. The recipe must not name documents. Results go to the output folder.');

  server.registerTool(
    'recipe_plan',
    {
      title: 'Validate and explain a recipe',
      description: 'Checks a recipe against the actual files without changing anything: schema, file names, page ranges after each step, and which steps are destructive. Returns the steps in plain language to show the user before running.',
      inputSchema: { recipe: recipeInput, saved: savedInput, files: z.array(fileRef).min(1), lang: langInput, engine: engineInput, each: eachInput },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ recipe: inline, saved, files: refs, lang, engine, each }) => {
      try {
        const l = lang ?? defaults.lang ?? 'es';
        const recipe = await chosenRecipe(inline, saved);
        if (needsSecret(recipe)) return refuseSecret(l);
        if (contentInName(recipe).length) return refuseContentName(l, contentInName(recipe));
        const { files } = await loadFiles(guard, refs);
        if (each) {
          const b = await planBatch(recipe, files, { lang: l, word: converter(engine ?? defaults.engine) });
          return text({ ok: b.ok, issues: b.issues, documents: b.items.map((i) => i.input), steps: b.steps, goals: b.goals, destructiveSteps: b.destructiveSteps, outputCount: b.outputCount, warnings: b.warnings });
        }
        const p = await plan(recipe, files, { lang: l, word: converter(engine ?? defaults.engine) });
        const { recipe: _ignored, ...rest } = p;
        return text(p.issues.some((i) => i.code === 'PASSWORD_REQUIRED') ? { ...rest, hint: PASSWORD_HINT[l] } : rest);
      } catch (err) {
        return fail(String((err as Error).message));
      }
    },
  );

  server.registerTool(
    'recipe_run',
    {
      title: 'Run a recipe',
      description:
        'Runs a recipe locally and writes the result to a NEW file (or, when the recipe ends with split, one new file per part in the output folder), then verifies the goals. Single operations are one-step recipes, e.g. {"version":1,"steps":[{"op":"sanitize"}]} removes scripts, attachments and external links; {"op":"flatten"}, {"op":"unlock"}, {"op":"repair"}, {"op":"compress"} and {"op":"ocr"} work the same way. Inputs are never modified. If the recipe has destructive steps it returns the plan and asks for confirmation instead of running; set confirm=true only after the user agreed.',
      inputSchema: {
        recipe: recipeInput,
        saved: savedInput,
        files: z.array(fileRef).min(1),
        output: z.string().describe('Path of the new PDF, inside an allowed folder. Must not be an input. When the recipe ends with a split step, or with each=true, an existing folder for the results instead.'),
        confirm: z.boolean().optional().describe('Required when the recipe has destructive steps, after the user agreed.'),
        each: eachInput,
        overwrite: z.boolean().optional().describe('Replace the output if it already exists (never an input).'),
        lang: langInput,
        engine: engineInput,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ recipe: inline, saved, files: refs, output, confirm, overwrite, lang, engine, each }) => {
      const l = lang ?? defaults.lang ?? 'es';
      const word = converter(engine ?? defaults.engine);
      try {
        const recipe = await chosenRecipe(inline, saved);
        if (needsSecret(recipe)) return refuseSecret(l);
        if (contentInName(recipe).length) return refuseContentName(l, contentInName(recipe));
        const { files, realPaths } = await loadFiles(guard, refs);
        if (each) {
          const b = await planBatch(recipe, files, { lang: l, word });
          if (!b.items.length || b.issues.some((i) => i.code === 'SCHEMA')) return fail(JSON.stringify({ ok: false, issues: b.issues }, null, 2));
          const folder = await guard.folder(output);
          if (b.destructiveSteps.length > 0 && !confirm) {
            return text({ ran: false, needsConfirmation: true, message: l === 'es'
              ? 'La receta elimina contenido o información. Muéstrale estos pasos al usuario y vuelve a llamar con confirm=true si está de acuerdo.'
              : 'This recipe removes content or information. Show these steps to the user and call again with confirm=true if they agree.', steps: b.steps, destructiveSteps: b.destructiveSteps });
          }
          const res = await runBatch(recipe, files, { lang: l, confirmed: true, word });
          const targets = await Promise.all(res.outputs.map((o) => guard.writable(path.join(folder, o.filename), { inputs: realPaths, overwrite })));
          for (const [i, t] of targets.entries()) await safeWrite(t, res.outputs[i]!.bytes, { inputs: realPaths, overwrite });
          return text({
            ran: true,
            output: folder,
            succeeded: res.succeeded,
            failed: res.failed,
            documents: res.items.map((it) => ({ input: it.input, ok: it.ok, outputs: it.result?.outputs.map((o) => o.filename), issues: it.issues?.map((x) => x.message), goalsMet: it.result?.allGoalsMet })),
            outputs: res.outputs.map((o, i) => ({ path: targets[i], pageCount: o.pageCount, bytes: o.byteLength })),
            steps: b.steps,
          });
        }
        const p = await plan(recipe, files, { lang: l, word });
        if (!p.ok) return fail(JSON.stringify(withPasswordHint(p.issues, l), null, 2));
        const splits = p.recipe?.steps.at(-1)?.op === 'split';
        const folder = splits ? await guard.folder(output) : undefined;
        const target = splits ? undefined : await guard.writable(output, { inputs: realPaths, overwrite });
        if (p.destructiveSteps.length > 0 && !confirm) {
          return text({
            ran: false,
            needsConfirmation: true,
            message: l === 'es'
              ? 'La receta elimina contenido o información. Muéstrale estos pasos al usuario y vuelve a llamar con confirm=true si está de acuerdo.'
              : 'This recipe removes content or information. Show these steps to the user and call again with confirm=true if they agree.',
            steps: p.steps,
            destructiveSteps: p.destructiveSteps,
          });
        }
        const res = await run(recipe, files, { lang: l, confirmed: true, word });
        // Nothing to flatten or clean: no copy, since a copy would only lose a signature.
        if (res.unchanged) return text({ ran: true, unchanged: true, output: null, steps: res.steps, warnings: res.warnings, notes: [...res.notes, t(l, 'note.unchanged')] });
        // Check every destination before writing any, so a refused name never leaves half the parts behind.
        const targets = folder
          ? await Promise.all(res.outputs.map((o) => guard.writable(path.join(folder, o.filename), { inputs: realPaths, overwrite })))
          : [target!];
        for (const [i, t] of targets.entries()) await safeWrite(t, res.outputs[i]!.bytes, { inputs: realPaths, overwrite });
        return text({
          ran: true,
          output: folder ?? target,
          outputs: res.outputs.map((o, i) => ({ path: targets[i], pageCount: o.pageCount, bytes: o.byteLength })),
          pageCount: res.pageCount,
          bytes: res.byteLength,
          allGoalsMet: res.allGoalsMet,
          // A compress step's size target missed: the file is written, but it is not under the size asked for.
          targetMissed: res.targetMissed,
          // A compress step made the file less than 5 % smaller: say so, do not report it as a compression success.
          barelyReduced: res.barelyReduced,
          goals: res.goals.map((g) => g.message),
          steps: res.steps,
          warnings: res.warnings,
          notes: res.notes,
        });
      } catch (err) {
        if (err instanceof RecipeError) return fail(JSON.stringify({ ok: false, issues: err.issues }, null, 2));
        return fail(String((err as Error).message));
      }
    },
  );

  server.registerTool(
    'word_to_pdf',
    {
      title: 'Convert Word to PDF',
      description: 'Converts a Word document (.docx) to a NEW PDF on this computer, with real, selectable text. Returns the page count and any simplifications made (e.g. text boxes moved after their paragraph). Never uploads the file.',
      inputSchema: {
        path: z.string().describe('The .docx file, inside an allowed folder.'),
        output: z.string().optional().describe('Path of the new PDF. Defaults to the same name with .pdf.'),
        engine: engineInput,
        overwrite: z.boolean().optional(),
        lang: langInput,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ path: p, output, engine, overwrite, lang }) => {
      const l = lang ?? defaults.lang ?? 'es';
      try {
        const input = await guard.readable(p);
        const bytes = new Uint8Array(await fs.readFile(input));
        if (kindOf(bytes) !== 'word') return fail(t(l, 'NOT_DOCX', { name: path.basename(input) }));
        const target = await guard.writable(output ?? input.replace(/\.docx$/i, '.pdf'), { inputs: [input], overwrite });
        const res = await converter(engine ?? defaults.engine)(bytes);
        await safeWrite(target, res.pdf, { inputs: [input], overwrite });
        return text({
          output: target,
          pageCount: res.pageCount,
          bytes: res.pdf.byteLength,
          engine: res.engine,
          warnings: res.warnings.map((w) => wordWarning(l, w, res.missingChars, res.missing)),
        });
      } catch (err) {
        const e = err as { name?: string; code?: string; message: string };
        if (e.name === 'DocxError' && e.code) return fail(t(l, e.code, { name: path.basename(p) }));
        if (e.message.startsWith('LIBREOFFICE_NOT_FOUND')) return fail(l === 'es' ? 'LibreOffice no está instalado en este equipo. Usa engine "native".' : 'LibreOffice is not installed on this computer. Use engine "native".');
        return fail(e.message);
      }
    },
  );

  server.registerTool(
    'pdf_to_word',
    {
      title: 'Convert PDF to Word',
      description: 'Converts a PDF to a NEW editable Word document (.docx) on this computer: paragraphs, headings, lists, tables and pictures. Returns counts only, never the text. Scanned pages without text come out as pictures (run a recipe with the ocr step first). Never uploads the file.',
      inputSchema: {
        path: z.string().describe('The PDF, inside an allowed folder.'),
        output: z.string().optional().describe('Path of the new .docx. Defaults to the same name with .docx.'),
        pages: z.string().optional().describe('Pages to convert, e.g. "1-3,7" or "all" (default).'),
        overwrite: z.boolean().optional(),
        lang: langInput,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ path: p, output, pages, overwrite, lang }) => {
      const l = lang ?? defaults.lang ?? 'es';
      try {
        const input = await guard.readable(p);
        const bytes = new Uint8Array(await fs.readFile(input));
        if (kindOf(bytes) !== 'pdf') return fail(t(l, 'INVALID_PDF', { name: path.basename(input) }));
        const target = await guard.writable(output ?? input.replace(/\.pdf$/i, '') + '.docx', { inputs: [input], overwrite, extension: '.docx' });
        const { bytes: docx, report } = await pdfToWord(bytes, { pages, title: path.parse(input).name });
        await safeWrite(target, docx, { inputs: [input], overwrite });
        return text({
          output: target,
          bytes: docx.byteLength,
          ...report,
          notes: [
            ...(report.scannedPages.length ? [t(l, 'note.toWordScanned', { pages: report.scannedPages.join(', ') })] : []),
            ...(report.unreadablePages.length ? [t(l, 'note.toWordUnreadable', { pages: report.unreadablePages.join(', ') })] : []),
          ],
        });
      } catch (err) {
        if (err instanceof HilvanaError) return fail(JSON.stringify({ code: err.code, message: t(l, err.code, err.details), ...(err.code === 'PASSWORD_REQUIRED' ? { hint: PASSWORD_HINT[l] } : {}) }, null, 2));
        return fail(String((err as Error).message));
      }
    },
  );

  server.registerTool(
    'pdf_to_excel',
    {
      title: 'Convert PDF to Excel',
      description: 'Converts the tables of a PDF to a NEW Excel workbook (.xlsx) on this computer: cells, merged cells, and figures as numbers with the decimal mark the document uses. Tables with rules and tables set in columns without rules both count; text outside tables comes along one row per line unless tablesOnly. Returns counts only, never the content. Scanned pages without text are left out (run a recipe with the ocr step first). Never uploads the file.',
      inputSchema: {
        path: z.string().describe('The PDF, inside an allowed folder.'),
        output: z.string().optional().describe('Path of the new .xlsx. Defaults to the same name with .xlsx.'),
        pages: z.string().optional().describe('Pages to convert, e.g. "1-3,7" or "all" (default).'),
        sheets: z.enum(['page', 'single']).optional().describe('"page" (default): one sheet per page. "single": everything on one sheet, without the header a table repeats on each page.'),
        tablesOnly: z.boolean().optional().describe('Leave out the text outside tables.'),
        decimal: z.enum(['auto', 'comma', 'dot']).optional().describe('Decimal mark of the figures: "comma" as in 1.234,56, "dot" as in 1,234.56, or "auto" (default) to work it out from the document.'),
        overwrite: z.boolean().optional(),
        lang: langInput,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ path: p, output, pages, sheets, tablesOnly, decimal, overwrite, lang }) => {
      const l = lang ?? defaults.lang ?? 'es';
      try {
        const input = await guard.readable(p);
        const bytes = new Uint8Array(await fs.readFile(input));
        if (kindOf(bytes) !== 'pdf') return fail(t(l, 'INVALID_PDF', { name: path.basename(input) }));
        const target = await guard.writable(output ?? input.replace(/\.pdf$/i, '') + '.xlsx', { inputs: [input], overwrite, extension: '.xlsx' });
        const mark = decimal === 'comma' ? ',' : decimal === 'dot' ? '.' : 'auto';
        const { bytes: xlsx, report } = await pdfToExcel(bytes, { pages, sheets, text: !tablesOnly, decimal: mark, lang: l, title: path.parse(input).name });
        await safeWrite(target, xlsx, { inputs: [input], overwrite });
        return text({
          output: target,
          bytes: xlsx.byteLength,
          ...report,
          notes: [
            ...(!report.tables && report.rows ? [t(l, 'note.toExcelNoTables')] : []),
            ...(report.repeatedHeaders ? [t(l, 'note.toExcelHeaders', { count: report.repeatedHeaders })] : []),
            ...(report.scannedPages.length ? [t(l, 'note.toExcelScanned', { pages: report.scannedPages.join(', ') })] : []),
            ...(report.unreadablePages.length ? [t(l, 'note.toExcelUnreadable', { pages: report.unreadablePages.join(', ') })] : []),
          ],
        });
      } catch (err) {
        if (err instanceof HilvanaError) return fail(JSON.stringify({ code: err.code, message: t(l, err.code, err.details), ...(err.code === 'PASSWORD_REQUIRED' ? { hint: PASSWORD_HINT[l] } : {}) }, null, 2));
        return fail(String((err as Error).message));
      }
    },
  );

  return server;
}
