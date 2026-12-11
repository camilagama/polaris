import { describe, expect, it } from "vitest";
import { SUPPORT_EMAIL } from "../lib/support-contact";
import {
  MAX_ORGANIZATION_NAME_LENGTH,
  SETUP_SESSION_ENDED,
  setupErrorMessage,
  validateSetup,
} from "./organization-setup-model";

describe("the sentences of the first access, word for word", () => {
  it("asks for the name of the store when it is empty", () => {
    expect(validateSetup({ name: "   ", timezone: "UTC" }).errors).toEqual({
      name: "Informe o nome da loja.",
    });
  });

  it("gives the limit of the name and of the zone in characters", () => {
    expect(
      validateSetup({
        name: "x".repeat(MAX_ORGANIZATION_NAME_LENGTH + 1),
        timezone: "UTC",
      }).errors
    ).toEqual({ name: "Use no máximo 128 caracteres." });
    expect(
      validateSetup({ name: "Loja", timezone: "x".repeat(65) }).errors
    ).toEqual({ timezone: "Use no máximo 64 caracteres." });
  });

  it("asks to confirm the e-mail before opening the store", () => {
    expect(setupErrorMessage({ code: "FORBIDDEN" })).toBe(
      "Confirme seu e-mail antes de abrir a loja."
    );
  });

  it("asks to review the fields when the server refused the name or the zone", () => {
    expect(setupErrorMessage({ code: "BAD_REQUEST" })).toBe(
      "O nome ou o horário foram recusados. Revise os campos."
    );
  });

  it("sends to support when the account already has a store, by the code as well as by the reason", () => {
    const text = `Sua conta já tem uma loja que não abriu sozinha. Escreva para o suporte: ${SUPPORT_EMAIL}.`;
    expect(setupErrorMessage({ code: "CONFLICT" })).toBe(text);
    expect(
      setupErrorMessage({
        code: "INTERNAL_SERVER_ERROR",
        data: { reason: "multiple_existing_organizations" },
      })
    ).toBe(text);
  });

  it("says the service is unavailable and to try again", () => {
    expect(setupErrorMessage({ code: "SERVICE_UNAVAILABLE" })).toBe(
      "O Polaris está temporariamente indisponível. Tente novamente."
    );
  });

  it("says it could not open the store for any other failure", () => {
    expect(setupErrorMessage(new Error("boom"))).toBe(
      "Não foi possível abrir a loja. Tente novamente."
    );
    expect(setupErrorMessage({ code: "INTERNAL_SERVER_ERROR" })).toBe(
      "Não foi possível abrir a loja. Tente novamente."
    );
  });

  it("says the missing legal acceptance with the common text, not as an unconfirmed email", () => {
    expect(
      setupErrorMessage({
        code: "FORBIDDEN",
        data: {
          pending: [{ document: "terms", version: 1 }],
          reason: "legal_acceptance_required",
        },
        status: 403,
      })
    ).toBe(
      "Não foi feito: falta aceitar os Termos de Uso e a Política de Privacidade."
    );
  });

  it("says only what failed when the session ended: the shell notice carries the sentence and the button", () => {
    expect(SETUP_SESSION_ENDED).toBe("A loja não foi aberta.");
  });
});
