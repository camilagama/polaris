import { describe, expect, it } from "vitest";
import { DISCARDED_ATTEMPT_MESSAGE } from "./sale-cancellation-model";
import {
  restockedSteps,
  returnedSteps,
  returnReadings,
} from "./sale-return-model";

const ROW = {
  available: 1,
  label: "Camiseta",
  position: 0,
  restocked: 0,
  returned: 0,
  sold: 1,
};

describe("returnReadings", () => {
  it("keeps sold and available and leaves out what is zero", () => {
    expect(returnReadings(ROW).map((reading) => reading.label)).toEqual([
      "Vendido",
      "disponível",
    ]);
  });

  it("adds what was already returned and what already went back to stock", () => {
    const labels = returnReadings({
      ...ROW,
      available: 0,
      restocked: 1,
      returned: 1,
    }).map((reading) => reading.label);
    expect(labels).toEqual([
      "Vendido",
      "já devolvido",
      "já voltou ao estoque",
      "disponível",
    ]);
  });
});

describe("returnedSteps", () => {
  it("starts blank on +, which writes 1, and has no −", () => {
    expect(returnedSteps("", 3)).toEqual({ less: null, more: "1" });
  });

  it("stops + at what is available", () => {
    expect(returnedSteps("2", 3)).toEqual({ less: "1", more: "3" });
    expect(returnedSteps("3", 3)).toEqual({ less: "2", more: null });
  });

  it("takes the item out of the return, blank, when − leaves 1", () => {
    expect(returnedSteps("1", 3).less).toBe("");
  });

  it("does not step over text that is not a count", () => {
    expect(returnedSteps("2,5", 3)).toEqual({ less: null, more: null });
  });
});

describe("restockedSteps", () => {
  it("stops + at the quantity being returned and − at none", () => {
    expect(restockedSteps("1", "2")).toEqual({ less: "0", more: "2" });
    expect(restockedSteps("2", "2")).toEqual({ less: "1", more: null });
    expect(restockedSteps("0", "2")).toEqual({ less: null, more: "1" });
  });

  it("has no + while nothing is being returned", () => {
    expect(restockedSteps("", "")).toEqual({ less: null, more: null });
  });
});

describe("DISCARDED_ATTEMPT_MESSAGE", () => {
  it("drops the attempt without claiming what the server did, and says the sale is current", () => {
    expect(DISCARDED_ATTEMPT_MESSAGE).toBe(
      "Tentativa descartada. A venda está atualizada."
    );
  });
});
