import { describe, expect, it } from "vitest";
import { parseMoneyInput } from "./expense-model";

describe("um valor com a vírgula de milhar inglesa depois de um zero", () => {
  it("recusa 0,500.50: o primeiro grupo não começa por zero", () => {
    expect(parseMoneyInput("0,500.50")).toEqual({
      error: "invalid",
      ok: false,
    });
    expect(parseMoneyInput("0,500,000.50")).toEqual({
      error: "invalid",
      ok: false,
    });
  });

  it("lê 500,000.50 como quinhentos mil", () => {
    expect(parseMoneyInput("500,000.50")).toEqual({
      ok: true,
      value: "500000.50",
    });
  });
});
