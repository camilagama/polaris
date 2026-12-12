import { describe, expect, it } from "vitest";
import { parseAuthMethods } from "../sign-in/sign-in-model";

const answer = (turnstileSiteKey: unknown) => ({
  emailPassword: true,
  google: false,
  turnstileSiteKey,
});

describe("a chave do Turnstile na resposta de /api/auth-methods", () => {
  it("uma chave de um caractere é mantida", () => {
    expect(parseAuthMethods(answer("k"))?.turnstileSiteKey).toBe("k");
  });

  it("a chave vazia conta como sem chave: o formulário não abre o desafio com uma chave em branco", () => {
    expect(parseAuthMethods(answer(""))?.turnstileSiteKey).toBeNull();
  });

  it("sem chave, ou com algo que não é texto, também fica sem chave", () => {
    expect(parseAuthMethods(answer(null))?.turnstileSiteKey).toBeNull();
    expect(parseAuthMethods(answer(undefined))?.turnstileSiteKey).toBeNull();
    expect(parseAuthMethods(answer(0))?.turnstileSiteKey).toBeNull();
  });
});
