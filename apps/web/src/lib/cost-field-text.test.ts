import { describe, expect, it } from "vitest";
import { UNIT_COST_EXAMPLE, UNIT_COST_LABEL } from "./cost-field-text";

describe("texto do campo de custo da unidade", () => {
  it("trava o rótulo", () => {
    expect(UNIT_COST_LABEL).toBe("Custo de cada unidade");
  });

  it("trava o exemplo com vírgula decimal", () => {
    expect(UNIT_COST_EXAMPLE).toBe("Ex.: 12,50");
  });
});
