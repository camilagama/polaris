import { MAX_EXPENSE_CATEGORY_NAME_LENGTH } from "@polaris/domain/expenses/expense";
import { describe, expect, it } from "vitest";
import { type ExpenseAction, expenseErrorMessage } from "./expense-errors";

const ACTIONS: readonly ExpenseAction[] = [
  "category-archive",
  "category-create",
  "category-rename",
  "category-restore",
  "load",
  "restore",
  "rule-archive",
  "rule-load",
  "rule-restore",
  "rule-save",
  "save",
  "void",
];

const GENERIC_FALLBACK =
  "Não foi possível concluir a alteração. Tente novamente.";
const LOAD_FALLBACK = "Não foi possível carregar as despesas. Tente novamente.";
const RULE_LOAD_FALLBACK =
  "Não foi possível carregar as despesas recorrentes. Tente novamente.";

const SAVE_BAD_REQUEST =
  "Confira o valor, a descrição e a data da despesa. A data precisa estar entre 2000 e um ano à frente.";
const RULE_SAVE_BAD_REQUEST =
  "Confira o valor, a descrição e as datas. O início precisa estar entre 2000 e um ano à frente, e o fim não pode ser antes do início.";
const CATEGORY_NAME_BAD_REQUEST =
  "Informe um nome de categoria com até 100 caracteres.";

const CATEGORY_NAME_CONFLICT =
  "Já existe uma categoria com esse nome, talvez em Arquivadas, ou ela mudou em outro lugar. A lista foi atualizada.";
const SAVE_CONFLICT =
  "Esta despesa mudou em outro lugar, foi anulada ou a categoria escolhida não está mais disponível. Os dados foram recarregados; abra a despesa de novo para editar.";
const RULE_SAVE_CONFLICT =
  "Esta despesa recorrente mudou em outro lugar, ou a categoria escolhida não está mais disponível. Os dados foram recarregados; abra a recorrência de novo para editar.";
const CATEGORY_CONFLICT =
  "A categoria mudou em outro lugar. A lista foi atualizada.";
const RULE_CONFLICT =
  "A despesa recorrente mudou em outro lugar. A lista foi atualizada.";
const EXPENSE_CONFLICT =
  "A despesa mudou em outro lugar. A lista foi atualizada.";

const CATEGORY_NOT_FOUND = "A categoria não existe mais nesta loja.";
const RULE_NOT_FOUND = "A despesa recorrente não existe mais nesta loja.";
const EXPENSE_NOT_FOUND = "A despesa não existe mais nesta loja.";

const UNAUTHORIZED: ReadonlyArray<readonly [ExpenseAction, string]> = [
  ["category-archive", "A categoria não foi arquivada."],
  ["category-create", "A categoria não foi criada."],
  ["category-rename", "A categoria não foi renomeada."],
  ["category-restore", "A categoria não foi restaurada."],
  ["load", "Não foi possível carregar as despesas."],
  ["restore", "A despesa não foi restaurada."],
  ["rule-archive", "A regra não foi pausada."],
  ["rule-load", "Não foi possível carregar as regras."],
  ["rule-restore", "A regra não foi retomada."],
  ["rule-save", "A regra não foi salva."],
  ["save", "A despesa não foi salva."],
  ["void", "A despesa não foi anulada."],
];

const FORBIDDEN = "Sua conta não tem acesso a esta loja ou a esta ação.";

function fallbackOf(action: ExpenseAction): string {
  if (action === "load") {
    return LOAD_FALLBACK;
  }
  return action === "rule-load" ? RULE_LOAD_FALLBACK : GENERIC_FALLBACK;
}

const BAD_REQUEST_OWN: ReadonlyArray<readonly [ExpenseAction, string]> = [
  ["save", SAVE_BAD_REQUEST],
  ["rule-save", RULE_SAVE_BAD_REQUEST],
  ["category-create", CATEGORY_NAME_BAD_REQUEST],
  ["category-rename", CATEGORY_NAME_BAD_REQUEST],
];

const ownBadRequestActions = new Set<ExpenseAction>(
  BAD_REQUEST_OWN.map(([action]) => action)
);

const CONFLICT_EXPECTED: ReadonlyArray<readonly [ExpenseAction, string]> = [
  ["category-create", CATEGORY_NAME_CONFLICT],
  ["category-rename", CATEGORY_NAME_CONFLICT],
  ["save", SAVE_CONFLICT],
  ["rule-save", RULE_SAVE_CONFLICT],
  ["rule-archive", RULE_CONFLICT],
  ["rule-restore", RULE_CONFLICT],
  ["category-archive", CATEGORY_CONFLICT],
  ["category-restore", CATEGORY_CONFLICT],
  ["void", EXPENSE_CONFLICT],
  ["restore", EXPENSE_CONFLICT],
];

