import { describe, expect, it } from "vitest";
import {
  canInformCost,
  isStockAction,
  receiveNeedsCost,
  type StockAction,
} from "./stock-command-model";
import type { StockTarget } from "./stock-target";

const unknownCostTarget: StockTarget = {
  archived: false,
  movingAverageCost: null,
  productName: "Camiseta Polaris",
  quantity: 5,
  variantId: "0199c2d0-0000-7000-8000-000000000002",
  variantText: "Azul / M",
  version: 3,
};

function targetWith(changes: Partial<StockTarget>): StockTarget {
  return { ...unknownCostTarget, ...changes };
}

describe("isStockAction", () => {
  it.each(["receive", "count", "write_off", "cost"])("aceita %j", (value) => {
    expect(isStockAction(value)).toBe(true);
  });

  it.each([
    ["undefined", undefined],
    ["texto vazio", ""],
    ["maiúscula", "RECEIVE"],
    ["ação que não existe", "sell"],
    ["espaço depois", "cost "],
  ])("recusa %s", (_label, value) => {
    expect(isStockAction(value)).toBe(false);
  });
});

describe("canInformCost", () => {
  it("oferece quando há saldo e o custo não é conhecido", () => {
    expect(canInformCost(unknownCostTarget)).toBe(true);
  });

  it("oferece com costUnavailable falso dito de forma explícita", () => {
    expect(canInformCost(targetWith({ costUnavailable: false }))).toBe(true);
  });

  it("não oferece sem saldo", () => {
    expect(canInformCost(targetWith({ quantity: 0 }))).toBe(false);
  });

  it("não oferece com saldo negativo", () => {
    expect(canInformCost(targetWith({ quantity: -2 }))).toBe(false);
  });

  it("não oferece quando o custo já é conhecido", () => {
    expect(canInformCost(targetWith({ movingAverageCost: "12.50" }))).toBe(
      false
    );
  });

  it("não oferece sem conexão, mesmo com saldo e custo nulo", () => {
    expect(canInformCost(targetWith({ costUnavailable: true }))).toBe(false);
  });
});

describe("receiveNeedsCost", () => {
  it("segura o painel de receber quando o custo das unidades é desconhecido", () => {
    expect(receiveNeedsCost("receive", unknownCostTarget)).toBe(true);
  });

  it.each<StockAction>(["count", "write_off", "cost"])(
    "não segura o painel de %s com o mesmo alvo",
    (action) => {
      expect(receiveNeedsCost(action, unknownCostTarget)).toBe(false);
    }
  );

  it("não segura receber com o custo conhecido", () => {
    expect(
      receiveNeedsCost("receive", targetWith({ movingAverageCost: "12.50" }))
    ).toBe(false);
  });

  it("não segura receber sem saldo", () => {
    expect(receiveNeedsCost("receive", targetWith({ quantity: 0 }))).toBe(
      false
    );
  });

  it("não segura receber sem conexão", () => {
    expect(
      receiveNeedsCost("receive", targetWith({ costUnavailable: true }))
    ).toBe(false);
  });
});
