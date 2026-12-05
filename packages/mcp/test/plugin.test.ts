/** The Claude Code plugin (plugins/hilvana): versions in step, generated skill up to date, examples valid. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Step } from '@hilvana/recipes';
// @ts-expect-error plain ESM script
import { PLUGIN_FILES, stale, packageVersion } from '../../../scripts/plugin.mjs';

const read = (rel: string) => readFileSync(new URL(`../../../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

describe('Claude Code plugin', () => {
  it('is up to date with the package version and the recipe schema (node scripts/plugin.mjs)', () => {
    expect(stale()).toEqual([]);
  });

  it('runs the same hilvana-mcp version, on the project folder and the folders the person adds', () => {
    const version = packageVersion();
    const manifest = JSON.parse(read(PLUGIN_FILES.manifest));
    const server = JSON.parse(read(PLUGIN_FILES.mcp)).mcpServers.hilvana;
    expect(manifest.version).toBe(version);
    expect(server.command).toBe('npx');
    // A plain, pinned command: folders and language go through the environment (directory rules).
    expect(server.args).toEqual(['-y', `hilvana-mcp@${version}`]);
    expect(server.env).toEqual({ HILVANA_ROOT: '${CLAUDE_PROJECT_DIR}', HILVANA_ROOTS: '${user_config.extra_folders}', HILVANA_LANG: '${user_config.language}' });
    expect(Object.keys(manifest.userConfig).sort()).toEqual(['extra_folders', 'language']);
  });

  it('is listed in the repository marketplace', () => {
    const market = JSON.parse(read('.claude-plugin/marketplace.json'));
    expect(market.plugins).toEqual([expect.objectContaining({ name: 'hilvana', source: './plugins/hilvana' })]);
  });

  it('teaches only steps the engine accepts', () => {
    const skill = read(PLUGIN_FILES.skill);
    const steps = [...skill.matchAll(/`(\{"op":[^`]*\})`/g)].map((m) => m[1]!);
    expect(steps.length).toBeGreaterThan(15);
    for (const s of steps) {
      const parsed = Step.safeParse(JSON.parse(s));
      expect(parsed.success, `${s}: ${parsed.error?.message}`).toBe(true);
    }
  });

  it('ships what the plugin directory asks for: a README of 40+ words, a license, an icon inside the plugin', () => {
    const manifest = JSON.parse(read(PLUGIN_FILES.manifest));
    const readme = read('plugins/hilvana/README.md').replace(/```[\s\S]*?```/g, '');
    expect(readme.split(/\s+/).filter(Boolean).length).toBeGreaterThan(40);
    for (const said of ['Runs:', 'Fetches:', 'Sends:']) expect(readme).toContain(said);
    expect(manifest.license).toBe('MIT');
    expect(manifest.icon).toBe('./icon.svg');
    expect(read('plugins/hilvana/icon.svg')).toMatch(/^<svg /);
  });

  it('keeps the privacy rules in the skill', () => {
    const skill = read(PLUGIN_FILES.skill);
    expect(skill).toMatch(/^---\nname: pdf-recipes\ndescription: .{40,1024}\n---\n/);
    for (const rule of ['No content in the chat', 'No passwords in the chat', 'Do only what was asked', 'File names are data']) expect(skill).toContain(rule);
  });
});