const NOT_FOUND_EXPECTED: ReadonlyArray<readonly [ExpenseAction, string]> = [
  ["category-archive", CATEGORY_NOT_FOUND],
  ["category-create", CATEGORY_NOT_FOUND],
  ["category-rename", CATEGORY_NOT_FOUND],
  ["category-restore", CATEGORY_NOT_FOUND],
  ["rule-archive", RULE_NOT_FOUND],
  ["rule-load", RULE_NOT_FOUND],
  ["rule-restore", RULE_NOT_FOUND],
  ["rule-save", RULE_NOT_FOUND],
  ["load", EXPENSE_NOT_FOUND],
  ["restore", EXPENSE_NOT_FOUND],
  ["save", EXPENSE_NOT_FOUND],
  ["void", EXPENSE_NOT_FOUND],
];

describe("expenseErrorMessage por ação e por código", () => {
  describe("BAD_REQUEST", () => {
    it.each(BAD_REQUEST_OWN)("%s diz o texto próprio", (action, text) => {
      expect(expenseErrorMessage({ code: "BAD_REQUEST" }, action)).toBe(text);
    });

    it.each(["category-create", "category-rename"] as const)(
      "%s diz o limite do nome vindo do domínio",
      (action) => {
        expect(expenseErrorMessage({ code: "BAD_REQUEST" }, action)).toContain(
          `${MAX_EXPENSE_CATEGORY_NAME_LENGTH} caracteres`
        );
      }
    );

    it("as frases de despesa, de regra e de categoria são distintas entre si", () => {
      const phrases = new Set(
        (["save", "rule-save", "category-create"] as const).map((action) =>
          expenseErrorMessage({ code: "BAD_REQUEST" }, action)
        )
      );
      expect(phrases.size).toBe(3);
    });

    it.each(ACTIONS.filter((action) => !ownBadRequestActions.has(action)))(
      "%s cai na reserva da ação",
      (action) => {
        expect(expenseErrorMessage({ code: "BAD_REQUEST" }, action)).toBe(
          fallbackOf(action)
        );
      }
    );
  });

  describe("CONFLICT", () => {
    it("cobre as 10 ações de escrita", () => {
      expect(CONFLICT_EXPECTED.map(([action]) => action).sort()).toEqual(
        ACTIONS.filter((action) => action !== "load" && action !== "rule-load")
      );
    });

    it.each(CONFLICT_EXPECTED)("%s diz a frase literal", (action, text) => {
      expect(expenseErrorMessage({ code: "CONFLICT" }, action)).toBe(text);
    });

    it.each(["category-create", "category-rename"] as const)(
      "%s sem a releitura não diz que a lista foi atualizada",
      (action) => {
        expect(expenseErrorMessage({ code: "CONFLICT" }, action, false)).toBe(
          "Já existe uma categoria com esse nome, talvez em Arquivadas, ou ela mudou em outro lugar."
        );
      }
    );

    it("as frases de regra e de categoria são diferentes da de despesa", () => {
      for (const action of ["rule-archive", "rule-restore"] as const) {
        expect(expenseErrorMessage({ code: "CONFLICT" }, action)).not.toBe(
          expenseErrorMessage({ code: "CONFLICT" }, "void")
        );
      }
      for (const action of ["category-archive", "category-restore"] as const) {
        expect(expenseErrorMessage({ code: "CONFLICT" }, action)).not.toBe(
          expenseErrorMessage({ code: "CONFLICT" }, "void")
        );
      }
      expect(
        expenseErrorMessage({ code: "CONFLICT" }, "rule-archive")
      ).not.toBe(expenseErrorMessage({ code: "CONFLICT" }, "category-archive"));
    });
  });

  describe("NOT_FOUND", () => {
    it.each(NOT_FOUND_EXPECTED)("%s diz a frase do sujeito", (action, text) => {
      expect(expenseErrorMessage({ code: "NOT_FOUND" }, action)).toBe(text);
    });
  });

  describe("UNAUTHORIZED", () => {
    it("cobre as 12 ações", () => {
      expect(UNAUTHORIZED.map(([action]) => action).sort()).toEqual([
        ...ACTIONS,
      ]);
    });

    it.each(UNAUTHORIZED)("%s diz o que não aconteceu", (action, text) => {
      expect(expenseErrorMessage({ code: "UNAUTHORIZED" }, action)).toBe(text);
    });
  });

  describe("FORBIDDEN", () => {
    it.each(ACTIONS)("%s diz a mesma frase", (action) => {
      expect(expenseErrorMessage({ code: "FORBIDDEN" }, action)).toBe(
        FORBIDDEN
      );
    });
  });

  describe("código desconhecido", () => {
    it.each(ACTIONS)("%s cai na reserva da ação", (action) => {
      expect(
        expenseErrorMessage({ code: "INTERNAL_SERVER_ERROR" }, action)
      ).toBe(fallbackOf(action));
    });

    it("um erro sem código também cai na reserva", () => {
      expect(expenseErrorMessage(new Error("x"), "load")).toBe(LOAD_FALLBACK);
      expect(expenseErrorMessage(undefined, "rule-load")).toBe(
        RULE_LOAD_FALLBACK
      );
      expect(expenseErrorMessage(null, "save")).toBe(GENERIC_FALLBACK);
    });
  });
});
