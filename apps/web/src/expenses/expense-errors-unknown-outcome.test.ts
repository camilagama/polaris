import { describe, expect, it } from "vitest";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import {
  type ExpenseAction,
  expenseErrorMessage,
  isWriteInDoubt,
} from "./expense-errors";

const WRITES: readonly ExpenseAction[] = [
  "category-archive",
  "category-create",
  "category-rename",
  "category-restore",
  "restore",
  "rule-archive",
  "rule-restore",
  "rule-save",
  "save",
  "void",
];

const READS = ["load", "rule-load"] as const;

const LOAD_TEXT = "Não foi possível carregar as despesas. Tente novamente.";
const LOAD_NO_ANSWER_TEXT =
  "Não foi possível carregar as despesas: a conexão falhou. Tente novamente.";
const RULE_NO_ANSWER_TEXT =
  "Não foi possível carregar as despesas recorrentes: a conexão falhou. Tente novamente.";
const RULE_LOAD_TEXT =
  "Não foi possível carregar as despesas recorrentes. Tente novamente.";
const CHANGE_FAILED = "Não foi possível concluir a alteração. Tente novamente.";

const serverFault = (status: number) =>
  Object.assign(new Error(`status ${status}`), {
    code: status === 500 ? "INTERNAL_SERVER_ERROR" : "BAD_GATEWAY",
    status,
  });

const noAnswer = () => new TypeError("Failed to fetch");

describe("a escrita de despesa em dúvida", () => {
  it.each(WRITES)("%s sem resposta diz que pode ter sido salva", (action) => {
    expect(expenseErrorMessage(noAnswer(), action)).toBe(CHANGE_FAULT_UNKNOWN);
  });

  it.each(
    WRITES.flatMap((action) =>
      [500, 502, 504].map((status) => [action, status] as const)
    )
  )("%s com %i diz que pode ter sido salva", (action, status) => {
    expect(expenseErrorMessage(serverFault(status), action)).toBe(
      CHANGE_FAULT_UNKNOWN
    );
  });

  it.each(WRITES)("%s com 503 continua com a mesma frase", (action) => {
    const error = Object.assign(new Error("busy"), {
      code: "SERVICE_UNAVAILABLE",
      status: 503,
    });
    expect(expenseErrorMessage(error, action)).toBe(CHANGE_FAULT_UNKNOWN);
  });

  it("a frase não promete que a tela se atualiza quando a conexão volta", () => {
    expect(CHANGE_FAULT_UNKNOWN).not.toContain("a tela é atualizada");
  });
});

describe("a leitura que falhou", () => {
  it.each(READS)("%s sem resposta diz que a conexão falhou", (action) => {
    expect(expenseErrorMessage(noAnswer(), action)).toBe(
      action === "load" ? LOAD_NO_ANSWER_TEXT : RULE_NO_ANSWER_TEXT
    );
  });

  it.each(
    READS.flatMap((action) =>
      [500, 502, 504].map((status) => [action, status] as const)
    )
  )("%s com %i mantém a frase de hoje", (action, status) => {
    expect(expenseErrorMessage(serverFault(status), action)).toBe(
      action === "load" ? LOAD_TEXT : RULE_LOAD_TEXT
    );
  });

  it.each(READS)("%s nunca conta como escrita em dúvida", (action) => {
    expect(isWriteInDoubt(noAnswer(), action)).toBe(false);
    expect(isWriteInDoubt(serverFault(500), action)).toBe(false);
  });
});

describe("o que não deixa dúvida", () => {
  it.each(WRITES)("%s com 4xx mantém a frase de hoje", (action) => {
    const error = Object.assign(new Error("teapot"), { status: 418 });
    expect(expenseErrorMessage(error, action)).toBe(CHANGE_FAILED);
    expect(isWriteInDoubt(error, action)).toBe(false);
  });

  it.each(WRITES)("%s com erro só de code mantém a frase de hoje", (action) => {
    expect(expenseErrorMessage({ code: "SOMETHING" }, action)).toBe(
      CHANGE_FAILED
    );
    expect(isWriteInDoubt({ code: "SOMETHING" }, action)).toBe(false);
  });

  it.each(WRITES)("%s com 400 não é dúvida", (action) => {
    const error = { code: "BAD_REQUEST", status: 400 };
    expect(isWriteInDoubt(error, action)).toBe(false);
    expect(expenseErrorMessage(error, action)).not.toBe(CHANGE_FAULT_UNKNOWN);
  });
});
