import { describe, expect, it } from "vitest";
import {
  type StockCommandState,
  startStockCommand,
  stockCostArrived,
} from "./stock-command-model";
import type { StockTarget } from "./stock-target";

const target: StockTarget = {
  archived: false,
  costUnavailable: true,
  movingAverageCost: null,
  productName: "Caneca",
  quantity: 5,
  updatedAt: "2026-10-09T12:00:00.000Z",
  variantId: "0199c2d0-0000-7000-8000-000000000002",
  variantText: "Azul",
  version: 3,
};
const server = { movingAverageCost: "10.000000", quantity: 5, version: 3 };
const opened = startStockCommand("receive", target, "2026-10-13");

const during = (submission: StockCommandState["submission"]) => ({
  ...opened,
  submission,
});

describe("o custo que chega num painel aberto sobre a cópia", () => {
  it("entra no alvo do mesmo saldo, sem a data que veio do aparelho", () => {
    const { target: arrived } = stockCostArrived(opened, server);
    expect(arrived.movingAverageCost).toBe("10.000000");
    expect(arrived.costUnavailable).toBeUndefined();
    expect(arrived.updatedAt).toBeUndefined();
  });

  it.each([
    ["enviando", { phase: "submitting" }],
    ["em dúvida", { phase: "locked" }],
  ] as const)("espera com o envio %s", (_label, submission) => {
    const state = during(submission as StockCommandState["submission"]);
    expect(stockCostArrived(state, server)).toBe(state);
  });

  it("não muda um painel que já tinha o custo do servidor", () => {
    const state = startStockCommand(
      "receive",
      { ...target, costUnavailable: false },
      "2026-10-13"
    );
    expect(stockCostArrived(state, server)).toBe(state);
  });
});
