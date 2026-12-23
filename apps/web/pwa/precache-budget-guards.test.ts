import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type ChunkModules,
  chartsPlacementProblems,
  isSharedChartModule,
  onlineOnlyPlacementProblems,
  precacheBudgetPlugin,
} from "./precache-budget";

const SHELL_CHUNK = "assets/index-Ab1.js";

const shellWith = (module: string): ChunkModules => ({
  fileName: SHELL_CHUNK,
  isEntry: true,
  modules: { [module]: { renderedLength: 10 } },
});

/** What the production build says it fails for, from a bundle of one chunk. */
function buildErrors(chunk: ChunkModules): string[] {
  // the build writes its measures beside the output directory, so both live in one temporary root
  const root = mkdtempSync(join(tmpdir(), "polaris-guards-"));
  const directory = join(root, "client");
  const errors: string[] = [];
  const context = {
    error: (message: string) => errors.push(message),
    info: () => undefined,
    warn: () => undefined,
  };
  try {
    mkdirSync(directory);
    writeFileSync(join(directory, "index.html"), "<!doctype html>");
    const plugin = precacheBudgetPlugin();
    (plugin.configResolved as (config: unknown) => void)({ env: {} });
    (
      plugin.generateBundle as (
        this: unknown,
        options: unknown,
        bundle: unknown
      ) => void
    ).call(context, {}, { [chunk.fileName]: { ...chunk, type: "chunk" } });
    (
      plugin.writeBundle as (this: unknown, output: { dir: string }) => void
    ).call(context, { dir: directory });
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
  return errors;
}

describe("internmap, which only d3 of the charts brings", () => {
  const INTERNMAP =
    "/repo/node_modules/.bun/internmap@2.0.3/node_modules/internmap/src/index.js";

  it("is grouped with the charts and refused in any other chunk", () => {
    expect(isSharedChartModule(INTERNMAP)).toBe(true);
    expect(chartsPlacementProblems([shellWith(INTERNMAP)])).toEqual([
      expect.stringContaining("outside the charts chunk"),
    ]);
  });
});

describe("a module of the import in a precached chunk", () => {
  it.each([
    "/repo/apps/web/src/customers/customer-import/customer-import-dialog.tsx",
    "/repo/apps/web/src/catalog/product-import-csv.ts?v=1",
  ])("is refused: %s", (module) => {
    expect(onlineOnlyPlacementProblems([shellWith(module)])).toEqual([
      expect.stringContaining("a precached chunk"),
    ]);
  });
});

describe("the production build of the shell", () => {
  it("passes with a module of the screens in the shell (control)", () => {
    expect(
      buildErrors(shellWith("/repo/apps/web/src/sales/sale-page.tsx"))
    ).toEqual([]);
  });

  it("fails with a module of the import in the shell", () => {
    expect(
      buildErrors(shellWith("/repo/apps/web/src/catalog/product-import-csv.ts"))
    ).toEqual([expect.stringContaining("module of the import")]);
  });

  it("fails with a module of the calendar in the shell", () => {
    expect(
      buildErrors(shellWith("/repo/apps/web/src/ui/calendar.tsx"))
    ).toEqual([expect.stringContaining("outside the calendar chunk")]);
  });
});
