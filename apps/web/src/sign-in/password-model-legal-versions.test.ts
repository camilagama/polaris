import { describe, expect, it, vi } from "vitest";
import { signUpLegalAcceptance } from "./password-model";

// Versões diferentes entre si: enquanto os dois textos vigentes têm o mesmo número, trocar um pelo outro não aparece.
vi.mock("@polaris/domain/legal/legal-documents", () => ({
  LEGAL_DOCUMENTS: { privacy: { version: 3 }, terms: { version: 7 } },
}));

describe("signUpLegalAcceptance", () => {
  it("manda a versão de cada documento no seu próprio campo", () => {
    expect(signUpLegalAcceptance()).toEqual({ privacy: 3, terms: 7 });
  });
});
