// Keeps the Claude Code plugin (plugins/hilvana) in step with the code:
// - the plugin version and the pinned hilvana-mcp / hilvana versions follow packages/mcp/package.json;
// - the generated part of the skill (step list, destructive steps) comes from the recipe schema.
//
// Usage (after npm run build):
//   node scripts/plugin.mjs           write the generated parts
//   node scripts/plugin.mjs --check   exit 1 if anything is out of date (CI and the release checklist)
// The same function is checked by packages/mcp/test/plugin.test.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Step, DESTRUCTIVE_OPS, SECRET_OPS } from '@hilvana/recipes';

const root = fileURLToPath(new URL('..', import.meta.url));
const at = (rel) => `${root}${rel}`;
/** Line endings as committed: a Windows checkout may turn them into CRLF. */
const load = (rel) => readFileSync(at(rel), 'utf8').replace(/\r\n/g, '\n');

export const PLUGIN_FILES = {
  manifest: 'plugins/hilvana/.claude-plugin/plugin.json',
  mcp: 'plugins/hilvana/.mcp.json',
  skill: 'plugins/hilvana/skills/pdf-recipes/SKILL.md',
};

const START = '<!-- generated:start (node scripts/plugin.mjs) -->';
const END = '<!-- generated:end -->';

/** The skill's generated block: every step, from the schema, and which ones need the person's agreement. */
export function generatedBlock(version) {
  const ops = Step.options.map((o) => o.shape.op.value);
  const destructive = ops.filter((op) => DESTRUCTIVE_OPS.has(op));
  const secret = ops.filter((op) => SECRET_OPS.has(op));
  return [
    START,
    `Hilvana ${version}. Recipe steps (the full schema is the \`hilvana://recipe-schema\` resource, or \`npx -y hilvana@${version} schema\`):`,
    '',
    ops.map((op) => `\`${op}\``).join(', '),
    '',
    `**Destructive** (show the plan and wait for a clear yes, then pass \`confirm: true\` / \`--yes\`): ${destructive.map((op) => `\`${op}\``).join(', ')}, and \`fillForm\` with \`flatten\`.`,
    '',
    `**Need a secret, so never through the chat:** ${secret.map((op) => `\`${op}\``).join(', ')}, and \`protect\` with a password. Point the person to the web app or to the CLI in their own terminal.`,
    END,
  ].join('\n');
}

/** What each plugin file should contain for this version. */
export function expected(version) {
  const manifest = JSON.parse(load(PLUGIN_FILES.manifest));
  const mcp = JSON.parse(load(PLUGIN_FILES.mcp));
  const skill = load(PLUGIN_FILES.skill);
  manifest.version = version;
  const server = mcp.mcpServers.hilvana;
  server.args = server.args.map((a) => (a.startsWith('hilvana-mcp@') ? `hilvana-mcp@${version}` : a));
  const i = skill.indexOf(START), j = skill.indexOf(END);
  if (i < 0 || j < i) throw new Error(`${PLUGIN_FILES.skill}: generated markers missing`);
  const body = skill.slice(0, i) + generatedBlock(version) + skill.slice(j + END.length);
  // Every CLI example in the skill uses the same pinned version.
  const pinned = body.replace(/npx -y hilvana@[0-9][^\s`]*/g, `npx -y hilvana@${version}`);
  return {
    [PLUGIN_FILES.manifest]: JSON.stringify(manifest, null, 2) + '\n',
    [PLUGIN_FILES.mcp]: JSON.stringify(mcp, null, 2) + '\n',
    [PLUGIN_FILES.skill]: pinned,
  };
}

export const packageVersion = () => JSON.parse(readFileSync(at('packages/mcp/package.json'), 'utf8')).version;

/** Files whose content differs from what this version needs. */
export function stale(version = packageVersion()) {
  return Object.entries(expected(version)).filter(([file, text]) => load(file) !== text).map(([file]) => file);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const version = packageVersion();
  if (process.argv.includes('--check')) {
    const bad = stale(version);
    if (bad.length) {
      console.error(`Out of date for ${version}: ${bad.join(', ')}. Run: node scripts/plugin.mjs`);
      process.exit(1);
    }
    console.log(`Plugin files match ${version}.`);
  } else {
    for (const [file, text] of Object.entries(expected(version))) writeFileSync(at(file), text);
    console.log(`Plugin files written for ${version}.`);
  }
}
