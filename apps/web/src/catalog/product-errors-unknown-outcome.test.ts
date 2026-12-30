import { describe, expect, it } from "vitest";
import {
  CHANGE_CUT_BY_SERVER,
  CHANGE_FAILED_TEXT,
  CHANGE_FAULT_UNKNOWN,
} from "../lib/rpc-error";
import { productDeleteRefusal, productErrorMessage } from "./product-errors";

const NOW = new Date("2026-11-15T15:00:00.000Z");
const WRITES = ["update", "archive", "restore", "delete"] as const;

const noAnswer = () => new TypeError("Failed to fetch");
const status = (code: string, httpStatus: number, reason?: string) =>
  Object.assign(new Error(code), {
    code,
    ...(reason ? { data: { reason } } : {}),
    status: httpStatus,
  });
const SERVER_FAULTS = [
  ["500", () => status("INTERNAL_SERVER_ERROR", 500)],
  ["502", () => status("BAD_GATEWAY", 502)],
  ["504", () => status("GATEWAY_TIMEOUT", 504)],
] as const;

describe("escrita de produto em dúvida: sem resposta ou 5xx", () => {
  it.each(WRITES)("%s sem resposta diz que pode ter sido salva", (action) => {
    expect(productErrorMessage(noAnswer(), action)).toBe(CHANGE_FAULT_UNKNOWN);
  });

  for (const [label, make] of SERVER_FAULTS) {
    it.each(WRITES)(`%s com ${label} diz que pode ter sido salva`, (action) => {
      expect(productErrorMessage(make(), action)).toBe(CHANGE_FAULT_UNKNOWN);
    });
  }

  it("a recusa de excluir diz o mesmo sem resposta e com 500, 502 e 504, e relê a lista", () => {
    for (const error of [
      noAnswer(),
      ...SERVER_FAULTS.map(([, make]) => make()),
    ]) {
      expect(productDeleteRefusal(error, "Jaqueta", null, NOW)).toEqual({
        reread: true,
        text: CHANGE_FAULT_UNKNOWN,
        toStock: false,
      });
    }
  });

  it("o corte da plataforma mantém a frase dele, ao editar e ao excluir", () => {
    const cut = status("INTERNAL_SERVER_ERROR", 500, "platform_cut");
    for (const action of WRITES) {
      expect(productErrorMessage(cut, action)).toBe(CHANGE_CUT_BY_SERVER);
    }
    expect(productDeleteRefusal(cut, "Jaqueta", null, NOW).text).toBe(
      CHANGE_CUT_BY_SERVER
    );
  });

  it("a recusa 4xx mantém a frase de hoje", () => {
    const badRequest = status("BAD_REQUEST", 400);
    expect(productErrorMessage(badRequest, "archive")).toBe(
      "O produto não foi alterado. Tente novamente."
    );
    expect(productErrorMessage(badRequest, "delete")).toBe(
      "O produto não foi excluído. Tente novamente."
    );
    expect(productErrorMessage(status("NOT_FOUND", 404), "update")).toBe(
      "O produto não existe mais nesta loja."
    );
    expect(productErrorMessage(status("FORBIDDEN", 403), "restore")).toBe(
      "Sua conta não tem acesso a esta loja ou a esta ação."
    );
    expect(productErrorMessage(status("CONFLICT", 409), "archive")).toBe(
      "O produto mudou em outro lugar. A lista foi atualizada."
    );
  });

  it("erro só com code, sem status, mantém a frase de hoje", () => {
    const codeOnly = Object.assign(new Error("x"), {
      code: "INTERNAL_SERVER_ERROR",
    });
    for (const action of WRITES) {
      expect(productErrorMessage(codeOnly, action)).toBe(CHANGE_FAILED_TEXT);
    }
  });

  it("a leitura: sem resposta diz que a conexão falhou, e o 5xx continua com o texto de leitura", () => {
    expect(productErrorMessage(noAnswer())).toBe(
      "Não foi possível carregar os produtos: a conexão falhou. Tente novamente."
    );
    expect(productErrorMessage(status("INTERNAL_SERVER_ERROR", 500))).toBe(
      "Não foi possível carregar os produtos. Tente novamente."
    );
  });

  it("o cadastro mantém a frase de hoje: repetir com os mesmos ids não grava duas vezes", () => {
    expect(productErrorMessage(noAnswer(), "create")).toBe(CHANGE_FAILED_TEXT);
    for (const [, make] of SERVER_FAULTS) {
      expect(productErrorMessage(make(), "create")).toBe(CHANGE_FAILED_TEXT);
    }
  });

  it("as recusas com nome próprio vêm antes da dúvida", () => {
    const already = Object.assign(new Error("c"), {
      code: "CONFLICT",
      data: { reason: "product_create_conflict" },
      status: 500,
    });
    expect(productErrorMessage(already, "update")).toContain(
      "já foi cadastrado"
    );
    const unaccepted = Object.assign(new Error("f"), {
      code: "FORBIDDEN",
      data: { reason: "legal_acceptance_required" },
      status: 500,
    });
    expect(productErrorMessage(unaccepted, "update")).toContain(
      "Não foi feito"
    );
  });
});
