import { describe, expect, it } from "vitest";
import { EXPENSE_VIEWS } from "./expense-view";

describe("as três partes da aba Despesas", () => {
  it("têm o rótulo que a pessoa lê, na ordem da tela", () => {
    expect(EXPENSE_VIEWS.map((view) => [view.value, view.label])).toEqual([
      ["lancamentos", "Lançamentos"],
      ["recorrentes", "Recorrentes"],
      ["categorias", "Categorias"],
    ]);
  });
});
