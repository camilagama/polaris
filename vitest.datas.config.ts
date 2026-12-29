import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { pgWorkerdAliases } from "./scripts/workerd-harness.mjs";

// The node suites of apps/web, apps/admin, apps/catalog and packages/* (minus packages/db) with the optional frozen clock of
// scripts/test-clock/setup.mjs. Local tool of `bun run test:datas`; not a project of vitest.config.ts and not run by CI.
// scripts/test-clock/setup.test.mjs checks that `resolve` matches the root's and that `exclude` is the one of the root's
// `node` project plus packages/db, minus apps/web/src (which the root runs in its `web` project).
export default defineConfig({
  resolve: {
    alias: [
      ...pgWorkerdAliases,
      {
        find: /^@\//,
        replacement: fileURLToPath(new URL("./apps/web/src/", import.meta.url)),
      },
    ],
  },
  test: {
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.wrangler/**",
      "**/e2e/**",
      "**/*.workerd.test.ts",
      "**/*.workerd-db.test.ts",
      ".codex-worktrees/**",
      "packages/db/**",
    ],
    include: [
      "scripts/test-clock/*.test.mjs",
      "packages/**/*.test.{ts,tsx}",
      "apps/**/*.test.{ts,tsx}",
    ],
    name: "datas",
    // Random file and test order exposes tests that lean on state another test
    // left behind. The seed is printed on every run; replay a failure with the
    // same clock, zone and file filters as the failed round:
    // `POLARIS_TEST_NOW=<now> TZ=<zone> node node_modules/vitest/vitest.mjs run --config vitest.datas.config.ts --sequence.seed=<seed> [filters]`
    // (`bun run test:datas` takes no Vitest flags).
    sequence: { shuffle: { files: true, tests: true } },
    setupFiles: [
      fileURLToPath(new URL("./scripts/test-clock/setup.mjs", import.meta.url)),
    ],
  },
});
