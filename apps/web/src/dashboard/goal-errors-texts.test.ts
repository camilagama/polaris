import {
  MAX_GOAL_NAME_LENGTH,
  MAX_GOAL_PERIOD_DAYS,
} from "@polaris/domain/goals/goal";
import { describe, expect, it } from "vitest";
import { type GoalAction, goalErrorMessage } from "./goal-errors";

const ACTIONS: readonly GoalAction[] = [
  "cancel",
  "create",
  "history",
  "load",
  "update",
];

const fallbackOf = (action: GoalAction): string => {
  if (action === "load") {
    return "Não foi possível carregar as metas. Tente novamente.";
  }
  if (action === "history") {
    return "Não foi possível carregar as mudanças da meta. Tente novamente.";
  }
  return "Não foi possível concluir a alteração. Tente novamente.";
};

describe("goalErrorMessage: frases por código e por ação", () => {
  it.each(ACTIONS)("FORBIDDEN diz a mesma frase em %s", (action) => {
    expect(goalErrorMessage({ code: "FORBIDDEN" }, action)).toBe(
      "Sua conta não tem acesso às metas desta loja."
    );
  });

  it.each(ACTIONS)("NOT_FOUND diz a mesma frase em %s", (action) => {
    expect(goalErrorMessage({ code: "NOT_FOUND" }, action)).toBe(
      "A meta não existe mais nesta loja."
    );
  });

  it("BAD_REQUEST de criar e de atualizar têm a frase de cada uma, distintas", () => {
    const create = goalErrorMessage({ code: "BAD_REQUEST" }, "create");
    const update = goalErrorMessage({ code: "BAD_REQUEST" }, "update");
    expect(create).toBe(
      "Confira o que a meta mede, o período e o valor da meta. O valor precisa ser maior que zero, o período tem no máximo 366 dias e o início fica entre 2000 e um ano à frente."
    );
    expect(update).toBe(
      "Confira o nome e o valor da meta. O valor precisa ser maior que zero e o nome tem no máximo 100 caracteres."
    );
    expect(create).not.toBe(update);
  });

  it("os limites ditos no BAD_REQUEST de meta vêm do domínio", () => {
    expect(goalErrorMessage({ code: "BAD_REQUEST" }, "create")).toContain(
      `${MAX_GOAL_PERIOD_DAYS} dias`
    );
    expect(goalErrorMessage({ code: "BAD_REQUEST" }, "update")).toContain(
      `${MAX_GOAL_NAME_LENGTH} caracteres`
    );
  });

  it.each(["cancel", "history", "load"] as const)(
    "BAD_REQUEST de %s cai na reserva da ação",
    (action) => {
      expect(goalErrorMessage({ code: "BAD_REQUEST" }, action)).toBe(
        fallbackOf(action)
      );
    }
  );

  it("CONFLICT de cancelar e de atualizar têm a frase de cada uma, distintas", () => {
    const cancel = goalErrorMessage({ code: "CONFLICT" }, "cancel");
    const update = goalErrorMessage({ code: "CONFLICT" }, "update");
    expect(cancel).toBe(
      "Esta meta mudou em outra solicitação ou já não está em andamento. A lista foi atualizada."
    );
    expect(update).toBe(
      "Esta meta mudou em outra solicitação ou já não está em andamento, então não foi alterada. A lista foi atualizada; abra a meta de novo para editar."
    );
    expect(cancel).not.toBe(update);
  });

  it.each(["create", "history", "load"] as const)(
    "CONFLICT de %s cai na reserva da ação",
    (action) => {
      expect(goalErrorMessage({ code: "CONFLICT" }, action)).toBe(
        fallbackOf(action)
      );
    }
  );
});
