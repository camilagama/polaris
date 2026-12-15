import { describe, expect, it } from "vitest";
import {
  type PublicCatalogAction,
  profileFieldError,
  profileRefusalText,
  publicCatalogErrorMessage,
} from "./public-catalog-errors";

const rpcError = (code: string, reason?: string) => ({
  code,
  ...(reason ? { data: { reason } } : {}),
});

const ACTIONS: readonly PublicCatalogAction[] = [
  "load",
  "products",
  "profile",
  "switch",
];

const DESCRIPTION =
  "A descrição pode ter no máximo 280 caracteres e não aceita caracteres ocultos.";
const INSTAGRAM =
  "Use só o nome do Instagram (letras minúsculas, números, ponto e sublinhado, até 30 caracteres), sem o @.";
const NAME =
  "Informe o nome público (até 80 caracteres, sem caracteres ocultos).";
const SLUG =
  "O endereço precisa ter de 3 a 40 caracteres: letras minúsculas, números e hífens, sem hífen no começo nem no fim.";
const WHATSAPP =
  "Informe o WhatsApp com DDD (e o código do país, se quiser): de 10 a 15 números.";
const RESERVED = "Este endereço é reservado. Escolha outro.";

describe("profileRefusalText", () => {
  it.each([
    ["invalid_description", DESCRIPTION],
    ["invalid_instagram", INSTAGRAM],
    ["invalid_name", NAME],
    ["invalid_slug", SLUG],
    ["invalid_whatsapp", WHATSAPP],
    ["reserved_slug", RESERVED],
  ])("%s diz a frase do motivo", (reason, text) => {
    expect(profileRefusalText(reason)).toBe(text);
  });

  it("um motivo desconhecido não tem frase", () => {
    expect(profileRefusalText("unknown_reason")).toBeUndefined();
  });
});

describe("publicCatalogErrorMessage: frases por código e motivo", () => {
  it.each([
    ["invalid_description", DESCRIPTION],
    ["invalid_instagram", INSTAGRAM],
    ["invalid_name", NAME],
    ["invalid_whatsapp", WHATSAPP],
  ])("BAD_REQUEST com %s diz a frase do campo", (reason, text) => {
    expect(
      publicCatalogErrorMessage(rpcError("BAD_REQUEST", reason), "profile")
    ).toBe(text);
  });

  it("BAD_REQUEST sem motivo, ou com um motivo sem frase, pede para conferir os dados", () => {
    expect(publicCatalogErrorMessage(rpcError("BAD_REQUEST"), "profile")).toBe(
      "Confira os dados informados."
    );
    expect(
      publicCatalogErrorMessage(
        rpcError("BAD_REQUEST", "unknown_reason"),
        "profile"
      )
    ).toBe("Confira os dados informados.");
  });

  it("CONFLICT de versão diz que o perfil mudou em outro lugar e que o digitado foi mantido", () => {
    const text = publicCatalogErrorMessage(
      rpcError("CONFLICT", "public_catalog_version_conflict"),
      "profile"
    );
    expect(text).toBe(
      "O perfil mudou em outro lugar. O que você digitou foi mantido; confira e salve de novo."
    );
    expect(text).not.toContain("solicitação");
  });

  it("CONFLICT sem perfil salvo e com produto indisponível dizem a frase de cada um", () => {
    const missing = publicCatalogErrorMessage(
      rpcError("CONFLICT", "public_catalog_profile_missing"),
      "switch"
    );
    const unavailable = publicCatalogErrorMessage(
      rpcError("CONFLICT", "public_catalog_product_unavailable"),
      "products"
    );
    expect(missing).toBe("Salve o perfil público antes de ligar o catálogo.");
    expect(unavailable).toBe(
      "Algum produto já não está disponível (arquivado ou removido). A lista foi atualizada."
    );
    expect(missing).not.toBe(unavailable);
  });

  it("produto indisponível sem a lista lida de novo não diz que ela foi atualizada", () => {
    expect(
      publicCatalogErrorMessage(
        rpcError("CONFLICT", "public_catalog_product_unavailable"),
        "products",
        false
      )
    ).toBe("Algum produto já não está disponível (arquivado ou removido).");
  });

  it.each(ACTIONS)("FORBIDDEN diz a mesma frase em %s", (action) => {
    expect(publicCatalogErrorMessage(rpcError("FORBIDDEN"), action)).toBe(
      "Sua conta não pode mexer no catálogo público desta loja."
    );
  });
});

describe("profileFieldError: só recusa de campo com BAD_REQUEST ou CONFLICT", () => {
  it("BAD_REQUEST com invalid_slug devolve o campo e a frase", () => {
    expect(
      profileFieldError(rpcError("BAD_REQUEST", "invalid_slug"))
    ).toStrictEqual({ field: "slug", message: SLUG });
  });

  it("CONFLICT com public_catalog_slug_taken devolve o campo do endereço", () => {
    expect(
      profileFieldError(rpcError("CONFLICT", "public_catalog_slug_taken"))
    ).toStrictEqual({
      field: "slug",
      message: "Este endereço já está em uso por outra loja. Escolha outro.",
    });
  });

  it("FORBIDDEN com motivo de campo devolve null", () => {
    expect(profileFieldError(rpcError("FORBIDDEN", "invalid_slug"))).toBeNull();
  });

  it("CONFLICT com um motivo que não é de campo devolve null", () => {
    expect(
      profileFieldError(rpcError("CONFLICT", "entitlement_denied"))
    ).toBeNull();
  });
});
