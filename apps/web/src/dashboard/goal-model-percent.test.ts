import { describe, expect, it } from "vitest";
import { goalPercentTenths } from "./goal-model";

describe("goalPercentTenths", () => {
  it("sem percentual é 0", () => {
    expect(goalPercentTenths(null)).toBe(0);
  });

  it.each([
    ["0", 0],
    ["5", 50],
    ["12.3", 123],
    ["100", 1000],
    ["100.00", 1000],
  ])("lê %j como %d décimos", (text, tenths) => {
    expect(goalPercentTenths(text)).toBe(tenths);
  });

  it.each([
    ["12.34", 123],
    ["12.99", 129],
  ])("trunca em vez de arredondar: %j", (text, tenths) => {
    expect(goalPercentTenths(text)).toBe(tenths);
  });

  it("ignora espaços nas pontas", () => {
    expect(goalPercentTenths(" 7.5 ")).toBe(75);
  });

  it.each(["-5", "-0.5"])("negativo vale 0: %j", (text) => {
    expect(goalPercentTenths(text)).toBe(0);
  });

  it.each(["", "abc", ".5", "1,5", "1.5%", "1e3"])(
    "fora do padrão vale 0: %j",
    (text) => {
      expect(goalPercentTenths(text)).toBe(0);
    }
  );

  it("ordena como o Início: maior primeiro, sem percentual e negativo por último", () => {
    const percents = ["10.5", "9.99", "100", null, "-1"];
    const sorted = [...percents].sort(
      (a, b) => goalPercentTenths(b) - goalPercentTenths(a)
    );
    expect(sorted).toEqual(["100", "10.5", "9.99", null, "-1"]);
  });
});
