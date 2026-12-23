import { LEGAL_DOCUMENTS } from "@polaris/domain/legal/legal-documents";
import { describe, expect, it } from "vitest";
import { acceptanceVersionLine } from "./acceptance-model";

// each document with its own day, so a line that reads the other document's shows
const documents = {
  privacy: { ...LEGAL_DOCUMENTS.privacy, effectiveFrom: "2026-12-01" },
  terms: { ...LEGAL_DOCUMENTS.terms, effectiveFrom: "2026-11-04" },
};

describe("the version line of a pending document", () => {
  it("shows the version and the day of that same document", () => {
    expect(
      acceptanceVersionLine(
        {
          changes: null,
          document: "privacy",
          effectiveFrom: null,
          version: 2,
        },
        documents
      )
    ).toBe("Versão 2. Em vigor desde: 01/12/2026.");
  });
});
