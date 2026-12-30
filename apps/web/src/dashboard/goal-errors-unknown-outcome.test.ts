import { describe, expect, it } from "vitest";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { goalErrorMessage, isGoalWriteInDoubt } from "./goal-errors";

const WRITES = ["create", "update", "cancel"] as const;

const NO_ANSWER = new TypeError("Failed to fetch");

describe("goalErrorMessage de uma escrita em dúvida", () => {
  for (const action of WRITES) {
    it(`${action}: sem resposta diz que a alteração não foi confirmada`, () => {
      expect(goalErrorMessage(NO_ANSWER, action)).toBe(CHANGE_FAULT_UNKNOWN);
    });

    for (const status of [500, 502, 504]) {
      it(`${action}: a resposta ${status} diz que a alteração não foi confirmada`, () => {
        expect(goalErrorMessage({ status }, action)).toBe(CHANGE_FAULT_UNKNOWN);
      });
    }

    it(`${action}: o 503 segue com a mesma frase`, () => {
      expect(
        goalErrorMessage({ code: "SERVICE_UNAVAILABLE", status: 503 }, action)
      ).toBe(CHANGE_FAULT_UNKNOWN);
    });
  }
});

describe("goalErrorMessage de uma leitura sem resposta", () => {
  it("load: sem resposta diz que a conexão falhou, e o 5xx mantém a frase", () => {
    expect(goalErrorMessage(NO_ANSWER, "load")).toBe(
      "Não foi possível carregar as metas: a conexão falhou. Tente novamente."
    );
    expect(goalErrorMessage({ status: 500 }, "load")).toBe(
      "Não foi possível carregar as metas. Tente novamente."
    );
  });

  it("history: sem resposta diz que a conexão falhou, e o 5xx mantém a frase", () => {
    expect(goalErrorMessage(NO_ANSWER, "history")).toBe(
      "Não foi possível carregar as mudanças da meta: a conexão falhou. Tente novamente."
    );
    expect(goalErrorMessage({ status: 504 }, "history")).toBe(
      "Não foi possível carregar as mudanças da meta. Tente novamente."
    );
  });
});

describe("goalErrorMessage do que não deixa dúvida", () => {
  for (const action of WRITES) {
    it(`${action}: erro 4xx mantém a frase de hoje`, () => {
      expect(
        goalErrorMessage({ code: "BAD_REQUEST", status: 400 }, action)
      ).not.toBe(CHANGE_FAULT_UNKNOWN);
      expect(goalErrorMessage({ code: "NOT_FOUND", status: 404 }, action)).toBe(
        "A meta não existe mais nesta loja."
      );
    });

    it(`${action}: erro sem status, só com code, mantém a frase de hoje`, () => {
      expect(goalErrorMessage({ code: "INTERNAL_SERVER_ERROR" }, action)).toBe(
        "Não foi possível concluir a alteração. Tente novamente."
      );
    });
  }

  it("uma falha comum mantém a frase de hoje", () => {
    expect(goalErrorMessage(new Error("boom"), "update")).toBe(
      "Não foi possível concluir a alteração. Tente novamente."
    );
  });
});

describe("isGoalWriteInDoubt", () => {
  it("vale para escrita sem resposta e para qualquer 5xx", () => {
    expect(isGoalWriteInDoubt(NO_ANSWER, "create")).toBe(true);
    expect(isGoalWriteInDoubt({ status: 500 }, "update")).toBe(true);
    expect(isGoalWriteInDoubt({ status: 503 }, "cancel")).toBe(true);
  });

  it("não vale para leitura, para 4xx nem para falha comum", () => {
    expect(isGoalWriteInDoubt(NO_ANSWER, "load")).toBe(false);
    expect(isGoalWriteInDoubt({ status: 500 }, "history")).toBe(false);
    expect(isGoalWriteInDoubt({ status: 400 }, "create")).toBe(false);
    expect(isGoalWriteInDoubt(new Error("boom"), "update")).toBe(false);
  });
});
