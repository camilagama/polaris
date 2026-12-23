import { afterEach, describe, expect, it, vi } from "vitest";
import {
  retarget,
  type StockTarget,
  targetBalanceText,
  targetMovementText,
  variantLabelText,
} from "./stock-target";

// built from local parts: the text is the device's time zone, whatever it is
const NOW = new Date(2026, 9, 29, 12, 0);
const moved = new Date(2026, 9, 14, 9, 0).toISOString();

const target: StockTarget = {
  archived: false,
  movingAverageCost: "10.000000",
  productName: "Calça jeans",
  quantity: 5,
  updatedAt: moved,
  variantId: "v1",
  variantText: "42",
  version: 1,
};

afterEach(() => {
  vi.useRealTimers();
});

describe("the label of a variant of a product with one option", () => {
  it("is the value of that option", () => {
    expect(
      variantLabelText({
        isDefaultVariant: false,
        values: [
          {
            optionName: "Cor",
            optionPosition: 0,
            optionValueId: "value-1",
            optionValueName: "Azul",
          },
        ],
      })
    ).toBe("Azul");
  });
});

describe("the panel after a command changed the average cost", () => {
  it("says the average cost of the newer balance", () => {
    const next = retarget(target, {
      movingAverageCost: "12.500000",
      quantity: 8,
      variantId: "v1",
      version: 2,
    });
    expect(targetBalanceText(next)).toBe(
      "Saldo atual: 8 · custo médio R$ 12,50"
    );
  });
});

describe("the last movement, read at the time of the device", () => {
  it("leaves out the year when the movement is from this year", () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    expect(targetMovementText(target)).toBe("14/10, 09:00");
  });
});
