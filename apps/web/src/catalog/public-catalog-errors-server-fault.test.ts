import { describe, expect, it } from "vitest";
import { PLATFORM_CUT_REASON } from "../lib/connection";
import { CHANGE_CUT_BY_SERVER, CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import {
  type PublicCatalogAction,
  publicCatalogErrorMessage,
} from "./public-catalog-errors";

const WRITES: readonly PublicCatalogAction[] = [
  "products",
  "profile",
  "switch",
];

function failure(status: number, code: string, reason?: string) {
  return Object.assign(new Error("x"), {
    code,
    ...(reason ? { data: { reason } } : {}),
    status,
  });
}

describe("publicCatalogErrorMessage com falha do servidor", () => {
  it.each([
    [500, "INTERNAL_SERVER_ERROR"],
    [502, "BAD_GATEWAY"],
    [503, "SERVICE_UNAVAILABLE"],
    [504, "GATEWAY_TIMEOUT"],
  ])(
    "status %i nas três escritas diz que a alteração não foi confirmada",
    (status, code) => {
      for (const action of WRITES) {
        expect(publicCatalogErrorMessage(failure(status, code), action)).toBe(
          CHANGE_FAULT_UNKNOWN
        );
      }
    }
  );

  it("a leitura do catálogo mantém a frase de hoje em 500, 502 e 504", () => {
    for (const status of [500, 502, 504]) {
      expect(
        publicCatalogErrorMessage(
          failure(status, "INTERNAL_SERVER_ERROR"),
          "load"
        )
      ).toBe("Não foi possível carregar o catálogo público. Tente novamente.");
    }
  });

  it("a leitura do catálogo mantém a frase do 503", () => {
    expect(
      publicCatalogErrorMessage(failure(503, "SERVICE_UNAVAILABLE"), "load")
    ).toBe(
      "O catálogo público está temporariamente indisponível. Tente novamente."
    );
  });

  it("o corte da plataforma mantém a frase própria nas três escritas", () => {
    for (const status of [500, 502, 504]) {
      for (const action of WRITES) {
        expect(
          publicCatalogErrorMessage(
            failure(status, "INTERNAL_SERVER_ERROR", PLATFORM_CUT_REASON),
            action
          )
        ).toBe(CHANGE_CUT_BY_SERVER);
      }
    }
  });

  it("recusa 4xx mantém a frase de hoje", () => {
    expect(
      publicCatalogErrorMessage(failure(400, "BAD_REQUEST"), "profile")
    ).toBe("Confira os dados informados.");
    expect(
      publicCatalogErrorMessage(
        failure(409, "CONFLICT", "public_catalog_slug_taken"),
        "profile"
      )
    ).toBe("Este endereço já está em uso por outra loja. Escolha outro.");
  });

  it("erro só com code, sem status, mantém a frase de hoje", () => {
    for (const action of WRITES) {
      expect(
        publicCatalogErrorMessage({ code: "INTERNAL_SERVER_ERROR" }, action)
      ).toBe("Não foi possível concluir a alteração. Tente novamente.");
    }
  });
});
