import { describe, expect, it } from "vitest";
import { SUPPORT_EMAIL } from "../lib/support-contact";
import { setupErrorMessage } from "./organization-setup-model";

const LIMIT_TEXT = `Sua conta já tem duas lojas encerradas e não pode abrir outra agora. Uma vaga abre quando uma delas for apagada de vez. Dúvidas: ${SUPPORT_EMAIL}.`;
const SUPPORT_TEXT = `Sua conta já tem uma loja que não abriu sozinha. Escreva para o suporte: ${SUPPORT_EMAIL}.`;

describe("the refusal of the ceiling of closed stores", () => {
  it("says the account has two closed stores when the server refuses by the ceiling with CONFLICT", () => {
    expect(
      setupErrorMessage({
        code: "CONFLICT",
        data: { reason: "organization_limit_reached" },
      })
    ).toBe(LIMIT_TEXT);
  });

  it("decides by the reason for a code that is not UNAUTHORIZED, FORBIDDEN or BAD_REQUEST", () => {
    expect(
      setupErrorMessage({
        code: "INTERNAL_SERVER_ERROR",
        data: { reason: "organization_limit_reached" },
      })
    ).toBe(LIMIT_TEXT);
    expect(
      setupErrorMessage({ data: { reason: "organization_limit_reached" } })
    ).toBe(LIMIT_TEXT);
  });

  it("keeps the support text for a CONFLICT without reason and for several existing stores", () => {
    expect(setupErrorMessage({ code: "CONFLICT" })).toBe(SUPPORT_TEXT);
    expect(
      setupErrorMessage({
        code: "CONFLICT",
        data: { reason: "multiple_existing_organizations" },
      })
    ).toBe(SUPPORT_TEXT);
    expect(
      setupErrorMessage({
        code: "INTERNAL_SERVER_ERROR",
        data: { reason: "multiple_existing_organizations" },
      })
    ).toBe(SUPPORT_TEXT);
  });

  it("shows no technical word and points to the support e-mail", () => {
    const text = setupErrorMessage({
      code: "CONFLICT",
      data: { reason: "organization_limit_reached" },
    });
    expect(text).not.toContain("organization_limit_reached");
    expect(text).not.toContain("CONFLICT");
    expect(text).not.toContain("não abriu sozinha");
    expect(text).toContain(SUPPORT_EMAIL);
  });
});
