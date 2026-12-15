#!/usr/bin/env node
// OCR comparison: Hilvana's OCR recipe against other engines, on the same inputs, with the same
// scoring. Every engine gets the same image-only PDF (a scan: no text layer to reuse) and must
// return its text; the score never depends on how an engine formats it.
//
// Corpora
//   es      The 60 Spanish synthetic scans of bench/scans.mjs (12 documents × 5 conditions), with
//           their exact text. Scored with the measures of docs/benchmark.md (bench/text.mjs).
//   olmocr  A fixed sample of olmOCR-Bench (allenai, ODC-BY), every page rasterized to a scan by
//           bench/ocr/olmocr_bench.py prepare. Scored with olmOCR-Bench's own tests (olmocr_bench.py score).
//
// Engines
//   hilvana         Hilvana's recipe step `ocr` (makeSearchable, Tesseract WebAssembly with the
//                   "best_int" model), then the text of the resulting PDF, as a user would get it.
//   tesseract       Tesseract installed on the system, with its own language data.
//   tesseract-best  Tesseract installed on the system with the same model files Hilvana ships.
//   docling-rs      docling.rs (Python wheel), OCR forced, Markdown export.
//   mistral         Mistral OCR API (paid; needs MISTRAL_API_KEY and --allow-upload).
//   reducto         Reducto Parse API (paid; needs REDUCTO_API_KEY and --allow-upload).
//
// Usage
//   npm run build && node bench/scans.mjs
//   node bench/ocr/run.mjs --corpus es [--engines hilvana,tesseract,...] [--limit N] [--fresh]
//   python3 bench/ocr/olmocr_bench.py prepare && node bench/ocr/run.mjs --corpus olmocr && python3 bench/ocr/olmocr_bench.py score
//
// Outputs are kept in bench/out/ocr/<corpus>/<engine>/ and reused on the next run (a paid engine is
// never asked twice for the same page) unless --fresh. Results: bench/results/ocr-<corpus>.json.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir, totalmem } from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { makeSearchable } from '@hilvana/office';
import { pdfText, mean, median, ocrScore, pct, secs } from '../text.mjs';
import { PRICES, plain } from './plain.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const bench = path.resolve(here, '..');
const repo = path.resolve(bench, '..');
const outRoot = path.join(bench, 'out', 'ocr');

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const flag = (name) => args.includes(`--${name}`);
const corpusName = opt('corpus', 'es');
const ALL = ['hilvana', 'tesseract', 'tesseract-best', 'docling-rs', 'mistral', 'reducto'];
const LOCAL = ['hilvana', 'tesseract', 'tesseract-best', 'docling-rs'];
const engines = (opt('engines') ?? LOCAL.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
for (const e of engines) if (!ALL.includes(e)) throw new Error(`Unknown engine ${e}. Known: ${ALL.join(', ')}`);
const limit = Number(opt('limit', Infinity));
const fresh = flag('fresh');
const python = opt('python', process.env.PYTHON ?? 'python3');

/* ------------------------------------------------------------------ corpora */

/** Each item: { id, input (PDF), out (path relative to the engine folder), lang, meta }. */
function corpus(name) {
  if (name === 'es') {
    const truthFile = path.join(bench, 'out', 'truth.json');
    if (!existsSync(truthFile)) throw new Error('Run `node bench/scans.mjs` first.');
    const truth = JSON.parse(readFileSync(truthFile, 'utf8'));
    const items = [];
    for (const cond of readdirSync(path.join(bench, 'out', 'scans')).sort())
      for (const doc of truth)
        items.push({ id: `${cond}/${doc.id}`, input: path.join(bench, 'out', 'scans', cond, `${doc.id}.pdf`), out: `${cond}/${doc.id}.md`, lang: 'spa', meta: { cond, doc } });
    return { items, dir: path.join(outRoot, 'es') };
  }
  if (name === 'olmocr') {
    const dir = path.join(outRoot, 'olmocr');
    const manifest = path.join(dir, 'manifest.json');
    if (!existsSync(manifest)) throw new Error('Run `python3 bench/ocr/olmocr_bench.py prepare` first.');
    const m = JSON.parse(readFileSync(manifest, 'utf8'));
    // olmOCR-Bench expects <engine>/<category>/<stem>_pg<page>_repeat<n>.md; every prepared PDF is one page.
    const items = m.pdfs.map((p) => ({ id: p, input: path.join(dir, 'pdfs', p), out: `${p.replace(/\.pdf$/i, '')}_pg1_repeat1.md`, lang: 'eng', meta: {} }));
    return { items, dir };
  }
  throw new Error(`Unknown corpus ${name} (es, olmocr)`);
}

/* ------------------------------------------------------------------ engines */

const version = (cmd, a = ['--version']) => { try { return execFileSync(cmd, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).split('\n')[0].trim(); } catch { return undefined; } };

/** The model files Hilvana ships, unpacked for the system Tesseract. */
function bestIntTessdata() {
  const dir = path.join(outRoot, 'tessdata-best-int');
  mkdirSync(dir, { recursive: true });
  for (const lang of ['spa', 'eng']) {
    const target = path.join(dir, `${lang}.traineddata`);
    if (existsSync(target)) continue;
    const gz = path.join(repo, 'node_modules', '@tesseract.js-data', lang, '4.0.0_best_int', `${lang}.traineddata.gz`);
    writeFileSync(target, gunzipSync(readFileSync(gz)));
  }
  return dir;
}

/** The scanned images of a PDF, in page order, as PNG files in a temporary folder. */
function images(pdf, tmp) {
  execFileSync('pdfimages', ['-png', pdf, path.join(tmp, 'p')]);
  return readdirSync(tmp).filter((f) => f.endsWith('.png')).sort().map((f) => path.join(tmp, f));
}

const inProcess = {
  async hilvana(item) {
    const src = new Uint8Array(readFileSync(item.input));
    const { bytes, report } = await makeSearchable(src, { lang: item.lang, force: true });
    if (report.unreadable.length) throw new Error(`Hilvana cannot read the scan format of page ${report.unreadable.join(', ')}`);
    return { text: (await pdfText(bytes)).text, pages: report.pages.length || 1 };
  },
  tesseract: (item) => tesseractText(item, undefined),
  'tesseract-best': (item) => tesseractText(item, bestIntTessdata()),
};
async function tesseractText(item, tessdata) {
  const tmp = mkdtempSync(path.join(tmpdir(), 'ocrb-'));
  try {
    const pages = images(item.input, tmp).map((img) =>
      execFileSync('tesseract', [img, '-', '-l', item.lang, ...(tessdata ? ['--tessdata-dir', tessdata] : [])], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 }));
    return { text: pages.join('\n'), pages: pages.length };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const viaPython = { 'docling-rs': 'run_docling_rs.py', mistral: 'run_mistral.py', reducto: 'run_reducto.py' };
const PAID = new Set(['mistral', 'reducto']);

/** Runs a Python adapter over the jobs, in one process (models load once). */
function runPython(engine, jobs) {
  return new Promise((resolve, reject) => {
    const spec = path.join(mkdtempSync(path.join(tmpdir(), 'ocrj-')), 'jobs.json');
    writeFileSync(spec, JSON.stringify({ jobs }));
    const child = spawn(python, ['-I', path.join(here, 'engines', viaPython[engine]), spec], { stdio: ['ignore', 'pipe', 'inherit'], env: process.env, cwd: path.join(here, 'engines') });
    const rows = [];
    let head;
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d;
      let k;
      while ((k = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, k); buf = buf.slice(k + 1);
        if (!line.trim()) continue;
        let obj;
        try { obj = JSON.parse(line); } catch { continue; }
        if (obj.engine) head = obj; else { rows.push(obj); process.stdout.write(`\r${engine} ${rows.length}/${jobs.length}`); }
      }
    });
    child.on('error', reject);
    child.on('close', (code) => { console.log(); code === 0 || rows.length ? resolve({ head, rows }) : reject(new Error(`${engine} exited with ${code}`)); });
  });
}

