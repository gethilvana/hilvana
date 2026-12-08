// Builds the Claude plugin with its MCP server inside, for Anthropic's plugin directory.
//
// The directory does not run packages fetched at install time (npx hilvana-mcp): every command a
// plugin starts must be a file inside the plugin. This bundles hilvana-mcp and everything it imports
// into one ES module (server/hilvana-mcp.mjs) and copies the files it reads at run time (pdf.js and
// JPEG WebAssembly, fonts, the OCR engine and its Spanish and English models) to server/assets.
// The plugin's .mcp.json then runs: node ${CLAUDE_PLUGIN_ROOT}/server/hilvana-mcp.mjs
//
// Usage (after npm run build):  node scripts/plugin-bundle.mjs [--out <folder>]
// Default output: dist-plugin/plugins/hilvana (the tree published to the `plugin` branch).
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { rolldown } from 'rolldown';

const root = fileURLToPath(new URL('..', import.meta.url));
const outArg = process.argv.indexOf('--out');
const out = path.resolve(outArg > 0 ? process.argv[outArg + 1] : path.join(root, 'dist-plugin', 'plugins', 'hilvana'));
const version = JSON.parse(readFileSync(path.join(root, 'packages/mcp/package.json'), 'utf8')).version;
const req = createRequire(path.join(root, 'packages/office/package.json'));
const pkgDir = (name) => path.dirname(req.resolve(`${name}/package.json`));

rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, 'server', 'assets'), { recursive: true });

// 1. The plugin's own files (manifest, skill, icon, README), with the bundled server in .mcp.json.
for (const f of ['.claude-plugin', 'skills', 'icon.svg', 'README.md']) cpSync(path.join(root, 'plugins/hilvana', f), path.join(out, f), { recursive: true });
writeFileSync(path.join(out, '.mcp.json'), JSON.stringify({
  mcpServers: {
    hilvana: {
      command: 'node',
      args: ['${CLAUDE_PLUGIN_ROOT}/server/hilvana-mcp.mjs'],
      // The plugin's options, under the names the directory expects; the project is the working directory.
      env: {
        CLAUDE_PLUGIN_OPTION_LANGUAGE: '${user_config.language}',
        CLAUDE_PLUGIN_OPTION_EXTRA_FOLDERS: '${user_config.extra_folders}',
      },
    },
  },
}, null, 2) + '\n');

// 2. The server and its libraries in one file. The banner tells the code where its files are, that it
//    runs as the plugin, and its version (there is no package.json beside it).
const banner = [
  '// Hilvana MCP server, bundled for the Claude plugin. Source: https://github.com/gethilvana/hilvana',
  `// Version ${version}. MIT license; bundled libraries are listed in THIRD_PARTY_NOTICES.txt.`,
  "import { fileURLToPath as __hilvanaPath } from 'node:url';",
  "process.env.HILVANA_ASSETS ||= fileURLToPath_dir(__hilvanaPath(import.meta.url));",
  `process.env.HILVANA_VERSION ||= ${JSON.stringify(version)};`,
  "process.env.HILVANA_PLUGIN ||= '1';",
  "function fileURLToPath_dir(file) { return file.slice(0, Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\\\'))) + '/assets'; }",
].join('\n');
const bundle = await rolldown({
  input: path.join(root, 'packages/mcp/dist/main.js'),
  platform: 'node',
  logLevel: 'warn',
});
await bundle.write({
  file: path.join(out, 'server', 'hilvana-mcp.mjs'),
  format: 'esm',
  banner,
  codeSplitting: false,
  minify: false,
});
await bundle.close();

// 3. Files read at run time.
const assets = path.join(out, 'server', 'assets');
const copy = (from, to) => { mkdirSync(path.dirname(to), { recursive: true }); cpSync(from, to, { recursive: true }); };
copy(path.join(pkgDir('pdfjs-dist'), 'wasm'), path.join(assets, 'pdfjs', 'wasm'));
copy(req.resolve('@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm'), path.join(assets, 'jsquash', 'mozjpeg_enc.wasm'));
const tess = path.dirname(req.resolve('tesseract-wasm'));
for (const f of ['tesseract-core.wasm', 'tesseract-core-fallback.wasm']) copy(path.join(tess, f), path.join(assets, 'tesseract', f));
for (const lang of ['eng', 'spa']) copy(path.join(pkgDir(`@tesseract.js-data/${lang}`), '4.0.0_best_int', `${lang}.traineddata.gz`), path.join(assets, 'tessdata', `${lang}.traineddata.gz`));
// Fonts: only the .woff files the engine reads (not .woff2), with each family's license.
for (const family of ['arimo', 'caladea', 'carlito', 'cousine', 'tinos', 'noto-sans-symbols-2']) {
  const dir = pkgDir(`@fontsource/${family}`);
  for (const f of readdirSync(path.join(dir, 'files')).filter((f) => f.endsWith('.woff'))) copy(path.join(dir, 'files', f), path.join(assets, 'fonts', family, f));
  copy(path.join(dir, 'LICENSE'), path.join(assets, 'fonts', family, 'LICENSE'));
}
for (const family of ['hilvana-math', 'hilvana-text']) {
  const dir = path.join(root, 'packages/office/fonts');
  for (const f of readdirSync(dir)) if (f.startsWith(family) || f.startsWith('OFL')) copy(path.join(dir, f), path.join(assets, 'fonts', family, f));
}

// 4. Licenses of everything bundled: the production dependencies of hilvana-mcp.
const tree = JSON.parse(execFileSync('npm', ['ls', '--omit=dev', '--all', '--json', '-w', 'hilvana-mcp'], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 }));
const seen = new Map();
(function walk(deps) {
  for (const [name, info] of Object.entries(deps ?? {})) {
    if (!seen.has(name) && !name.startsWith('@hilvana/') && name !== 'hilvana-mcp') {
      let dir;
      try { dir = pkgDir(name); } catch { try { dir = path.dirname(createRequire(path.join(root, 'packages/mcp/package.json')).resolve(`${name}/package.json`)); } catch { continue; } }
      const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
      const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
      seen.set(name, { version: pkg.version, license: typeof pkg.license === 'string' ? pkg.license : pkg.license?.type ?? 'see package', text: file ? readFileSync(path.join(dir, file), 'utf8').trim() : '' });
    }
    walk(info.dependencies);
  }
})(tree.dependencies?.['hilvana-mcp']?.dependencies ?? tree.dependencies);
const notices = [...seen].sort(([a], [b]) => a.localeCompare(b)).map(([name, p]) => `${'='.repeat(72)}\n${name} ${p.version} (${p.license})\n${'='.repeat(72)}\n\n${p.text}\n`).join('\n');
writeFileSync(path.join(out, 'server', 'THIRD_PARTY_NOTICES.txt'), `Hilvana MCP server ${version}: libraries bundled into hilvana-mcp.mjs.\nFonts carry their own licenses in assets/fonts/<family>/.\n\n${notices}`);
writeFileSync(path.join(out, 'server', 'LICENSE'), readFileSync(path.join(root, 'LICENSE'), 'utf8'));

const size = (p) => statSync(p).isDirectory() ? readdirSync(p).reduce((a, f) => a + size(path.join(p, f)), 0) : statSync(p).size;
console.log(`${out}: server ${(size(path.join(out, 'server', 'hilvana-mcp.mjs')) / 1e6).toFixed(1)} MB, assets ${(size(assets) / 1e6).toFixed(1)} MB, ${seen.size} bundled packages`);
if (!existsSync(path.join(out, 'server', 'hilvana-mcp.mjs'))) process.exit(1);
