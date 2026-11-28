/** The MCP registry entry (server.json) and the Claude Desktop bundle manifest stay in step with the package. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (rel: string) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
const pkg = read('../package.json');
const server = read('../../../server.json');
const manifest = read('../manifest.json');
const source = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');
const tools = [...source.matchAll(/registerTool\(\s*'([a-z_]+)'/g)].map((m) => m[1]).sort();

describe('distribution metadata', () => {
  it('names the server the same in npm and in the registry (the registry checks mcpName)', () => {
    expect(pkg.mcpName).toBe('io.github.gethilvana/hilvana');
    expect(server.name).toBe(pkg.mcpName);
    expect(server.packages.find((p: { registryType: string }) => p.registryType === 'npm').identifier).toBe(pkg.name);
  });

  it('carries the package version everywhere it appears', () => {
    expect(server.version).toBe(pkg.version);
    expect(manifest.version).toBe(pkg.version);
    const npm = server.packages.find((p: { registryType: string }) => p.registryType === 'npm');
    const mcpb = server.packages.find((p: { registryType: string }) => p.registryType === 'mcpb');
    expect(npm.version).toBe(pkg.version);
    expect(mcpb.identifier).toBe(`https://github.com/gethilvana/hilvana/releases/download/v${pkg.version}/hilvana-mcp-${pkg.version}.mcpb`);
  });

  it('fits the registry limits', () => {
    expect(server.description.length).toBeLessThanOrEqual(100);
    expect(server.title.length).toBeLessThanOrEqual(100);
    expect(server.name).toMatch(/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
  });

  it('declares in the bundle exactly the tools the server registers', () => {
    expect(manifest.tools.map((t: { name: string }) => t.name).sort()).toEqual(tools);
  });

  it('runs the bundled server with the Node.js that ships with Claude Desktop, on the chosen folders only', () => {
    expect(manifest.server.type).toBe('node');
    expect(manifest.server.mcp_config.command).toBe('node');
    expect(manifest.server.mcp_config.args.at(-1)).toBe('${user_config.folders}');
    expect(manifest.user_config.folders).toMatchObject({ type: 'directory', multiple: true, required: true });
    expect(manifest.privacy_policies?.length).toBeGreaterThan(0);
  });
});
