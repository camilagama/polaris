import {
  LEGAL_DOCUMENT_IDS,
  LEGAL_DOCUMENTS,
  type LegalDocumentId,
  type LegalDocumentVersion,
} from "@polaris/domain/legal/legal-documents";
import { describe, expect, it } from "vitest";
import {
  checkLegalDocuments,
  legalCompanyValues,
  sha256Hex,
} from "./legal-guard";

const company = {
  VITE_LEGAL_CONTATO_EMAIL: "contato@empresa.com.br",
  VITE_LEGAL_DPO_EMAIL: "dpo@empresa.com.br",
  VITE_LEGAL_ENDERECO: "Rua das Flores, 10, Centro",
  VITE_LEGAL_RAZAO_SOCIAL: "Agência Summit Serviços Digitais Ltda.",
  VITE_LEGAL_SUPORTE_QUEM_LE_RESPOSTAS: "Ana Souza, do suporte",
};

const problemsWith = (name: keyof typeof company, value: string) =>
  legalCompanyValues({ ...company, [name]: value }, true).problems;

const text = new TextEncoder().encode("# Texto\n\n## 1. Um\n\nFinal.\n");

const documentsInForceSince = (effectiveFrom: string) =>
  Object.fromEntries(
    LEGAL_DOCUMENT_IDS.map((id): [LegalDocumentId, LegalDocumentVersion] => [
      id,
      { ...LEGAL_DOCUMENTS[id], effectiveFrom, sha256: sha256Hex(text) },
    ])
  ) as Record<LegalDocumentId, LegalDocumentVersion>;

describe("a value of the company that a production build refuses", () => {
  it("is an e-mail with a second @ after a whole address", () => {
    expect(
      problemsWith("VITE_LEGAL_DPO_EMAIL", "dpo@empresa.com.br@empresa.com.br")
    ).toEqual(["variável VITE_LEGAL_DPO_EMAIL não é um e-mail válido"]);
  });

  it("is an address of the example.net domain", () => {
    expect(
      problemsWith("VITE_LEGAL_CONTATO_EMAIL", "contato@example.net")
    ).toEqual([
      'variável VITE_LEGAL_CONTATO_EMAIL com valor de exemplo: "contato@example.net"',
    ]);
  });

  it.each(["Rua das Flores | 10", "Rua das `Flores`, 10"])(
    "is %j, which carries Markdown of a table or of code",
    (value) => {
      expect(problemsWith("VITE_LEGAL_ENDERECO", value)).toEqual([
        "variável VITE_LEGAL_ENDERECO com ficha, caractere invisível ou de Markdown",
      ]);
    }
  );
});

describe("the day of effect written in the constant", () => {
  it.each(["2026-11-01T00:00:00Z", "em 2026-11-01"])(
    "is refused as %j, which has more than the day",
    (effectiveFrom) => {
      const { errors } = checkLegalDocuments({
        company,
        documents: documentsInForceSince(effectiveFrom),
        draftNotice: null,
        production: false,
        readText: () => text,
      });

      expect(errors).toEqual(
        LEGAL_DOCUMENT_IDS.map(
          (id) => `${id}: effectiveFrom deve ser AAAA-MM-DD ou null.`
        )
      );
    }
  );
});
