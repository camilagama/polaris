import { describe, expect, it, vi } from "vitest";
import { currentLegalText } from "./legal-content";

vi.mock("@polaris/domain/legal/legal-documents", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("@polaris/domain/legal/legal-documents")
    >();
  return {
    ...original,
    LEGAL_DOCUMENTS: {
      ...original.LEGAL_DOCUMENTS,
      terms: { ...original.LEGAL_DOCUMENTS.terms, version: 999 },
    },
  };
});

describe("a version in force with no archived text", () => {
  it("is refused, instead of showing the text of another version", () => {
    expect(() => currentLegalText("terms")).toThrow(
      "Falta o texto da versão 999 de terms."
    );
    expect(currentLegalText("privacy")).toContain("Política de Privacidade");
  });
});
