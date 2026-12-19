import { describe, expect, it } from "vitest";
import {
  browserChunkFileName,
  type ChunkNameInput,
  onlineOnlyPlacementProblems,
} from "./precache-budget";
import { ONLINE_ONLY_CHUNK } from "./service-worker-plugin";

const WEB = "/repo/apps/web/src";
const SHARED_IMPORT_MODULES = [
  `${WEB}/lib/import-stop-text.ts`,
  `${WEB}/catalog/product-import/import-rows-table.tsx`,
];

type TestChunk = ChunkNameInput & { name: string };

function chunk(overrides: Partial<TestChunk>): TestChunk {
  return {
    name: "import-stop-text",
    isDynamicEntry: false,
    isEntry: false,
    moduleIds: SHARED_IMPORT_MODULES,
    ...overrides,
  };
}

describe("browserChunkFileName", () => {
  it("gives the chunk the screens of the import share a fixed name", () => {
    expect(browserChunkFileName(chunk({}))).toBe(
      "assets/import-shared-[hash].js"
    );
  });

  it("does not depend on the module the bundler would name it after", () => {
    const first = browserChunkFileName(chunk({ name: "import-stop-text" }));
    const reordered = browserChunkFileName(
      chunk({
        name: "import-rows-table",
        moduleIds: [...SHARED_IMPORT_MODULES].reverse(),
      })
    );
    expect(reordered).toBe(first);
    expect(reordered).toBe("assets/import-shared-[hash].js");
  });

  it("leaves the import() target of a dialog named by the bundler", () => {
    expect(
      browserChunkFileName(
        chunk({
          isDynamicEntry: true,
          moduleIds: [
            `${WEB}/catalog/product-import/product-import-dialog.tsx`,
          ],
        })
      )
    ).toBe("assets/[name]-[hash].js");
  });

  it("leaves an entry chunk named by the bundler", () => {
    expect(browserChunkFileName(chunk({ isEntry: true }))).toBe(
      "assets/[name]-[hash].js"
    );
  });

  it("leaves a chunk with no module of the import named by the bundler", () => {
    expect(
      browserChunkFileName(
        chunk({ moduleIds: [`${WEB}/ui/button.tsx`, `${WEB}/ui/dialog.tsx`] })
      )
    ).toBe("assets/[name]-[hash].js");
  });
});

describe("ONLINE_ONLY_CHUNK and the shared chunk", () => {
  it("matches the fixed name once the hash is in it", () => {
    expect(ONLINE_ONLY_CHUNK.test("assets/import-shared-Ab1_c.js")).toBe(true);
  });

  it("no longer matches the name of the first module", () => {
    expect(ONLINE_ONLY_CHUNK.test("assets/import-stop-text-Ab1_c.js")).toBe(
      false
    );
  });
});

describe("the placement guard and the shared chunk", () => {
  it("still fails a precached chunk that imports the shared chunk statically", () => {
    const shared = {
      fileName: "assets/import-shared-Ab1_c.js",
      modules: Object.fromEntries(
        SHARED_IMPORT_MODULES.map((id) => [id, { renderedLength: 10 }])
      ),
    };
    const page = {
      fileName: "assets/products-page-Zz9.js",
      imports: [shared.fileName],
      modules: { [`${WEB}/catalog/products-page.tsx`]: { renderedLength: 10 } },
    };
    expect(onlineOnlyPlacementProblems([shared, page])).toEqual([
      "assets/products-page-Zz9.js imports assets/import-shared-Ab1_c.js statically: the chunk out of the precache loads only by import()",
    ]);
  });

  it("accepts the shared chunk reached only by import()", () => {
    const shared = {
      fileName: "assets/import-shared-Ab1_c.js",
      modules: Object.fromEntries(
        SHARED_IMPORT_MODULES.map((id) => [id, { renderedLength: 10 }])
      ),
    };
    expect(onlineOnlyPlacementProblems([shared])).toEqual([]);
  });
});