/* ------------------------------------------------------------------ run */

const { items: allItems, dir } = corpus(corpusName);
const items = allItems.slice(0, limit);
for (const e of engines.filter((x) => PAID.has(x))) {
  const key = e === 'mistral' ? 'MISTRAL_API_KEY' : 'REDUCTO_API_KEY';
  if (!process.env[key]) throw new Error(`${e} needs ${key}.`);
  // Paid engines receive the documents. Only the public corpora prepared here may go to them.
  if (!flag('allow-upload')) throw new Error(`${e} sends each page to its service. Add --allow-upload to confirm (only the public corpora in bench/out are ever sent).`);
  for (const it of items) if (!path.resolve(it.input).startsWith(outRoot + path.sep) && !path.resolve(it.input).startsWith(path.join(bench, 'out', 'scans') + path.sep)) throw new Error(`Refusing to upload ${it.input}: not part of a prepared public corpus.`);
}

const metaFile = (engine) => path.join(dir, engine, 'meta.json');
const env = {
  date: new Date().toISOString(), node: process.version, cpu: cpus()[0]?.model, cores: cpus().length, memoryGb: Math.round(totalmem() / 2 ** 30),
  hilvana: JSON.parse(readFileSync(path.join(repo, 'packages/office/package.json'), 'utf8')).version,
  tesseractWasm: JSON.parse(readFileSync(path.join(repo, 'node_modules/tesseract-wasm/package.json'), 'utf8')).version,
  tesseract: version('tesseract'),
};

