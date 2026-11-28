import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    // Most specific first: '@hilvana/recipes/planner' before '@hilvana/recipes'.
    alias: [
      { find: '@hilvana/recipes/planner', replacement: r('./packages/recipes/src/planner.ts') },
      { find: /^@hilvana\/core$/, replacement: r('./packages/core/src/index.ts') },
      { find: /^@hilvana\/recipes$/, replacement: r('./packages/recipes/src/index.ts') },
      { find: /^@hilvana\/office$/, replacement: r('./packages/office/src/index.ts') },
    ],
  },
  // Font embedding and real PDFs are slow on shared Windows/macOS runners.
  test: { include: ['packages/*/test/**/*.test.ts'], testTimeout: 30_000, setupFiles: ['./vitest.setup.ts'] },
});
