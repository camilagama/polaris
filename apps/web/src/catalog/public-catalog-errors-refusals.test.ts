import { describe, expect, it } from "vitest";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import {
  type PublicCatalogAction,
  publicCatalogErrorMessage,
} from "./public-catalog-errors";

const WRITES: readonly PublicCatalogAction[] = ["products", "switch"];

function refusal(status: number, code: string, reason?: string) {
  return Object.assign(new Error("x"), {
    code,
    ...(reason ? { data: { reason } } : {}),
    status,
  });
}

describe("publicCatalogErrorMessage com recusa 4xx nas escritas de produtos e de ligar", () => {
  it.each(WRITES)(
    "400 sem motivo em %s pede para conferir os dados",
    (action) => {
      const message = publicCatalogErrorMessage(
        refusal(400, "BAD_REQUEST"),
        action
      );
      expect(message).toBe("Confira os dados informados.");
      expect(message).not.toBe(CHANGE_FAULT_UNKNOWN);
    }
  );

  it.each(WRITES)(
    "400 com motivo de campo em %s diz a frase do motivo",
    (action) => {
      const message = publicCatalogErrorMessage(
        refusal(400, "BAD_REQUEST", "invalid_slug"),
        action
      );
      expect(message).toBe(
        "O endereço precisa ter de 3 a 40 caracteres: letras minúsculas, números e hífens, sem hífen no começo nem no fim."
      );
      expect(message).not.toBe(CHANGE_FAULT_UNKNOWN);
    }
  );

  it.each(WRITES)("409 de endereço em uso em %s mantém a frase", (action) => {
    const message = publicCatalogErrorMessage(
      refusal(409, "CONFLICT", "public_catalog_slug_taken"),
      action
    );
    expect(message).toBe(
      "Este endereço já está em uso por outra loja. Escolha outro."
    );
    expect(message).not.toBe(CHANGE_FAULT_UNKNOWN);
  });

  it.each(WRITES)(
    "409 de produto indisponível em %s mantém a frase, com e sem releitura",
    (action) => {
      const error = refusal(
        409,
        "CONFLICT",
        "public_catalog_product_unavailable"
      );
      expect(publicCatalogErrorMessage(error, action)).toBe(
        "Algum produto já não está disponível (arquivado ou removido). A lista foi atualizada."
      );
      expect(publicCatalogErrorMessage(error, action, false)).toBe(
        "Algum produto já não está disponível (arquivado ou removido)."
      );
    }
  );

  it.each(WRITES)("409 de plano em %s mantém a frase do plano", (action) => {
    const message = publicCatalogErrorMessage(
      refusal(409, "CONFLICT", "entitlement_denied"),
      action
    );
    expect(message).toContain("plano atual");
    expect(message).not.toBe(CHANGE_FAULT_UNKNOWN);
  });
});
