import { describe, expect, it } from "vitest";
import {
  editRestocked,
  editReturned,
  initialReturnState,
  isReturnDraftChanged,
  openReturn,
  restockedSteps,
  returnedSteps,
  returnTableRows,
} from "./sale-return-model";

const rows = returnTableRows(
  [
    {
      availableToReturn: 3,
      position: 0,
      restockedQuantity: 0,
      returnedQuantity: 0,
      sold: 3,
    },
  ],
  new Map([[0, "Camiseta — Azul"]])
);

describe("os botões − e + só leem números de até 10 dígitos", () => {
  it("um número de 10 dígitos ainda vale, e o − baixa 1", () => {
    expect(returnedSteps("9999999999", 3)).toEqual({
      less: "9999999998",
      more: null,
    });
  });

  it("um texto de 11 dígitos não é um número: nenhum dos dois botões age", () => {
    expect(returnedSteps("12345678901", 3)).toEqual({ less: null, more: null });
  });

  it("o mesmo vale para o texto de Volta ao estoque", () => {
    expect(restockedSteps("12345678901", "3")).toEqual({
      less: null,
      more: null,
    });
  });
});

describe("rascunho de devolução mexido só em Volta ao estoque", () => {
  it("mexer só em Volta ao estoque, sem devolver nada, já conta como rascunho a perder", () => {
    const opened = openReturn(initialReturnState(), rows);
    expect(isReturnDraftChanged(opened)).toBe(false);

    const touched = editRestocked(opened, 0, "1");

    expect(touched.draft.lines[0]?.returned).toBe("");
    expect(isReturnDraftChanged(touched)).toBe(true);
  });

  it("digitar só a quantidade devolvida também conta", () => {
    const opened = openReturn(initialReturnState(), rows);

    expect(isReturnDraftChanged(editReturned(opened, 0, "1"))).toBe(true);
  });
});
