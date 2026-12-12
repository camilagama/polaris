// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { formatQuantity } from "../lib/format";
import { ruleCountLabel } from "./expense-rules-panel";

describe("ruleCountLabel", () => {
  it("usa o singular para uma despesa", () => {
    expect(ruleCountLabel(1)).toBe("1 despesa recorrente");
  });

  it("usa o plural para mais de uma", () => {
    expect(ruleCountLabel(2)).toBe("2 despesas recorrentes");
  });

  it("separa os milhares como formatQuantity", () => {
    expect(ruleCountLabel(1234)).toBe(
      `${formatQuantity(1234)} despesas recorrentes`
    );
  });
});
