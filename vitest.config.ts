import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { pgWorkerdAliases } from "./scripts/workerd-harness.mjs";

const EXCLUDE = [
  "**/node_modules/**",
  "**/dist/**",
  "**/.wrangler/**",
  "**/e2e/**",
  "**/*.workerd.test.ts",
  "**/*.workerd-db.test.ts",
  ".codex-worktrees/**",
];

// Explicit discovery: an empty or mistyped include must fail the run instead of
// silently passing (the Phase 0 `--passWithNoTests` escape hatch is gone). The
// `node` project keeps that guarantee; scripts/vitest-prebundle.test.mjs pins the
// files of the `web` project. A workers project that matches no file would pass
// silently, so scripts/workerd-harness.test.mjs checks that every
// `*.workerd.test.ts` has a workers project listed here.
export default defineConfig({
  // Workers harness (T-121a): `pg` must load and connect inside workerd (the alias is in scripts/workerd-harness.mjs).
  // Needed by every Worker that uses `pg`.
  // `@/` is the alias of apps/web/src (apps/web/vite.ui.ts and tsconfig.json), used by src/ui; no other package has it.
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
    // Random file and test order exposes tests that lean on state another test
    // left behind. The seed is printed on every run; replay a failure with
    // `bun run test --sequence.seed=<seed>`.
    sequence: { shuffle: { files: true, tests: true } },
    // In a run, Vitest's default leaves one CPU free: 3 workers on the 4 vCPU CI runner. On a developer's machine the
    // default stays. Set here, it reaches every project, the file ones included.
    ...(process.env.CI ? { maxWorkers: 4 } : {}),
    projects: [
      {
        extends: true,
        test: {
          exclude: [...EXCLUDE, "apps/web/src/**"],
          include: [
            "packages/**/*.test.{ts,tsx}",
            "apps/**/*.test.{ts,tsx}",
            "scripts/**/*.test.mjs",
          ],
          name: "node",
        },
      },
      // The screen tests. Isolation reloads every module in each file, and `@base-ui/react` is hundreds of small ones:
      // they are bundled once before the run. `root` is apps/web because the package does not resolve from the
      // repository root; React stays outside the bundle so that there is only one copy of it.
      {
        extends: true,
        root: "apps/web",
        test: {
          deps: {
            optimizer: {
              client: {
                enabled: true,
                exclude: ["react", "react-dom"],
                // scripts/vitest-prebundle.test.mjs keeps this list equal to what apps/web/src imports.
                include: [
                  "@base-ui/react/button",
                  "@base-ui/react/checkbox",
                  "@base-ui/react/collapsible",
                  "@base-ui/react/combobox",
                  "@base-ui/react/csp-provider",
                  "@base-ui/react/dialog",
                  "@base-ui/react/input",
                  "@base-ui/react/menu",
                  "@base-ui/react/merge-props",
                  "@base-ui/react/popover",
                  "@base-ui/react/progress",
                  "@base-ui/react/radio",
                  "@base-ui/react/radio-group",
                  "@base-ui/react/scroll-area",
                  "@base-ui/react/select",
                  "@base-ui/react/separator",
                  "@base-ui/react/switch",
                  "@base-ui/react/tabs",
                  "@base-ui/react/toast",
                  "@base-ui/react/tooltip",
                  "@base-ui/react/use-render",
                ],
              },
            },
          },
          exclude: EXCLUDE,
          include: ["src/**/*.test.{ts,tsx}"],
          name: "web",
        },
      },
      // Workers that need no database. The ones that do (T-121b, T-127a) get
      // their own root config and run in the "PostgreSQL 18 gates (main)" job (see vitest.admin-worker.config.ts).
      "apps/admin/vitest.workers.config.ts",
    ],
  },
});
