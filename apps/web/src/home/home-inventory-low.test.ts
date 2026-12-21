import { describe, expect, it } from "vitest";
import { lowStockPage, type WideEntry } from "./home-inventory";

const entry = (
  quantity: number,
  productStatus: WideEntry["productStatus"] = "active"
): WideEntry => ({
  movingAverageCost: "1.00",
  productId: "0199c2d0-0000-7000-8000-00000000b001",
  productStatus,
  quantity,
});

describe("lowStockPage: a conta do Início é a da lista Baixo do Estoque", () => {
  it("conta o saldo acima de zero e até o limite, e só ele", () => {
    const entries = [entry(0), entry(1), entry(3), entry(4), entry(50)];
    expect(lowStockPage(entries, 3)).toEqual({ count: 2, more: false });
  });

  it("o saldo zero é 'sem saldo', nunca baixo", () => {
    expect(lowStockPage([entry(0), entry(0)], 5).count).toBe(0);
  });

  it("o limite é inclusivo e o seguinte fica de fora", () => {
    expect(lowStockPage([entry(5)], 5).count).toBe(1);
    expect(lowStockPage([entry(6)], 5).count).toBe(0);
  });

  it("produto arquivado não conta", () => {
    expect(lowStockPage([entry(2, "archived"), entry(2)], 5).count).toBe(1);
  });

  it("sem limite (aviso desligado ou não lido) não há baixo", () => {
    expect(lowStockPage([entry(1), entry(2)], null).count).toBe(0);
  });
});
