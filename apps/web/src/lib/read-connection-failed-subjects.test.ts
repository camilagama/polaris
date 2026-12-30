import { describe, expect, it } from "vitest";
import { categoryErrorMessage } from "../catalog/categories-model";
import { variantErrorMessage } from "../catalog/product-variants-model";
import { goalErrorMessage } from "../dashboard/goal-errors";
import { expenseErrorMessage } from "../expenses/expense-errors";
import { NoWorkerAnswerError } from "./connection";
import { CHANGE_FAULT_UNKNOWN } from "./rpc-error";

const serverError = Object.assign(new Error("Internal server error"), {
  code: "INTERNAL_SERVER_ERROR",
  status: 500,
});

const connectionFailures = [
  ["fetch sem resposta", new TypeError("Failed to fetch")],
  ["resposta que não é do Polaris", new NoWorkerAnswerError("unproven")],
  ["demora sem resposta", new DOMException("slow", "TimeoutError")],
] as const;

const reads = [
  {
    message: (error: unknown) => expenseErrorMessage(error, "load"),
    onConnection:
      "Não foi possível carregar as despesas: a conexão falhou. Tente novamente.",
    onServerError: "Não foi possível carregar as despesas. Tente novamente.",
    subject: "lista de despesas",
  },
  {
    message: (error: unknown) => expenseErrorMessage(error, "rule-load"),
    onConnection:
      "Não foi possível carregar as despesas recorrentes: a conexão falhou. Tente novamente.",
    onServerError:
      "Não foi possível carregar as despesas recorrentes. Tente novamente.",
    subject: "despesas recorrentes",
  },
  {
    message: (error: unknown) => expenseErrorMessage(error, "category-load"),
    onConnection:
      "Não foi possível carregar as categorias: a conexão falhou. Tente novamente.",
    onServerError: "Não foi possível carregar as categorias. Tente novamente.",
    subject: "categorias de despesa",
  },
  {
    message: (error: unknown) => categoryErrorMessage(error),
    onConnection:
      "Não foi possível carregar as categorias: a conexão falhou. Tente novamente.",
    onServerError: "Não foi possível carregar as categorias. Tente novamente.",
    subject: "categorias de produto",
  },
  {
    message: (error: unknown) => goalErrorMessage(error, "load"),
    onConnection:
      "Não foi possível carregar as metas: a conexão falhou. Tente novamente.",
    onServerError: "Não foi possível carregar as metas. Tente novamente.",
    subject: "metas",
  },
  {
    message: (error: unknown) => goalErrorMessage(error, "history"),
    onConnection:
      "Não foi possível carregar as mudanças da meta: a conexão falhou. Tente novamente.",
    onServerError:
      "Não foi possível carregar as mudanças da meta. Tente novamente.",
    subject: "histórico da meta",
  },
  {
    message: (error: unknown) => variantErrorMessage(error, "as variantes"),
    onConnection:
      "Não foi possível carregar as variantes: a conexão falhou. Tente novamente.",
    onServerError: "Não foi possível carregar as variantes. Tente novamente.",
    subject: "variantes do produto",
  },
] as const;

describe.each(reads)("a leitura de $subject", (read) => {
  it.each(connectionFailures)("com %s diz que a conexão falhou", (_, error) => {
    expect(read.message(error)).toBe(read.onConnection);
  });

  it("com erro 500 mantém a frase de antes", () => {
    expect(read.message(serverError)).toBe(read.onServerError);
  });
});

const writes = [
  ["despesa", (error: unknown) => expenseErrorMessage(error, "save")],
  [
    "despesa recorrente",
    (error: unknown) => expenseErrorMessage(error, "rule-save"),
  ],
  [
    "categoria de despesa",
    (error: unknown) => expenseErrorMessage(error, "category-create"),
  ],
  [
    "categoria de produto",
    (error: unknown) => categoryErrorMessage(error, "create"),
  ],
  ["meta", (error: unknown) => goalErrorMessage(error, "create")],
  ["variantes", (error: unknown) => variantErrorMessage(error)],
] as const;

describe.each(writes)("a gravação de %s", (_, message) => {
  it.each(connectionFailures)(
    "com %s continua dizendo que pode ter sido salva",
    (__, error) => {
      expect(message(error)).toBe(CHANGE_FAULT_UNKNOWN);
    }
  );
});