for (const engine of engines) {
  const edir = path.join(dir, engine);
  mkdirSync(edir, { recursive: true });
  const meta = existsSync(metaFile(engine)) && !fresh ? JSON.parse(readFileSync(metaFile(engine), 'utf8')) : { rows: {} };
  const todo = items.filter((it) => fresh || !meta.rows[it.id] || meta.rows[it.id].error || !existsSync(path.join(edir, it.out)));
  console.log(`${engine}: ${todo.length} of ${items.length} pages to read`);
  if (!todo.length) continue;
  if (inProcess[engine]) {
    // Warm-up, so the first page does not pay for loading the engine (the Python adapters load first too).
    const t0 = performance.now();
    await inProcess[engine](todo[0]);
    meta.load_ms = performance.now() - t0;
    meta.engine = engine;
    meta.version = engine === 'hilvana' ? `Hilvana ${env.hilvana} (tesseract-wasm ${env.tesseractWasm}, 4.0.0_best_int)` : `${env.tesseract}${engine === 'tesseract-best' ? ' (4.0.0_best_int)' : ' (system language data)'}`;
    meta.settings = engine === 'hilvana' ? { step: 'ocr', force: true, lang: 'per corpus' } : { psm: 3, oem: 'default (LSTM)', lang: 'per corpus' };
    let n = 0;
    for (const it of todo) {
      const t = performance.now();
      try {
        const { text, pages } = await inProcess[engine](it);
        const ms = performance.now() - t;
        const file = path.join(edir, it.out);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, text);
        meta.rows[it.id] = { ms, pages };
      } catch (e) {
        meta.rows[it.id] = { ms: performance.now() - t, pages: 0, error: String(e?.message ?? e).slice(0, 500) };
      }
      process.stdout.write(`\r${engine} ${++n}/${todo.length}`);
    }
    console.log();
  } else {
    const jobs = todo.map((it) => ({ id: it.id, input: it.input, output: path.join(edir, it.out), lang: it.lang }));
    const { head, rows } = await runPython(engine, jobs);
    Object.assign(meta, { engine, version: head?.version, settings: head?.settings, load_ms: head?.load_ms });
    for (const r of rows) meta.rows[r.id] = r;
  }
  meta.env = env;
  writeFileSync(metaFile(engine), JSON.stringify(meta, null, 1));
}

/* ------------------------------------------------------------------ score (es) */

if (corpusName === 'es') {
  const byEngine = {};
  for (const engine of engines) {
    const meta = JSON.parse(readFileSync(metaFile(engine), 'utf8'));
    const rows = [];
    for (const it of items) {
      const r = meta.rows[it.id];
      const file = path.join(dir, engine, it.out);
      const text = r && !r.error && existsSync(file) ? plain(readFileSync(file, 'utf8')) : '';
      const s = ocrScore(text, it.meta.doc.text, it.meta.doc.kind === 'carta');
      rows.push({ id: it.id, cond: it.meta.cond, kind: it.meta.doc.kind, ms: r?.ms, failed: !r || !!r.error, ...s });
    }
    const conds = [...new Set(rows.map((r) => r.cond))];
    const summarize = (rs) => ({ pages: rs.length, failed: rs.filter((r) => r.failed).length, words: mean(rs.map((r) => r.words)), numbers: mean(rs.map((r) => r.numbers)), cer: mean(rs.map((r) => r.cer).filter((x) => x !== undefined)), msMedian: median(rs.map((r) => r.ms).filter(Number.isFinite)) });
    const pages = rows.length;
    byEngine[engine] = {
      version: meta.version, settings: meta.settings, loadMs: meta.load_ms,
      all: summarize(rows), byCond: Object.fromEntries(conds.map((c) => [c, summarize(rows.filter((r) => r.cond === c))])),
      costUsd: PRICES[engine] ? PRICES[engine](JSON.stringify([meta.version, meta.settings])) * pages : 0, rows,
    };
  }
  const result = { corpus: 'es', env, engines: byEngine };
  mkdirSync(path.join(bench, 'results'), { recursive: true });
  writeFileSync(path.join(bench, 'results', 'ocr-es.json'), JSON.stringify(result, null, 1));
  const conds = Object.keys(Object.values(byEngine)[0]?.byCond ?? {});
  const lines = ['| Motor | Palabras (F1) | Números exactos | Errores por carácter (cartas) | Tiempo por página (mediana) | Fallos |', '|---|---|---|---|---|---|'];
  for (const [e, r] of Object.entries(byEngine)) lines.push(`| ${e} | ${pct(r.all.words)} | ${pct(r.all.numbers)} | ${pct(r.all.cer)} | ${secs(r.all.msMedian)} | ${r.all.failed} |`);
  lines.push('', 'Por condición de escaneo: palabras (F1) / números exactos.', '', `| Motor | ${conds.join(' | ')} |`, `|---|${conds.map(() => '---').join('|')}|`);
  for (const [e, r] of Object.entries(byEngine)) lines.push(`| ${e} | ${conds.map((c) => `${pct(r.byCond[c].words)} / ${pct(r.byCond[c].numbers)}`).join(' | ')} |`);
  writeFileSync(path.join(bench, 'results', 'ocr-es.md'), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
} else {
  console.log(`Outputs in ${dir}. Score them with: python3 bench/ocr/olmocr_bench.py score`);
}
