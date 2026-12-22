import { beforeEach, describe, expect, it } from "vitest";
import {
  keepForReturn,
  keptCount,
  leaveForReturn,
  subscribeKept,
  takeKept,
} from "./kept-for-return";

const KEYS = ["products:d1", "products:d2", "goals:d1"];

beforeEach(() => {
  for (const key of KEYS) {
    takeKept(key);
  }
});

describe("o rascunho guardado que a tela larga ao sair", () => {
  it("guardar nulo na saída seguinte apaga o rascunho que já estava guardado", () => {
    leaveForReturn();
    keepForReturn("products:d1", { name: "Bolsa" });
    expect(keptCount()).toBe(1);

    leaveForReturn();
    keepForReturn("products:d1", null);
    expect(keptCount()).toBe(0);
    expect(takeKept("products:d1")).toBeUndefined();
  });

  it("guardar nulo não mexe no rascunho de outra tela", () => {
    leaveForReturn();
    keepForReturn("goals:d1", { target: "2.000,00" });
    leaveForReturn();
    keepForReturn("products:d2", null);
    expect(keptCount()).toBe(1);
    expect(takeKept("goals:d1")).toEqual({ target: "2.000,00" });
  });

  it("quem ouve é avisado só quando algo mudou, e não por uma busca que não achou nada", () => {
    let heard = 0;
    const stop = subscribeKept(() => {
      heard += 1;
    });
    try {
      expect(takeKept("products:d2")).toBeUndefined();
      expect(heard).toBe(0);

      leaveForReturn();
      keepForReturn("products:d2", { name: "Carteira" });
      expect(heard).toBe(1);
      expect(takeKept("products:d2")).toEqual({ name: "Carteira" });
      expect(heard).toBe(2);
      expect(takeKept("products:d2")).toBeUndefined();
      expect(heard).toBe(2);
    } finally {
      stop();
    }
  });
});
