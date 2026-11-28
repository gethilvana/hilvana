#!/usr/bin/env node
// Builds the Claude Desktop bundle (hilvana-mcp-<version>.mcpb) from this checkout: the packages are
// packed as npm would publish them, installed without dev dependencies, and zipped with the manifest.
// Run `npm run build` first. Prints the file's path and SHA-256 (the MCP registry entry needs it).
//   node scripts/build-mcpb.mjs [--out <folder>]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MCPB_CLI = '@anthropic-ai/mcpb@2.1.2';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outArg = process.argv.indexOf('--out');
const out = path.resolve(outArg > 0 ? process.argv[outArg + 1] : path.join(root, 'dist-mcpb'));
const mcp = path.join(root, 'packages/mcp');
const version = JSON.parse(readFileSync(path.join(mcp, 'package.json'), 'utf8')).version;
const manifest = JSON.parse(readFileSync(path.join(mcp, 'manifest.json'), 'utf8'));
if (manifest.version !== version) throw new Error(`manifest.json is ${manifest.version}, hilvana-mcp is ${version}`);
if (!existsSync(path.join(mcp, 'dist/main.js'))) throw new Error('Run `npm run build` first');

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'], shell: process.platform === 'win32' }).toString();

const work = mkdtempSync(path.join(tmpdir(), 'hilvana-mcpb-'));
try {
  // 1. The tarballs npm would publish, so the bundle holds exactly what users of npx get.
  const tarballs = path.join(work, 'tarballs');
  mkdirSync(tarballs);
  const packed = JSON.parse(run(npm, ['pack', '--json', '--pack-destination', tarballs, '-w', 'packages/core', '-w', 'packages/office', '-w', 'packages/recipes', '-w', 'packages/mcp'], root));
  const file = (name) => `file:${path.join(tarballs, packed.find((p) => p.name === name).filename)}`;

  // 2. Installed as a user would, without dev dependencies or install scripts. Optional dependencies are
  //    left out too: the only one is pdf.js's native canvas, which Hilvana does not use in Node, and a
  //    binary for the machine that builds the bundle would not run on the others.
  const stage = path.join(work, 'stage');
  const server = path.join(stage, 'server');
  mkdirSync(server, { recursive: true });
  writeFileSync(path.join(server, 'package.json'), JSON.stringify({
    private: true,
    dependencies: { 'hilvana-mcp': file('hilvana-mcp') },
    overrides: { '@hilvana/core': file('@hilvana/core'), '@hilvana/office': file('@hilvana/office'), '@hilvana/recipes': file('@hilvana/recipes') },
  }, null, 2));
  run(npm, ['install', '--omit=dev', '--omit=optional', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'], server);
  const native = findNative(server);
  if (native.length) throw new Error(`Native modules would tie the bundle to one platform: ${native.join(', ')}`);
  // The bundle installs from its own files: no lockfile or package.json pointing at this machine.
  rmSync(path.join(server, 'package.json'));
  rmSync(path.join(server, 'package-lock.json'), { force: true });

  for (const f of ['manifest.json', 'icon.png']) copyFileSync(path.join(mcp, f), path.join(stage, f));
  copyFileSync(path.join(root, 'LICENSE'), path.join(stage, 'LICENSE'));

  // 3. Validated and zipped by the official CLI.
  mkdirSync(out, { recursive: true });
  const bundle = path.join(out, `hilvana-mcp-${version}.mcpb`);
  rmSync(bundle, { force: true });
  run('npx', ['--yes', MCPB_CLI, 'validate', path.join(stage, 'manifest.json')], root);
  run('npx', ['--yes', MCPB_CLI, 'pack', stage, bundle], root);

  const sha256 = createHash('sha256').update(readFileSync(bundle)).digest('hex');
  const mb = (statSync(bundle).size / 1024 / 1024).toFixed(1);
  writeFileSync(path.join(out, `hilvana-mcp-${version}.mcpb.sha256`), `${sha256}  hilvana-mcp-${version}.mcpb\n`);
  process.stdout.write(JSON.stringify({ bundle, version, sha256, megabytes: Number(mb), modules: readdirSync(path.join(server, 'node_modules')).length }) + '\n');
} finally {
  rmSync(work, { recursive: true, force: true });
}

function findNative(dir, found = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) findNative(p, found);
    else if (e.name.endsWith('.node')) found.push(path.relative(dir, p));
  }
  return found;
}
