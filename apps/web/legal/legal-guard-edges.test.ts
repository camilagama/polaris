import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  LEGAL_CONTENT_SLUGS,
  type LegalDocumentId,
} from "@polaris/domain/legal/legal-documents";
import { describe, expect, it } from "vitest";
import {
  checkLegalDocuments,
  EFFECTIVE_FROM_VARIABLE,
  legalCompanyValues,
} from "./legal-guard";

/**
 * Two edges of the guard that stops a build with an unfinished legal text: an address whose first label is fine but
 * another is not, and a day of effect typed with spaces around it. The variables are written by hand.
 */
const company = {
  VITE_LEGAL_CONTATO_EMAIL: "contato@empresa.com.br",
  VITE_LEGAL_DPO_EMAIL: "dpo@empresa.com.br",
  VITE_LEGAL_ENDERECO: "Rua das Flores, 10, Centro",
  VITE_LEGAL_RAZAO_SOCIAL: "Agência Summit Serviços Digitais Ltda.",
  VITE_LEGAL_SUPORTE_QUEM_LE_RESPOSTAS: "Ana Souza, do suporte",
};

const readText = (document: LegalDocumentId, version: number) => {
  try {
    return readFileSync(
      fileURLToPath(
        new URL(
          `../src/legal/content/${LEGAL_CONTENT_SLUGS[document]}/v${version}.md`,
          import.meta.url
        )
      )
    );
  } catch {
    return null;
  }
};

describe("an e-mail of the company in the legal texts", () => {
  it("is refused when one label of the domain has a character that does not belong", () => {
    const { problems } = legalCompanyValues(
      { ...company, VITE_LEGAL_CONTATO_EMAIL: "contato@mail_x.empresa.com.br" },
      true
    );

    expect(problems).toEqual([
      "variável VITE_LEGAL_CONTATO_EMAIL não é um e-mail válido",
    ]);
  });
});

describe("the day the new legal versions take effect", () => {
  it("is read without the spaces around it", () => {
    const { warnings } = checkLegalDocuments({
      company: { ...company, [EFFECTIVE_FROM_VARIABLE]: " 2026-11-04 " },
      production: false,
      readText,
    });

    expect(
      warnings.filter((warning) => warning.includes("AAAA-MM-DD"))
    ).toEqual([]);
  });
});
