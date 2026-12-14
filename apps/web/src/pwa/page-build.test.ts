import { describe, expect, it } from "vitest";
import { readPageBuild } from "./page-build";

const docWith = (attributes: Record<string, string> | null) => ({
  querySelector: (selector: string) =>
    selector === 'meta[name="polaris-build"]' && attributes
      ? { getAttribute: (name: string) => attributes[name] ?? null }
      : null,
});

describe("readPageBuild: a versão da página, escrita pelo build no index.html", () => {
  it("lê o id e a hora de publicação, sem data de entrada nem worker", () => {
    expect(
      readPageBuild(
        docWith({
          content: "5eb3afbc34eb",
          "data-published-at": "1797220818000",
        })
      )
    ).toEqual({
      activatedAt: null,
      id: "5eb3afbc34eb",
      publishedAt: 1_797_220_818_000,
      seenAt: null,
      urgent: false,
      workerId: null,
    });
  });

  it("sem hora de publicação, só o id", () => {
    expect(readPageBuild(docWith({ content: "5eb3afbc34eb" }))).toMatchObject({
      id: "5eb3afbc34eb",
      publishedAt: null,
    });
  });

  it("hora que não é hora vira nula, e o id continua", () => {
    for (const published of ["", "abc", "0", "-5"]) {
      expect(
        readPageBuild(
          docWith({ content: "5eb3afbc34eb", "data-published-at": published })
        )?.publishedAt
      ).toBeNull();
    }
  });

  it("sem a meta, com a meta vazia ou sem documento, a página não tem build", () => {
    expect(readPageBuild(docWith(null))).toBeNull();
    expect(readPageBuild(docWith({ content: "  " }))).toBeNull();
    expect(readPageBuild(undefined)).toBeNull();
  });
});
