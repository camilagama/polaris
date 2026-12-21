import { describe, expect, it } from "vitest";
import { goalErrorMessage } from "./goal-errors";

describe("goalErrorMessage com a lista não relida depois de um conflito", () => {
  it("cancelar não diz que a lista foi atualizada", () => {
    expect(goalErrorMessage({ code: "CONFLICT" }, "cancel", false)).toBe(
      "Esta meta mudou em outro lugar ou já não está em andamento."
    );
  });

  it("atualizar não diz que a lista foi atualizada nem manda abrir a meta de novo", () => {
    expect(goalErrorMessage({ code: "CONFLICT" }, "update", false)).toBe(
      "Esta meta mudou em outro lugar ou já não está em andamento, então não foi alterada."
    );
  });
});

describe("goalErrorMessage sem aceite dos Termos numa leitura", () => {
  const unaccepted = {
    code: "FORBIDDEN",
    data: { reason: "legal_acceptance_required" },
  };

  it("o histórico da meta diz que carrega as mudanças da meta", () => {
    expect(goalErrorMessage(unaccepted, "history")).toBe(
      "Não foi possível carregar as mudanças da meta: falta aceitar os Termos de Uso e a Política de Privacidade."
    );
  });

  it("a lista diz que carrega as metas", () => {
    expect(goalErrorMessage(unaccepted, "load")).toBe(
      "Não foi possível carregar as metas: falta aceitar os Termos de Uso e a Política de Privacidade."
    );
  });
});
